"""Bounded, create-only Symptom Master transfers; uploaded bytes are never persisted."""
import csv
import hashlib
import hmac
import io
import json
import uuid

from openpyxl import Workbook
from pydantic import ValidationError
from sqlalchemy import Text, cast, func, select
from sqlalchemy.dialects.postgresql import ARRAY

from app.core.config import get_settings
from app.core.security import utcnow
from app.db.episode_models import Symptom
from app.db.models import AuditEvent
from app.schemas.episodes import SymptomFields
from app.services import symptoms
from app.services.export_presentation import normalized_import_dates, present_export, style_header_row
from app.services.import_review import eligible, outcome, review_stamp
from app.services.master_policy import authorize_master
from app.services.record_updates import actor_labels, export_update, record_update
from app.services.zone_transfer import UNSAFE, safe_text, workbook_rows
from app.services.zones import ZoneError

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 5000
EXPORT_LIMIT = 5000
HEADERS = ["Symptom Name", "Status", "Created By", "Created At", "Updated By", "Updated At"]
SAMPLE_HEADERS = HEADERS[:2]
STATUS_MAP = {"active": "Active", "inactive": "Inactive"}


def invalid(message):
    raise symptoms.SymptomError(message, 422, "symptom_invalid_file")


def sanitize_display(value):
    return "".join("\ufffd" if 0xD800 <= ord(char) <= 0xDFFF or char in "\ufffe\uffff" else char for char in value)


def has_invalid_unicode(value):
    return any(0xD800 <= ord(char) <= 0xDFFF or char in "\ufffe\uffff" for char in value)


def header_failure(headers):
    # Quote controls and bound each echoed header; never include data records.
    received = ", ".join(json.dumps(cell[:80], ensure_ascii=True) for cell in headers[:6])
    expected = "Symptom Name, Status OR Symptom Name, Status, Created By, Created At, Updated By, Updated At"
    if len(headers) not in (2, 6):
        reason = f"Received {len(headers)} columns; exactly 2 or 6 are required."
    elif len(set(headers)) != len(headers):
        reason = "Repeated header names."
    else:
        layout = SAMPLE_HEADERS if len(headers) == 2 else HEADERS
        position = next(i for i, pair in enumerate(zip(headers, layout)) if pair[0] != pair[1])
        reason = f"Column {position + 1} must be {json.dumps(layout[position])}."
    invalid(
        f"Symptom file header mismatch (not a data-row count error). {reason} "
        f"Expected, in order: {expected}. Received bounded headers: [{received}]. "
        "Use the CSV or genuine XLSX sample/export without extra or reordered columns."
    )


