"""Bounded, create-only HSN Master transfers; uploaded bytes are never persisted."""
import csv
import hashlib
import hmac
import io
import json
import posixpath
import re
import zipfile
from decimal import Decimal, InvalidOperation

from defusedxml import ElementTree
from openpyxl import Workbook
from sqlalchemy import select

from app.core.config import get_settings
from app.core.security import utcnow
from app.db.hsn_models import HsnMapping
from app.schemas.hsn import HsnFields
from app.schemas.rates import display_rate, rate
from app.services import hsn
from app.services.allergen_transfer import HSN_DIGITS, numeric_hsn
from app.services.export_presentation import normalized_import_dates, present_export, style_header_row
from app.services.import_review import eligible, outcome, review_stamp
from app.services.master_policy import authorize_master
from app.services.record_updates import export_update
from app.services.zone_transfer import safe_text, workbook_rows
from app.services.zones import ZoneError

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 5000
EXPORT_LIMIT = 5000
HEADERS = ["HSN code", "GST (%)", "Status", "Created By", "Created At", "Updated By", "Updated At"]
SAMPLE_HEADERS = HEADERS[:3]
IMPORT_LAYOUTS = (SAMPLE_HEADERS, HEADERS)
VALID_STATUSES = ("active", "inactive")


def invalid(message):
    raise hsn.HsnError(message, 422, "hsn_invalid_file")


def sanitize_display(text):
    return "".join("\ufffd" if 0xD800 <= ord(char) <= 0xDFFF or char in "\ufffe\uffff" else char for char in text)


def header_failure(headers):
    received = ", ".join(json.dumps(cell[:80], ensure_ascii=True) for cell in headers[:len(HEADERS)])
    expected = (
        "HSN code, GST (%), Status OR "
        "HSN code, GST (%), Status, Created By, Created At, Updated By, Updated At"
    )
    if len(headers) not in (len(SAMPLE_HEADERS), len(HEADERS)):
        reason = f"Received {len(headers)} columns; exactly 3 or 7 are required."
    elif len(set(headers)) != len(headers):
        reason = "Repeated header names."
    else:
        layout = SAMPLE_HEADERS if len(headers) == len(SAMPLE_HEADERS) else HEADERS
        position = next(i for i, pair in enumerate(zip(headers, layout)) if pair[0] != pair[1])
        reason = f"Column {position + 1} must be {json.dumps(layout[position])}."
    invalid(
        f"HSN file header mismatch (not a data-row count error). {reason} "
        f"Expected, in order: {expected}. Received bounded headers: [{received}]. "
        "Use the CSV or genuine XLSX sample/export without extra or reordered columns."
    )


