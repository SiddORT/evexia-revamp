from app.services.record_updates import export_update
"""Bounded, inert spreadsheet transfer. File bytes are never persisted."""
import csv
from app.services.export_presentation import present_export, normalized_import_dates
import hashlib
import hmac
import io
import json
import re
import zipfile

from defusedxml import ElementTree
from openpyxl import Workbook, load_workbook
from pydantic import ValidationError
from sqlalchemy import Text, cast, func, select
from sqlalchemy.dialects.postgresql import ARRAY

from app.db.zone_models import Zone
from app.schemas.zones import ZoneFields
from app.services import zones
from app.services.import_review import eligible, outcome, review_stamp

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 1000
EXPORT_LIMIT = 1000
HEADERS = ["Zone Name", "Status", "Created By", "Created At", "Updated By", "Updated At"]
UNSAFE = re.compile(r"^[\s\x00-\x1f]*[=+\-@]")


def safe_text(value):
    text = str(value)
    return "'" + text if UNSAFE.match(text) or text.startswith("'") else text


def invalid(message="Invalid file. Use UTF-8 CSV or a genuine, single-sheet .xlsx template."):
    raise zones.ZoneError(message, 422, "zone_invalid_file")


def header_failure(headers):
    # Quote controls and bound each echoed header; never include data records.
    received = ", ".join(json.dumps(cell[:80], ensure_ascii=True) for cell in headers[:6])
    expected = "Zone Name, Status OR Zone Name, Status, Created By, Created At, Updated By, Updated At"
    if len(headers) not in (2, 6):
        reason = f"Received {len(headers)} columns; exactly 2 or 6 are required."
    elif len(set(headers)) != len(headers):
        reason = "Repeated header names."
    else:
        layout = HEADERS[:2] if len(headers) == 2 else HEADERS
        position = next(i for i, pair in enumerate(zip(headers, layout)) if pair[0] != pair[1])
        reason = f"Column {position + 1} must be {json.dumps(layout[position])}."
    invalid(f"Zone file header mismatch (not a data-row count error). {reason} "
            f"Expected, in order: {expected}. Received bounded headers: [{received}]. "
            "Use the CSV or genuine XLSX sample/backup without extra or reordered columns.")


def workbook_rows(data, max_columns=6):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            members = archive.infolist()
            if len(members) > 100 or sum(item.file_size for item in members) > 8 * 1024 * 1024:
                invalid("Workbook exceeds decompressed size or archive-entry limits.")
            names = [item.filename for item in members]
            if len(set(names)) != len(names):
                invalid()
            cells = 0
            for item in members:
                if item.flag_bits & 1 or item.file_size > 4 * 1024 * 1024:
                    invalid()
                name = item.filename.lower()
                if any(part in name for part in ("vbaproject", "externallink", "macros", "embedding")):
                    invalid("Macros, embedded objects and external spreadsheet links are not supported.")
                if name.endswith((".xml", ".rels")):
                    root = ElementTree.fromstring(archive.read(item))
                    for node in root.iter():
                        tag = node.tag.rsplit("}", 1)[-1]
                        if tag == "f" or node.attrib.get("TargetMode") == "External":
                            invalid("Formulas and external links are not supported.")
                        if tag == "Override" and "macroEnabled" in node.attrib.get("ContentType", ""):
                            invalid("Macro-enabled workbooks are not supported.")
                        if tag == "c":
                            cells += 1
                            if cells > max_columns * (MAX_ROWS + 1):
                                invalid("Workbook exceeds the bounded cell limit.")
                            if name.startswith("xl/worksheets/"):
                                coordinate = re.fullmatch(r"([A-Z]{1,2})([1-9][0-9]{0,3})", node.attrib.get("r", ""))
                                column = 0
                                if coordinate:
                                    for character in coordinate[1]:
                                        column = column * 26 + ord(character) - ord("A") + 1
                                if not coordinate or column > max_columns or int(coordinate[2]) > MAX_ROWS + 1:
                                    invalid("Workbook cell coordinates exceed the row/column bounds.")
                        if tag == "row" and name.startswith("xl/worksheets/"):
                            number = node.attrib.get("r", "")
                            if not number.isdigit() or not 1 <= int(number) <= MAX_ROWS + 1:
                                invalid("Workbook row coordinates exceed the limit.")
                        if node.text and len(node.text) > 10000:
                            invalid("Workbook cell or XML text exceeds the limit.")
        book = load_workbook(io.BytesIO(data), read_only=True, data_only=False, keep_links=False)
        try:
            if len(book.worksheets) != 1:
                invalid("Use exactly one worksheet.")
            sheet = book.worksheets[0]
            if (sheet.max_row or 0) > MAX_ROWS + 1 or (sheet.max_column or 0) > max_columns:
                invalid("Workbook exceeds the record or column bound.")
            # Do not trust an understated producer-controlled dimension to hide
            # rows/cells. Coordinates were bounded independently above.
            sheet.reset_dimensions()
            rows = []
            for row in sheet.iter_rows():
                if len(rows) >= MAX_ROWS + 1:
                    invalid("Import is limited to 1,000 records.")
                values = []
                for cell in row:
                    if cell.data_type == "f":
                        invalid("Formulas are not supported.")
                    value = "" if cell.value is None else str(cell.value)
                    if len(value) > 10000:
                        invalid("A cell exceeds the limit.")
                    values.append(value)
                rows.append(values)
            if rows:
                width = len(rows[0])
                rows = [row + [""] * max(0, width - len(row)) for row in rows]
            return rows
        finally:
            book.close()
    except zones.ZoneError:
        raise
    except Exception:
        invalid()


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise zones.ZoneError("Use a non-empty file no larger than 2 MiB.", 413, "zone_file_limit")
    if filename.lower().endswith(".csv"):
        try:
            reader = csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True)
            rows = []
            for row in reader:
                if not rows and len(row) > 6 and not any(len(cell) > 10000 for cell in row):
                    header_failure([cell.strip() for cell in row])
                if len(rows) >= MAX_ROWS + 1 or len(row) > 6 or any(len(cell) > 10000 for cell in row):
                    invalid("CSV exceeds 1,000 records, six columns or cell limits.")
                rows.append(row)
        except (UnicodeError, csv.Error):
            invalid("CSV must be valid UTF-8 with well-formed quoted cells.")
    elif filename.lower().endswith(".xlsx"):
        rows = workbook_rows(data)
    else:
        invalid("Only .csv and .xlsx are supported; .xls and macro-enabled files are not accepted.")
    rows = normalized_import_dates(rows, invalid)
    if not rows:
        invalid("A header and at least one record are required.")
    headers = [cell.strip() for cell in rows[0]]
    if headers not in (HEADERS[:2], HEADERS):
        header_failure(headers)
    reviewed, seen = [], set()
    for number, cells in enumerate(rows[1:], 2):
        errors = []
        if len(cells) != len(headers):
            errors.append("Row must match the header column count.")
        name = cells[0].strip() if cells else ""
        # Our six-column portable exports escape leading apostrophes as well as
        # formula-like text. Decode only this documented export convention.
        if len(headers) == 6 and name.startswith("'") and (name[1:].startswith("'") or UNSAFE.match(name[1:])):
            name = name[1:]
        status = cells[1].strip().lower() if len(cells) > 1 else ""
        try:
            name = ZoneFields(name=name, status=status).name
        except ValidationError as exc:
            errors.extend(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors(include_input=False))
        key = name.lower()
        if key in seen:
            errors.append("Duplicate name within this file.")
        seen.add(key)
        reviewed.append(dict(row=number, name=name, status=status, errors=errors))
    if not reviewed:
        invalid("At least one record is required.")
    return reviewed


