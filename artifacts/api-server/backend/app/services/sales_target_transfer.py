from app.services.record_updates import export_update
"""Inert bounded transfers, identity/file-bound reviews and atomic create-only commits."""
import csv
from app.services.export_presentation import present_export, normalized_import_dates, style_header_cells
import hashlib
import hmac
import io
import posixpath
import re
import zipfile
from decimal import Decimal, InvalidOperation
from defusedxml import ElementTree
from openpyxl import Workbook
from openpyxl.cell import WriteOnlyCell
from pydantic import ValidationError
from sqlalchemy import func, select
from app.core.config import get_settings
from app.db.sales_target_models import SalesTarget
from app.db.mr_models import MRDirectory
from app.schemas.sales_targets import SalesTargetFields, QUARTERS
from app.services import sales_targets
from app.services.zone_transfer import workbook_rows, safe_text, UNSAFE
from app.services.zones import ZoneError

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 5000
EXPORT_LIMIT = 5000
FIELDS = ("employeeCode", "startYear", "endYear", *QUARTERS, "status")
HEADERS = ["Employee Code", "Start Year", "End Year", "Q1", "Q2", "Q3", "Q4", "Status",
           "Created By", "Created At", "Updated By", "Updated At"]
LABELS = dict(zip(FIELDS, HEADERS))


def invalid(message):
    raise sales_targets.SalesTargetError(message, 422, "sales_target_invalid_file")


def exact_workbook_rows(data):
    rows = workbook_rows(data, max_columns=12)
    # Recover original numeric XML lexemes AFTER shared ZIP/XML/link/formula validation.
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
            for cell in ElementTree.fromstring(archive.read(path)).iter():
                if cell.tag.rsplit("}", 1)[-1] != "c" or cell.attrib.get("t", "n") != "n":
                    continue
                match = re.fullmatch(r"([B-G])([0-9]+)", cell.attrib.get("r", ""))
                if not match or int(match[2]) < 2:
                    continue
                index, column = int(match[2]) - 1, ord(match[1]) - ord("A")
                value = next((node.text for node in cell if node.tag.rsplit("}", 1)[-1] == "v"), None)
                if value is None or index >= len(rows) or column >= len(rows[index]):
                    continue
                amount = Decimal(value)
                # Cap before expansion of exponent notation, including adversarial long/huge exponents.
                precision = 0 if column in (1, 2) else 2
                maximum = Decimal("9999") if precision == 0 else Decimal("999999999999.99")
                if (not amount.is_finite() or amount < 0 or amount > maximum
                        or amount.as_tuple().exponent < -precision):
                    text = "invalid numeric value"
                else:
                    text = format(amount, "f")
                rows[index][column] = text
        return rows
    except (InvalidOperation, ValueError, KeyError, StopIteration, zipfile.BadZipFile):
        invalid("Malformed workbook amount or worksheet.")


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise sales_targets.SalesTargetError("Use a non-empty file no larger than 2 MiB.", 413, "sales_target_file_limit")
    if filename.lower().endswith(".csv"):
        try:
            rows = []
            for row in csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True):
                if len(rows) >= MAX_ROWS + 1 or len(row) > 12 or any(len(cell) > 10000 for cell in row):
                    invalid("CSV exceeds 5,000 data rows, 12 columns or 10,000 characters per cell.")
                rows.append(row)
        except (UnicodeError, csv.Error):
            invalid("Use valid UTF-8 CSV with well-formed quoted cells.")
    elif filename.lower().endswith(".xlsx"):
        try:
            rows = exact_workbook_rows(data)
        except ZoneError as exc:
            invalid(exc.message)
    else:
        invalid("Only UTF-8 .csv and genuine .xlsx are supported. No .xls or macro-enabled files.")
    rows = normalized_import_dates(rows, invalid)
    if not rows or rows[0] not in (HEADERS[:7], HEADERS[:8], HEADERS):
        invalid("Use the seven-column legacy schema, eight business columns or twelve-column current export in exact order.")
    width = len(rows[0])
    reviewed = []
    for number, cells in enumerate(rows[1:], 2):
        errors = [] if len(cells) == width else ["Row must match the header column count."]
        values = {key: cells[index].strip() if index < len(cells) else "" for index, key in enumerate(FIELDS)}
        code = values["employeeCode"]
        if code.startswith("'") and (code[1:].startswith("'") or UNSAFE.match(code[1:])):
            values["employeeCode"] = code[1:]
        if width == 7:
            values["status"] = "active"
        else:
            values["status"] = values["status"].lower()
        reviewed.append(dict(row=number, values=values, errors=errors))
    if not reviewed:
        invalid("At least one record is required.")
    return reviewed


def review_digest(actor, data, filename):
    message = "\0".join(("sales_target", str(actor.user.id), actor.session_id, filename,
                          hashlib.sha256(data).hexdigest())).encode()
    return hmac.new(get_settings().signing_key.encode(), message, hashlib.sha256).hexdigest()