def exact_hsn_workbook_rows(data, *, hsn_errors):
    rows = workbook_rows(data, max_columns=len(HEADERS))
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            book = ElementTree.fromstring(archive.read("xl/workbook.xml"))
            sheet = next(node for node in book.iter() if node.tag.rsplit("}", 1)[-1] == "sheet")
            relation_id = next(value for key, value in sheet.attrib.items() if key.rsplit("}", 1)[-1] == "id")
            rels = ElementTree.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
            target = next(node.attrib["Target"] for node in rels if node.attrib.get("Id") == relation_id)
            path = posixpath.normpath(target.lstrip("/") if target.startswith("/") else "xl/" + target)
            if not path.startswith("xl/worksheets/"):
                invalid("Unsupported worksheet location.")
            root = ElementTree.fromstring(archive.read(path))
            headers = [cell.strip() for cell in normalized_import_dates([list(rows[0])], invalid)[0]] if rows else []
            if headers not in IMPORT_LAYOUTS:
                return rows
            hsn_index = headers.index("HSN code")
            gst_index = headers.index("GST (%)")
            hsn_col = chr(65 + hsn_index)
            gst_col = chr(65 + gst_index)
            for cell in root.iter():
                if cell.tag.rsplit("}", 1)[-1] != "c":
                    continue
                coordinate = cell.attrib.get("r", "")
                if not coordinate or not coordinate[1:].isdigit():
                    continue
                row_num = int(coordinate[1:])
                index = row_num - 1
                if row_num <= 1 or index >= len(rows):
                    continue
                cell_type = cell.attrib.get("t", "n")
                col_letter = coordinate[:1]
                if col_letter == hsn_col and len(rows[index]) > hsn_index:
                    if cell_type == "n":
                        value = next((node.text for node in cell if node.tag.rsplit("}", 1)[-1] == "v"), None)
                        rendered = rows[index][hsn_index]
                        if value is not None and (":" in rendered or re.match(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}", rendered)):
                            text, error = value, "HSN code: Date/time cells are not identifiers. Supply the original digit code as text."
                        elif value is None and not rendered:
                            continue
                        else:
                            text, error = numeric_hsn(value)
                        rows[index][hsn_index] = text or ""
                        if error:
                            hsn_errors[row_num] = error
                    elif cell_type not in ("s", "inlineStr"):
                        hsn_errors[row_num] = (
                            "HSN code: Use a whole-number numeric cell or 1–16 ASCII digits as text; "
                            "boolean, error and other cell types are not identifiers."
                        )
                    continue
                if col_letter == gst_col and cell_type == "n" and len(rows[index]) > gst_index:
                    value = next((node.text for node in cell if node.tag.rsplit("}", 1)[-1] == "v"), None)
                    if value is None:
                        continue
                    amount = Decimal(value)
                    rows[index][gst_index] = (
                        "invalid numeric amount"
                        if (not amount.is_finite() or amount < 0 or amount.adjusted() > 11 or amount.as_tuple().exponent < -6)
                        else format(amount, "f")
                    )
        return rows
    except hsn.HsnError:
        raise
    except (InvalidOperation, ValueError, KeyError, StopIteration, zipfile.BadZipFile):
        invalid("Malformed workbook amount or worksheet.")


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise hsn.HsnError("Use a non-empty file no larger than 2 MiB.", 413, "hsn_file_limit")
    hsn_errors = {}
    lower = filename.lower()
    if lower.endswith(".csv"):
        try:
            rows = []
            for cells in csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True):
                if not rows and len(cells) > len(HEADERS) and not any(len(cell) > 10000 for cell in cells):
                    header_failure([cell.strip() for cell in cells])
                if len(rows) >= MAX_ROWS + 1 or len(cells) > len(HEADERS) or any(len(cell) > 10000 for cell in cells):
                    invalid("CSV exceeds 5,000 data rows, seven columns or cell limits.")
                rows.append(cells)
        except (UnicodeError, csv.Error):
            invalid("Use valid UTF-8 CSV with well-formed quoted cells.")
    elif lower.endswith(".xlsx"):
        try:
            rows = exact_hsn_workbook_rows(data, hsn_errors=hsn_errors)
        except ZoneError as exc:
            invalid(exc.message)
    else:
        invalid("Only UTF-8 .csv and genuine single-sheet .xlsx files are supported; no .xls or macro-enabled files.")
    rows = normalized_import_dates(rows, invalid)
    if not rows:
        invalid("A header and at least one record are required.")
    headers = [cell.strip() for cell in rows[0]]
    if headers not in IMPORT_LAYOUTS:
        header_failure(headers)
    reviewed = []
    for number, cells in enumerate(rows[1:], 2):
        errors = [] if len(cells) == len(headers) else ["Row must match the header column count."]
        code = cells[0].strip() if cells else ""
        gst_raw = cells[1].strip() if len(cells) > 1 else ""
        status = cells[2].strip().lower() if len(cells) > 2 else ""

        if number in hsn_errors:
            errors.append(hsn_errors[number])
        elif not code:
            errors.append("HSN code: HSN code is required.")
        elif not HSN_DIGITS.fullmatch(code):
            errors.append("HSN code: Use 1 to 16 ASCII digits only. Supply leading-zero or 16-digit codes as text.")

        gst_display = gst_raw
        if not gst_raw:
            errors.append("GST (%): GST is required.")
        else:
            try:
                gst_display = rate(gst_raw, Decimal("100"))
            except ValueError:
                errors.append("GST (%): GST must be a percentage from 0 to 100 with up to six source decimals.")

        if status not in VALID_STATUSES:
            errors.append("Status: Input should be 'active' or 'inactive'.")

        reviewed.append(dict(
            row=number,
            values={
                "code": sanitize_display(code),
                "gst": sanitize_display(gst_display),
                "status": sanitize_display(status),
            },
            errors=errors,
        ))
    if not reviewed:
        invalid("At least one record is required.")
    return reviewed


