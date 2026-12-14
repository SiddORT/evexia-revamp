"""Zone-aligned, bounded, create-only transfers; uploaded bytes are never persisted."""
import csv
import hashlib
import hmac
import io
import json

from openpyxl import Workbook
from pydantic import ValidationError
from sqlalchemy import Text, cast, func, select
from sqlalchemy.dialects.postgresql import ARRAY

from app.core.config import get_settings
from app.db.language_models import Language
from app.schemas.languages import LanguageFields
from app.services import languages
from app.services.export_presentation import normalized_import_dates, present_export, style_header_row
from app.services.import_review import eligible, outcome, review_stamp
from app.services.record_updates import export_update
from app.services.zone_transfer import workbook_rows, safe_text, UNSAFE
from app.services.zones import ZoneError

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 1000
EXPORT_LIMIT = 1000
HEADERS = ["Language Name", "Status", "Created By", "Created At", "Updated By", "Updated At"]
SAMPLE_HEADERS = HEADERS[:2]
LEGACY_HEADERS = ["Language name"]
VALID_STATUSES = ("active", "inactive")


def invalid(message):
    raise languages.LanguageError(message, 422, "language_invalid_file")


def sanitize_display(text):
    return "".join("\ufffd" if 0xD800 <= ord(char) <= 0xDFFF or char in "\ufffe\uffff" else char for char in text)


def header_failure(headers):
    # Quote controls and bound each echoed header; never include data records.
    received = ", ".join(json.dumps(cell[:80], ensure_ascii=True) for cell in headers[:6])
    expected = ("Language Name, Status OR Language Name, Status, Created By, Created At, Updated By, Updated At "
                "(legacy Language name backups are also accepted)")
    if len(headers) not in (1, 2, 6):
        reason = f"Received {len(headers)} columns; exactly 2 or 6 are required (or 1 for legacy backups)."
    elif len(set(headers)) != len(headers):
        reason = "Repeated header names."
    else:
        layout = LEGACY_HEADERS if len(headers) == 1 else SAMPLE_HEADERS if len(headers) == 2 else HEADERS
        position = next(i for i, pair in enumerate(zip(headers, layout)) if pair[0] != pair[1])
        reason = f"Column {position + 1} must be {json.dumps(layout[position])}."
    invalid(f"Language file header mismatch (not a data-row count error). {reason} "
            f"Expected, in order: {expected}. Received bounded headers: [{received}]. "
            "Use the CSV or genuine XLSX sample/backup without extra or reordered columns.")


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise languages.LanguageError("Use a non-empty file no larger than 2 MiB.", 413, "language_file_limit")
    if filename.lower().endswith(".csv"):
        try:
            rows = []
            for cells in csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True):
                if not rows and len(cells) > 6 and not any(len(cell) > 10000 for cell in cells):
                    header_failure([cell.strip() for cell in cells])
                if len(rows) >= MAX_ROWS + 1 or len(cells) > 6 or any(len(cell) > 10000 for cell in cells):
                    invalid("CSV exceeds 1,000 records, six columns or cell limits.")
                rows.append(cells)
        except (UnicodeError, csv.Error):
            invalid("Use valid UTF-8 CSV with well-formed quoted cells.")
    elif filename.lower().endswith(".xlsx"):
        try:
            rows = workbook_rows(data)
        except ZoneError as exc:
            invalid(exc.message)
    else:
        invalid("Only UTF-8 .csv and genuine single-sheet .xlsx files are supported; no .xls or macro-enabled files.")
    rows = normalized_import_dates(rows, invalid)
    if not rows:
        invalid("A header and at least one record are required.")
    headers = [cell.strip() for cell in rows[0]]
    if headers not in (SAMPLE_HEADERS, HEADERS, LEGACY_HEADERS):
        header_failure(headers)
    legacy = headers == LEGACY_HEADERS
    reviewed = []
    for number, cells in enumerate(rows[1:], 2):
        errors = [] if len(cells) == len(headers) else ["Row must match the header column count."]
        name = cells[0].strip() if cells else ""
        # This is the documented convention for ALL Language transfer files:
        # double literal leading apostrophes; prefix formula-like names with one.
        if name.startswith("'") and (name[1:].startswith("'") or UNSAFE.match(name[1:])):
            name = name[1:]
        try:
            name = LanguageFields(name=name).name
        except ValidationError as exc:
            errors.extend(f"Language Name: {e['msg']}" for e in exc.errors(include_input=False))
        status = "active" if legacy else (cells[1].strip().lower() if len(cells) > 1 else "")
        if status not in VALID_STATUSES:
            errors.append("Status: Input should be 'active' or 'inactive'")
        # Sanitize invalid surrogate/noncharacter text so even an invalid review
        # can be safely serialized; these rows remain ineligible for insertion.
        reviewed.append(dict(row=number, values={"name": sanitize_display(name), "status": sanitize_display(status)},
                             errors=errors))
    if not reviewed:
        invalid("At least one record is required.")
    return reviewed