def parse(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise symptoms.SymptomError("Use a non-empty file no larger than 2 MiB.", 413, "symptom_file_limit")
    if filename.lower().endswith(".csv"):
        try:
            rows = []
            for cells in csv.reader(io.StringIO(data.decode("utf-8-sig")), strict=True):
                if not rows and len(cells) > 6 and not any(len(cell) > 10000 for cell in cells):
                    header_failure([cell.strip() for cell in cells])
                if len(rows) >= MAX_ROWS + 1 or len(cells) > 6 or any(len(cell) > 10000 for cell in cells):
                    invalid("CSV exceeds 5,000 data rows, six columns or cell limits.")
                rows.append(cells)
        except (UnicodeError, csv.Error):
            invalid("Use valid UTF-8 CSV with well-formed quoted cells.")
    elif filename.lower().endswith(".xlsx"):
        try:
            rows = workbook_rows(data, max_columns=6)
        except ZoneError as exc:
            invalid(exc.message)
    else:
        invalid("Only UTF-8 .csv and genuine single-sheet .xlsx files are supported; no .xls or macro-enabled files.")
    rows = normalized_import_dates(rows, invalid)
    if not rows:
        invalid("A header and at least one record are required.")
    headers = [cell.strip() for cell in rows[0]]
    if headers not in (SAMPLE_HEADERS, HEADERS):
        header_failure(headers)
    reviewed = []
    for number, cells in enumerate(rows[1:], 2):
        errors = [] if len(cells) == len(headers) else ["Row must match the header column count."]
        raw_name = cells[0].strip() if cells else ""
        if raw_name.startswith("'") and (raw_name[1:].startswith("'") or UNSAFE.match(raw_name[1:])):
            raw_name = raw_name[1:]
        name = raw_name
        if has_invalid_unicode(name):
            errors.append("Symptom Name: Name contains unsupported characters.")
        else:
            try:
                name = SymptomFields(name=name, status="Active").name
            except ValidationError as exc:
                errors.extend(f"Symptom Name: {err['msg']}" for err in exc.errors(include_input=False))
        raw_status = cells[1].strip() if len(cells) > 1 else ""
        status = STATUS_MAP.get(raw_status.lower())
        if status is None:
            errors.append("Status: Input should be 'Active' or 'Inactive'.")
            display_status = raw_status
        else:
            display_status = status
        reviewed.append(dict(
            row=number,
            values={"name": sanitize_display(name), "status": sanitize_display(display_status)},
            errors=errors,
        ))
    if not reviewed:
        invalid("At least one record is required.")
    return reviewed


def review_digest(actor, data, filename):
    message = "\0".join((
        "symptom", str(actor.user.id), actor.session_id, filename,
        hashlib.sha256(data).hexdigest(),
    )).encode()
    return hmac.new(get_settings().signing_key.encode(), message, hashlib.sha256).hexdigest()


def transfer(db, actor, data, filename, confirm=False, digest=None):
    rows = parse(data, filename)

    def work():
        current = authorize_master(db, actor, "symptom", "import", error=symptoms.SymptomError)
        fingerprint = review_digest(current, data, filename)
        candidate_rows = [row for row in rows if not row["errors"]]
        names = [row["values"]["name"] for row in candidate_rows]
        if names:
            keys = list(db.scalars(select(func.lower(func.btrim(func.unnest(cast(names, ARRAY(Text))))))))
            existing = set(db.scalars(select(Symptom.normalized_name).where(Symptom.normalized_name.in_(keys))))
        else:
            keys, existing = [], set()
        counts = {}
        for key in keys:
            counts[key] = counts.get(key, 0) + 1
        for row, key in zip(candidate_rows, keys):
            if counts[key] > 1:
                row["errors"].append("Duplicate symptom name within this file.")
            if key in existing:
                row["errors"].append("A symptom with this name already exists, including inactive entries.")
        invalid_count = sum(bool(row["errors"]) for row in rows)
        accepted = eligible(rows)
        fingerprint = review_stamp(fingerprint, rows)
        if confirm:
            if not accepted or not hmac.compare_digest(digest or "", fingerprint):
                raise symptoms.SymptomError(
                    "No eligible entries or changed review. Nothing was imported. Review again.",
                    409,
                    "symptom_import_conflict",
                )
            now = utcnow()
            request_id = db.info.get("request_id")
            for row in accepted:
                fields = SymptomFields(name=row["values"]["name"], status=row["values"]["status"])
                row_request_id = uuid.uuid4()
                payload = json.dumps(
                    {"name": fields.name, "requestId": str(row_request_id), "status": fields.status},
                    sort_keys=True,
                    separators=(",", ":"),
                )
                record = Symptom(
                    id=uuid.uuid4(),
                    request_id=row_request_id,
                    name=fields.name,
                    status=fields.status,
                    version=1,
                    creation_payload=payload,
                    created_by=current.user.id,
                    updated_by=current.user.id,
                    created_at=now,
                    updated_at=now,
                )
                db.add(record)
                db.flush()
                # Nonclinical catalogue audit only; no clinical episode or patient references.
                db.add(AuditEvent(
                    actor_id=current.user.id,
                    session_id=current.session_id,
                    action="symptom_create",
                    resource_type="symptom",
                    resource_id=record.id,
                    outcome="success",
                    request_id=request_id,
                    created_at=now,
                ))
            db.add(AuditEvent(
                actor_id=current.user.id,
                session_id=current.session_id,
                action="symptom_import",
                resource_type="symptom",
                resource_id=None,
                outcome="success",
                request_id=request_id,
                created_at=now,
            ))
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

    return symptoms.transaction(db, work)


def encode(rows, format):
    if format == "csv":
        output = io.StringIO()
        csv.writer(output, lineterminator="\r\n").writerows(rows)
        return output.getvalue().encode("utf-8-sig")
    output = io.BytesIO()
    book = Workbook()
    try:
        book.active.title = "Symptoms"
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
    return encode([SAMPLE_HEADERS, ["Sneezing", "Active"], ["Nasal congestion", "Active"]], format)


@present_export
def export(db, actor, query, status, format):
    def work():
        authorize_master(db, actor, "symptom", "export", error=symptoms.SymptomError)
        conditions = []
        if query.strip():
            term = query.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            conditions.append(Symptom.name.ilike(f"%{term}%", escape="\\"))
        if status != "All":
            conditions.append(Symptom.status == status)
        records = list(db.scalars(
            select(Symptom).where(*conditions).order_by(Symptom.normalized_name, Symptom.id).limit(EXPORT_LIMIT + 1)
        ))
        if len(records) > EXPORT_LIMIT:
            raise symptoms.SymptomError(
                "Export exceeds 5,000 matching symptoms. Narrow the search or status filter; no partial file was exported.",
                422,
                "symptom_export_limit",
            )
        creators = actor_labels(db, {record.created_by for record in records})
        rows = [HEADERS]
        for record in records:
            upd = record_update(db, record, "symptom")
            rows.append([
                safe_text(record.name),
                record.status,
                safe_text(creators.get(record.created_by, "Backend user")),
                record.created_at.isoformat(),
                *export_update(upd),
            ])
        db.commit()
        return rows

    return encode(symptoms.transaction(db, work), format)