def review_digest(actor, data, filename):
    message = "\0".join((
        "hsn", str(actor.user.id), actor.session_id, filename,
        hashlib.sha256(data).hexdigest(),
    )).encode()
    return hmac.new(get_settings().signing_key.encode(), message, hashlib.sha256).hexdigest()


def transfer(db, actor, data, filename, confirm=False, digest=None):
    rows = parse(data, filename)

    def work():
        current = authorize_master(db, actor, "hsn", "import", error=hsn.HsnError)
        fingerprint = review_digest(current, data, filename)
        candidate_rows = [row for row in rows if not row["errors"]]
        codes = [row["values"]["code"] for row in candidate_rows]
        gsts = [Decimal(row["values"]["gst"]) for row in candidate_rows]
        existing_codes = set(db.scalars(select(HsnMapping.code).where(HsnMapping.code.in_(codes)))) if codes else set()
        existing_gsts = set(db.scalars(select(HsnMapping.gst).where(HsnMapping.gst.in_(gsts)))) if gsts else set()

        code_counts = {}
        gst_counts = {}
        for code, gst_val in zip(codes, gsts):
            code_counts[code] = code_counts.get(code, 0) + 1
            gst_counts[gst_val] = gst_counts.get(gst_val, 0) + 1

        for row, code, gst_val in zip(candidate_rows, codes, gsts):
            if code_counts[code] > 1:
                row["errors"].append("Duplicate HSN code within this file.")
            if gst_counts[gst_val] > 1:
                row["errors"].append("Duplicate normalized GST rate within this file.")
            if code in existing_codes:
                row["errors"].append("This HSN code already exists (including inactive mappings).")
            if gst_val in existing_gsts:
                row["errors"].append("This normalized GST rate is already assigned (including inactive mappings).")

        invalid_count = sum(bool(row["errors"]) for row in rows)
        accepted = eligible(rows)
        fingerprint = review_stamp(fingerprint, rows)
        if confirm:
            if not accepted or not hmac.compare_digest(digest or "", fingerprint):
                raise hsn.HsnError(
                    "No eligible entries or changed review. Nothing was imported. Review again.",
                    409,
                    "hsn_import_conflict",
                )
            now = utcnow()
            for row in accepted:
                hsn.insert(
                    db,
                    current,
                    HsnFields(
                        code=row["values"]["code"],
                        gst=row["values"]["gst"],
                        status=row["values"]["status"],
                    ),
                    now=now,
                )
            db.commit()
            return outcome(rows, len(accepted))
        db.commit()
        return dict(
            rows=rows,
            valid=bool(accepted),
            digest=fingerprint,
            validCount=len(rows) - invalid_count,
            invalidCount=invalid_count,
        )

    return hsn.transaction(db, work)


def encode(rows, format):
    if format == "csv":
        output = io.StringIO()
        csv.writer(output).writerows(rows)
        return output.getvalue().encode("utf-8-sig")
    output = io.BytesIO()
    book = Workbook()
    try:
        book.active.title = "HSN"
        for row in rows:
            book.active.append(row)
            for cell in book.active[book.active.max_row]:
                cell.data_type = "s"
                cell.number_format = "@"
        style_header_row(book.active)
        book.save(output)
        return output.getvalue()
    finally:
        book.close()


def sample(format):
    return encode([SAMPLE_HEADERS, ["30049099", "12.00", "active"], ["04021010", "5.00", "active"]], format)


@present_export
def export(db, actor, query, status, format):
    def work():
        authorize_master(db, actor, "hsn", "export", error=hsn.HsnError)
        conditions = hsn.filter_conditions(query, status)
        records = list(
            db.scalars(
                select(HsnMapping)
                .where(*conditions)
                .order_by(HsnMapping.code, HsnMapping.id)
                .limit(EXPORT_LIMIT + 1)
            )
        )
        if len(records) > EXPORT_LIMIT:
            raise hsn.HsnError(
                "Export exceeds 5,000 matching HSN mappings. Narrow the search or status filter; no partial file was exported.",
                422,
                "hsn_export_limit",
            )
        rows = [HEADERS]
        for record in records:
            projected = hsn.projection(db, record)
            rows.append([
                record.code,
                display_rate(record.gst),
                record.status,
                safe_text(projected["createdBy"]),
                record.created_at.isoformat(),
                *export_update(projected),
            ])
        db.commit()
        return rows

    return encode(hsn.transaction(db, work), format)