def normalized(value):
    return func.lower(value.collate("pg_c_utf8"))


def review_digest(actor, data, filename):
    message = "\0".join(("language", str(actor.user.id), actor.session_id, filename,
                          hashlib.sha256(data).hexdigest())).encode()
    return hmac.new(get_settings().signing_key.encode(), message, hashlib.sha256).hexdigest()


def transfer(db, actor, data, filename, confirm=False, digest=None):
    rows = parse(data, filename)
    def work():
        current = languages.authorize(db, actor, "import")
        fingerprint = review_digest(current, data, filename)
        # Do not send invalid NUL/control text to PostgreSQL. Invalid rows already
        # carry field errors, and never participate in successful insertion.
        candidate_rows = [row for row in rows if not row["errors"]]
        names = [row["values"]["name"] for row in candidate_rows]
        keys = list(db.scalars(select(normalized(func.unnest(cast(names, ARRAY(Text)))))))
        existing = set(db.scalars(select(normalized(Language.name)).where(
            Language.deleted_at.is_(None), normalized(Language.name).in_(keys))))
        counts = {}
        for key in keys:
            counts[key] = counts.get(key, 0) + 1
        for row, key in zip(candidate_rows, keys):
            if counts[key] > 1:
                row["errors"].append("Duplicate language name within this file.")
            if key in existing:
                row["errors"].append("A non-deleted language already uses this name.")
        invalid_count = sum(bool(row["errors"]) for row in rows)
        accepted = eligible(rows)
        fingerprint = review_stamp(fingerprint, rows)
        if confirm:
            if not accepted or not hmac.compare_digest(digest or "", fingerprint):
                raise languages.LanguageError("No eligible entries or changed review. Nothing was imported. Review again.",
                                              409, "language_import_conflict")
            for row in accepted:
                languages.insert(db, current, LanguageFields(name=row["values"]["name"]), status=row["values"]["status"])
            # Unique index races, audits and retained create histories share this commit.
            db.commit()
            return outcome(rows, len(accepted))
        db.commit()
        return dict(rows=rows, valid=bool(accepted), digest=fingerprint,
                    validCount=len(rows) - invalid_count, invalidCount=invalid_count)
    return languages.transaction(db, work)


def encode(rows, format):
    if format == "csv":
        output = io.StringIO()
        csv.writer(output).writerows(rows)
        return output.getvalue().encode("utf-8-sig")
    output = io.BytesIO()
    book = Workbook()
    try:
        book.active.title = "Languages"
        for row in rows:
            book.active.append(row)
            for cell in book.active[book.active.max_row]:
                cell.data_type = "s"
        style_header_row(book.active)
        book.save(output)
        return output.getvalue()
    finally:
        book.close()


def sample(format):
    return encode([SAMPLE_HEADERS, ["Example language", "active"]], format)


@present_export
def export(db, actor, query, format):
    def work():
        languages.authorize(db, actor, "export")
        filters = [Language.deleted_at.is_(None)]
        if query.strip():
            escaped = query.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            filters.append(Language.name.collate("pg_c_utf8").ilike("%" + escaped + "%", escape="\\"))
        records = list(db.scalars(select(Language).where(*filters)
                                 .order_by(Language.created_at.desc(), Language.id.desc()).limit(EXPORT_LIMIT + 1)))
        if len(records) > EXPORT_LIMIT:
            raise languages.LanguageError("Export exceeds 1,000 matching languages. Narrow the name search; no partial file was exported.",
                                          422, "language_export_limit")
        rows = [HEADERS]
        for record in records:
            projected = languages.projection(db, record)
            rows.append([safe_text(record.name), record.status, safe_text(projected["createdBy"]),
                         record.created_at.isoformat(), *export_update(projected)])
        db.commit()
        return rows
    return encode(languages.transaction(db, work), format)