def transfer(db, actor, data, filename, confirm=False, digest=None):
    from app.services.import_review import eligible, outcome, review_stamp
    def work():
        current = sales_targets.authorize(db, actor, "import")
        rows = parse(data, filename)
        fingerprint = review_digest(current, data, filename)
        codes = {row["values"]["employeeCode"].lower().replace("\0", "\ufffd") for row in rows}
        references = list(db.scalars(select(MRDirectory).where(func.lower(MRDirectory.employeeCode).in_(codes))))
        by_code = {mr.employeeCode.lower(): mr for mr in references}
        existing = set(db.execute(select(SalesTarget.mrId, SalesTarget.startYear).where(
            SalesTarget.deleted_at.is_(None), SalesTarget.mrId.in_([mr.id for mr in references]))).all())
        seen = set()
        clean = []
        for row in rows:
            values = row["values"]
            mr = by_code.get(values["employeeCode"].lower())
            if not mr:
                row["errors"].append("Employee Code must match a saved server MR; missing records cannot be imported.")
            else:
                try:
                    sales_targets.reference(db, mr.id, lock=True)
                except sales_targets.SalesTargetError as exc:
                    row["errors"].append(exc.message)
            candidate = {key: values[key] for key in FIELDS if key != "employeeCode"}
            candidate["mrId"] = mr.id if mr else None
            for key in ("startYear", "endYear"):
                if re.fullmatch(r"[0-9]{1,4}", candidate[key]):
                    candidate[key] = int(candidate[key])
            try:
                fields = SalesTargetFields(**candidate)
                values.update({key: str(getattr(fields, key)) for key in FIELDS if key != "employeeCode"})
                key = (fields.mrId, fields.startYear)
                if key in existing:
                    row["errors"].append("A sales target already exists for this MR and financial year.")
                if key in seen:
                    row["errors"].append("Duplicate Employee Code and financial year within this file.")
                seen.add(key)
                if not row["errors"]:
                    clean.append(fields)
            except ValidationError as exc:
                for error in exc.errors(include_input=False):
                    field = error["loc"][0] if error["loc"] else None
                    if field == "mrId":
                        continue
                    if field in LABELS:
                        row["errors"].append(f"{LABELS[field]}: {error['msg']}")
                    else:
                        row["errors"].append("Financial end year must be the consecutive year after start year.")
        invalid_count = sum(bool(row["errors"]) for row in rows)
        accepted = eligible(rows)
        fingerprint = review_stamp([fingerprint, [fields.model_dump(mode="json") for fields in clean]], rows)
        if confirm:
            if not accepted or not hmac.compare_digest(digest or "", fingerprint):
                raise sales_targets.SalesTargetError("No eligible entries or changed review. Nothing was imported. Review again.",
                                                    409, "sales_target_import_conflict")
            for fields in clean:
                sales_targets.insert(db, current, fields)
            db.commit()
            return outcome(rows, len(clean))
        db.commit()
        return dict(rows=rows, valid=bool(accepted), digest=fingerprint,
                    validCount=len(rows) - invalid_count, invalidCount=invalid_count)
    return sales_targets.transaction(db, work)


def encode(rows, format):
    if format == "csv":
        output = io.StringIO()
        csv.writer(output).writerows(rows)
        return output.getvalue().encode("utf-8-sig")
    output = io.BytesIO()
    book = Workbook(write_only=True)
    try:
        sheet = book.create_sheet("SalesTargets")
        for row_index, row in enumerate(rows):
            cells = []
            for value in row:
                cell = WriteOnlyCell(sheet, value=value)
                cell.data_type = "s"
                cells.append(cell)
            if row_index == 0:
                style_header_cells(cells)
            sheet.append(cells)
        book.save(output)
        return output.getvalue()
    finally:
        book.close()


def sample(db, actor, format):
    def work():
        sales_targets.authorize(db, actor, "import")
        now = sales_targets.datetime.now(sales_targets.timezone.utc)
        year = now.year - (now.month < 4)
        start_year, end_year = str(year), str(year + 1)
        codes = list(db.scalars(
            select(MRDirectory.employeeCode)
            .where(MRDirectory.deleted_at.is_(None))
            .order_by(func.lower(MRDirectory.employeeCode), MRDirectory.employeeCode, MRDirectory.id)
        ))
        db.commit()
        rows = [HEADERS[:8]]
        if codes:
            for code in codes:
                rows.append([safe_text(code), start_year, end_year,
                             "0.00", "0.00", "0.00", "0.00", "active"])
        else:
            rows.append(["MR-001", start_year, end_year,
                         "0.00", "0.00", "0.00", "0.00", "active"])
        return rows
    return encode(sales_targets.transaction(db, work), format)


@present_export
def export(db, actor, filters, format):
    def work():
        sales_targets.authorize(db, actor, "export")
        clauses = sales_targets.predicates(**{**filters, "query": ""})
        candidates = sales_targets.encrypted.complete(db, SalesTarget, clauses, None,
            prepare=lambda rows: sales_targets.search_matcher(db, filters.get("query", ""), rows))
        records = sales_targets.projections(db, select(SalesTarget).where(SalesTarget.id.in_([row.id for row in candidates]))
                                           .order_by(SalesTarget.created_at.desc(), SalesTarget.id.desc())
                                           .limit(EXPORT_LIMIT + 1))
        if len(records) > EXPORT_LIMIT:
            raise sales_targets.SalesTargetError("Export exceeds 5,000 matching targets. Narrow the applied filters.",
                                                422, "sales_target_export_limit")
        rows = [HEADERS]
        for record in records:
            rows.append([safe_text(record["employeeCode"]), str(record["startYear"]), str(record["endYear"]),
                         *(record[key] for key in QUARTERS), record["status"],
                         safe_text(record["createdBy"]), record["createdAt"].isoformat(),
                         *export_update(record)])
        db.commit()
        return rows
    return encode(sales_targets.transaction(db, work), format)