def transfer(db, actor, data, filename, confirm=False, digest=None):
    rows = parse(data, filename)
    def work():
        current = zones.authorize(db, actor, "zone.import")
        # Match exactly the database lower() uniqueness semantics.
        # Invalid names (including NUL) must not be sent to PostgreSQL while
        # preparing a row-level review.
        names = [row["name"] if not row["errors"] else "" for row in rows]
        normalized = list(db.scalars(select(func.lower(func.unnest(cast(names, ARRAY(Text)))))))
        seen = set()
        existing = set(db.scalars(select(func.lower(Zone.name)).where(
            Zone.deleted_at.is_(None), func.lower(Zone.name).in_(normalized))))
        for row, key in zip(rows, normalized):
            if key in seen and "Duplicate name within this file." not in row["errors"]:
                row["errors"].append("Duplicate name within this file.")
            if key in existing:
                row["errors"].append("A non-deleted zone already uses this name.")
            seen.add(key)
        fingerprint = review_stamp(
            ["zone", str(current.user.id), current.session_id, filename, hashlib.sha256(data).hexdigest()], rows)
        accepted = eligible(rows)
        valid = bool(accepted)
        if confirm:
            if not valid or not hmac.compare_digest(digest or "", fingerprint):
                raise zones.ZoneError("No eligible entries, or the reviewed entries changed. Nothing was imported. Review again.", 409, "zone_import_conflict")
            for row in accepted:
                zones.insert(db, current, ZoneFields(name=row["name"], status=row["status"]))
            db.commit()
            return outcome(rows, len(accepted))
        db.commit()
        return dict(rows=rows, valid=valid, digest=fingerprint)
    return zones.transaction(db, work)


@present_export
def export(db, actor, query, status, format):
    def work():
        zones.authorize(db, actor, "zone.export")
        records = list(db.scalars(select(Zone).where(*zones.predicates(query, status))
                                  .order_by(Zone.created_at.desc(), Zone.id.desc()).limit(EXPORT_LIMIT + 1)))
        if len(records) > EXPORT_LIMIT:
            raise zones.ZoneError("Export exceeds 1,000 matching records. Narrow the name/status filters.", 422, "zone_export_limit")
        rows = [HEADERS]
        for record in records:
            projected = zones.projection(db, record)
            rows.append([safe_text(record.name), record.status, safe_text(projected["createdBy"]),
                         record.created_at.isoformat(), *export_update(projected)])
        db.commit()
        return rows
    rows = zones.transaction(db, work)
    if format == "csv":
        output = io.StringIO()
        csv.writer(output).writerows(rows)
        return output.getvalue().encode("utf-8-sig")
    book = Workbook()
    for row in rows:
        book.active.append(row)
        for cell in book.active[book.active.max_row]:
            cell.data_type = "s"
    output = io.BytesIO()
    book.save(output)
    book.close()
    return output.getvalue()
