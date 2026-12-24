"""Original participants only; all writes serialize on their saved appointment."""
import hashlib
import json
import uuid
from datetime import timedelta
from decimal import Decimal
from io import BytesIO
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError
from app.core.config import get_settings
from app.core.security import utcnow
from app.db.allergy_result_models import AllergyConducted as Conducted, AllergyResultRevision as Revision
from app.db.allergy_result_models import AllergyClinicalReview as Review, AllergyReport as Report
from app.services import allergy_schedules as schedules
from app.services.account_crypto import AccountCrypto
from app.services.allergy_extraction import inspect_pdf, LIMIT
from app.services.storage import get_storage
from app.services.verification import verify
from app.services.file_locks import operation
from app.services.file_policy import FileError


class ResultCrypto(AccountCrypto):
    @staticmethod
    def aad(record_id, field):
        if field != "payload":
            raise ValueError("Unsupported result evidence")
        return f"evexia:allergy-results:v1:{uuid.UUID(str(record_id))}:payload".encode()

    @staticmethod
    def validate(field, value):
        if field != "payload" or not isinstance(value, str) or not 1 <= len(value) <= 1000000:
            raise ValueError("Invalid result evidence")

    def seal(self, record_id, payload):
        # Retained multilingual labels need not expand into six-character ASCII
        # escapes. Historical JSON remains readable with the same AAD/keyring.
        return self.encrypt(record_id, "payload", json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":")))

    def open(self, row):
        return json.loads(self.decrypt(row.id, "payload", row.payload_ciphertext))


def crypto():
    return ResultCrypto(get_settings())


def ready(db):
    try:
        for table in (Conducted.__table__, Revision.__table__, Review.__table__, Report.__table__):
            db.execute(select(*table.c).limit(0))
            # Retention guards are part of the capability, not just the columns.
            for suffix in ("guard", "no_truncate"):
                if not db.scalar(text("SELECT EXISTS(SELECT 1 FROM pg_trigger WHERE "
                        "tgrelid=to_regclass(:t) AND tgname=:n AND tgenabled='O' AND NOT tgisinternal)"),
                        dict(t=table.name, n=f"{table.name}_{suffix}")):
                    raise schedules.SchedulingUnavailable("result_retention_guards")
    except DBAPIError as exc:
        state = getattr(exc.orig, "sqlstate", None)
        if state in {"42P01", "42703", "42883"}:
            raise schedules.SchedulingUnavailable("result_schema_capability") from None
        raise


def authorized(db, actor, appointment_id, *, writing=False, check_results=True):
    current = schedules.authorize(db, actor, mutation=writing)
    query = select(schedules.Appointment).where(
        *schedules.scope(current), schedules.Appointment.id == appointment_id).execution_options(populate_existing=True)
    row = db.scalar(query.with_for_update() if writing else query)
    if not row:
        schedules.fail("Appointment not found.", 404)
    if check_results:
        ready(db)
    return current, row


def require_confirmed(row):
    if row.status == "rejected":
        schedules.fail("This appointment was rejected and cannot record test activity.")
    if row.status != "confirmed":
        schedules.fail("The requested MR must confirm this appointment before recording test activity.")


def ranked(rows, histamine):
    hist = Decimal(histamine["wheal"]) if histamine["wheal"] is not None else None
    offsets = {hist - n for n in (1, 2, 3)} if hist is not None and hist > 0 else None
    values = [dict(r, rule_match=(Decimal(r["wheal"]) in offsets)
                   if offsets is not None and r["wheal"] is not None else None) for r in rows]
    return sorted(values, key=lambda r: (r["wheal"] is None, -Decimal(r["wheal"]) if r["wheal"] is not None else Decimal(0)))


def snapshot(db, row):
    conducted = db.get(Conducted, row.id)
    revisions = list(db.scalars(select(Revision).where(Revision.appointment_id == row.id).order_by(Revision.revision)))
    last = revisions[-1] if revisions else None
    result, review = None, None
    if last:
        saved = crypto().open(last)
        result = dict(histamine=saved["histamine"], saline=saved["saline"], rows=saved["rows"],
                      ranked_rows=ranked(saved["rows"], saved["histamine"]), reviewed_by_role=last.actor_role,
                      recorded_at=last.recorded_at, request_id=last.request_id,
                      provenance=saved["provenance"])
        if saved.get("template_evidence") is not None:
            result["template"] = saved["template_evidence"]
        clinical = db.get(Review, (row.id, last.revision))
        if clinical:
            review = dict(revision=clinical.revision, recorded_at=clinical.recorded_at)
    reports = []
    for report in db.scalars(select(Report).where(Report.appointment_id == row.id).order_by(Report.recorded_at, Report.id)):
        payload = crypto().open(report)
        reports.append(dict(id=report.id, state=report.state, message=payload["message"],
                            extraction=payload.get("extraction"), request_id=report.request_id,
                            recorded_at=report.recorded_at))
    return dict(appointment=schedules.public(row), conducted=dict(actor_role=conducted.actor_role,
        recorded_at=conducted.recorded_at) if conducted else None, revision=last.revision if last else 0,
        results=result, history=[dict(revision=r.revision, actor_role=r.actor_role, recorded_at=r.recorded_at)
                                for r in revisions], doctor_review=review, reports=reports)


def detail(db, actor, appointment_id):
    _, row = authorized(db, actor, appointment_id, check_results=False)
    try:
        # A failed capability probe must not abort the appointment-only read.
        with db.begin_nested():
            ready(db)
    except schedules.SchedulingUnavailable:
        # Only the exact, completely unactivated predecessor gets a disclosed
        # appointment-only view. Partial/broken new schemas remain fail-closed.
        predecessor = db.scalar(text("SELECT to_regclass('alembic_version') IS NOT NULL"))
        revisions = db.scalars(text("SELECT version_num FROM alembic_version")).all() if predecessor else []
        absent = all(not db.scalar(text("SELECT to_regclass(:name) IS NOT NULL"), {"name": table.__tablename__})
                     for table in (Conducted, Revision, Review, Report))
        if revisions != ["0134_spotlight_category_merge"] or not absent:
            raise
        result = dict(appointment=schedules.public(row), results_available=False,
                      conducted=None, revision=0, results=None, history=[], doctor_review=None, reports=[])
    else:
        result = snapshot(db, row)
        result["results_available"] = True
    db.commit()
    return result


def conduct(db, actor, appointment_id, body):
    current, row = authorized(db, actor, appointment_id, writing=True)
    require_confirmed(row)
    if row.version != body.expected_version:
        schedules.fail("Appointment changed. Refresh before marking Conducted.")
    if not db.get(Conducted, row.id):
        db.add(Conducted(appointment_id=row.id, actor_id=current.user.id, actor_role=current.role, recorded_at=utcnow()))
        schedules.audit(db, current, row, "allergy_test_conducted")
        db.flush()
    result = snapshot(db, row)
    db.commit()
    return result


def save(db, actor, appointment_id, body):
    current, row = authorized(db, actor, appointment_id, writing=True)
    require_confirmed(row)
    payload = body.model_dump(mode="json", exclude={"expected_revision", "request_id", "reviewed"})
    # Preserve the pre-template canonical body for already-successful retries.
    if payload["template"] is None:
        del payload["template"]
    elif not payload["template"]["controls"]:
        # Preserve identical successful retries created before control links.
        del payload["template"]["controls"]
    for item in payload["rows"]:
        if item["template_item_id"] is None:
            del item["template_item_id"]
    prior = db.scalar(select(Revision).where(Revision.actor_id == current.user.id, Revision.request_id == body.request_id))
    if prior:
        previous = crypto().open(prior)
        if prior.appointment_id != row.id or any(previous.get(k) != v for k, v in payload.items()):
            schedules.fail("This save reference belongs to different entries. Reconcile the original save first.")
        result = snapshot(db, row)
        db.commit()
        return result
    version = db.scalar(select(Revision.revision).where(Revision.appointment_id == row.id)
                        .order_by(Revision.revision.desc()).limit(1)) or 0
    if body.expected_revision != version:
        schedules.fail("Results changed. Your draft is kept; refresh saved results and compare before saving.")
    if version >= 200:
        schedules.fail("This appointment reached its 200-revision limit. Contact an administrator; existing evidence is retained.")
    from app.services.allergy_templates import evidence
    template_evidence = evidence(db, row, body.template, payload["rows"])
    if template_evidence is not None:
        payload["template_evidence"] = template_evidence
    def provenance_for(item):
        report_id, page, index = (item.get(k) for k in ("source_report_id", "source_page", "source_row"))
        if report_id is None:
            if page is not None or index is not None:
                schedules.fail("A source page/row requires this appointment's report.", 422)
            return dict(kind="manual")
        report = db.get(Report, uuid.UUID(report_id))
        if not report or report.appointment_id != row.id or report.state != "ready":
            schedules.fail("Result source must be a readable report owned by this appointment.", 422)
        extraction = crypto().open(report).get("extraction") or {}
        evidence = next((e for e in extraction.get("evidence", []) if e["page"] == page and e["row"] == index), None)
        if not evidence:
            schedules.fail("Select an actual extracted source page and row, or mark this entry manual.", 422)
        return dict(kind="participant_corrected_extraction", report_id=report_id,
                    page=page, row=index, method=evidence["method"], raw_text=evidence["text"])
    payload["provenance"] = dict(entries=[provenance_for(item) for item in payload["rows"]],
                                 controls={key: provenance_for(payload[key]) for key in ("histamine", "saline")},
                                 review="Participant-reviewed data entry; not Doctor-reviewed clinical interpretation.")
    revision = Revision(id=uuid.uuid4(), appointment_id=row.id, revision=version + 1,
                        actor_id=current.user.id, actor_role=current.role, request_id=body.request_id,
                        recorded_at=utcnow())
    revision.payload_ciphertext = crypto().seal(revision.id, payload)
    db.add(revision)
    schedules.audit(db, current, row, "allergy_results_saved")
    db.flush()
    result = snapshot(db, row)
    db.commit()
    return result


def review(db, actor, appointment_id, body):
    current, row = authorized(db, actor, appointment_id, writing=True)
    if current.role != "doctor":
        schedules.fail("Only the original Doctor can mark a revision clinically reviewed.", 403)
    latest = db.scalar(select(Revision.revision).where(Revision.appointment_id == row.id)
                       .order_by(Revision.revision.desc()).limit(1))
    if latest != body.expected_revision:
        schedules.fail("Results changed. Read the current saved revision before Doctor review.")
    if not db.get(Review, (row.id, latest)):
        db.add(Review(appointment_id=row.id, revision=latest, actor_id=current.user.id, recorded_at=utcnow()))
        schedules.audit(db, current, row, "allergy_results_doctor_reviewed")
        db.flush()
    result = snapshot(db, row)
    db.commit()
    return result


def report_key(appointment_id, report_id):
    return f"allergy/{uuid.UUID(str(appointment_id))}/reports/{uuid.UUID(str(report_id))}.pdf"


def upload(db, actor, appointment_id, request_id, data, settings):
    current, row = authorized(db, actor, appointment_id, writing=True)
    require_confirmed(row)
    if not data or len(data) > LIMIT:
        schedules.fail("Choose a nonempty PDF up to 10 MiB.", 413)
    digest = hashlib.sha256(data).hexdigest()
    previous = db.scalar(select(Report).where(Report.actor_id == current.user.id, Report.request_id == request_id))
    if previous:
        if previous.appointment_id != row.id or previous.checksum != digest:
            schedules.fail("This upload reference belongs to another report. Keep the original file and reconcile.")
        if previous.state == "processing" and previous.recorded_at < utcnow() - timedelta(seconds=180):
            previous.state = "failed"
            previous.payload_ciphertext = crypto().seal(previous.id, dict(
                message="The earlier processing attempt did not finish. It has been closed without publishing results; select the PDF again explicitly or use manual entry."))
            db.flush()
        result = snapshot(db, row)
        db.commit()
        return result
    count = len(list(db.scalars(select(Report.id).where(Report.appointment_id == row.id))))
    if count >= 20:
        schedules.fail("This appointment reached its 20-report limit; use manual entry with the retained source reports.")
    report = Report(id=uuid.uuid4(), appointment_id=row.id, actor_id=current.user.id, request_id=request_id,
                    recorded_at=utcnow(), state="processing", checksum=digest, size=len(data))
    report.payload_ciphertext = crypto().seal(report.id, dict(message="PDF processing. Refresh to check the saved outcome."))
    db.add(report)
    schedules.audit(db, current, row, "allergy_report_reserved")
    report_id, appointment = report.id, row.id
    db.commit()  # Retain the digest-bound reservation before any object I/O.
    payload, state = {}, "failed"
    lease = operation(db, settings, report_id)
    acquired = False
    try:
        lease.__enter__()
        acquired = True
        inspect_pdf(data, validate=True)
        verified = verify(BytesIO(data), "report.pdf", "application/pdf",
                          settings.model_copy(update={"max_upload_bytes": min(settings.max_upload_bytes, LIMIT)}))
        if verified.scanner_status != "clean":
            payload["message"] = ("The PDF was rejected by malware scanning. Choose a safe report or use manual entry."
                if verified.scanner_status == "infected" else
                "A clean malware scan is required. Scanning is unavailable or failed; no report was attached. Use manual entry or ask an administrator to restore scanning.")
        else:
            if settings.storage_backend != "local":
                raise ValueError("Appointment reports require configured private project-local storage; no external storage was used.")
            storage = get_storage(settings)
            meta = storage.put(report_key(appointment, report_id), BytesIO(data), "application/pdf")
            if meta.checksum != digest or meta.size != len(data) or meta.content_type != "application/pdf":
                raise ValueError("Private report integrity could not be verified. Use manual entry and ask an administrator to review storage.")
            state = "ready"
            payload["message"] = "Original PDF saved privately. Extracted entries require explicit participant review."
            try:
                payload["extraction"] = inspect_pdf(data)
            except ValueError as error:
                payload["extraction"] = dict(state="manual_required", message=str(error), pages=0, proposals=[], evidence=[])
    except ValueError as error:
        payload["message"] = str(error) if "PDF" in str(error) or "storage" in str(error) else "PDF validation failed. Upload a plain unencrypted PDF or use manual entry."
    except FileError:
        payload["message"] = "Private file-processing capacity is busy. No result entries were changed. Retry later with an explicitly selected report or use manual entry."
    except Exception:
        payload["message"] = "Private report processing or storage failed. Your manual draft is unchanged. Refresh the outcome before selecting a new upload."
    finally:
        if acquired:
            lease.__exit__(None, None, None)
    # Revalidate the same original authenticated actor before publishing. A
    # revoked session cannot finish a delayed upload under a replacement actor.
    current, row = authorized(db, actor, appointment, writing=True)
    report = db.get(Report, report_id, populate_existing=True)
    if report.state != "processing":
        result = snapshot(db, row)
        db.commit()
        return result
    report.state = state
    report.payload_ciphertext = crypto().seal(report.id, payload)
    schedules.audit(db, current, row, "allergy_report_processed")
    db.flush()
    result = snapshot(db, row)
    db.commit()
    return result


def source(db, actor, appointment_id, report_id, settings):
    current, row = authorized(db, actor, appointment_id)
    report = db.get(Report, report_id)
    if not report or report.appointment_id != row.id or report.state != "ready":
        schedules.fail("Report not found or not safely readable.", 404)
    digest, size = report.checksum, report.size
    if settings.storage_backend != "local":
        schedules.fail("Private project-local report storage is unavailable.", 503)
    with operation(db, settings, report_id):
        with get_storage(settings).get(report_key(row.id, report.id)) as stream:
            data = stream.read(LIMIT + 1)
    if len(data) != size or len(data) > LIMIT or hashlib.sha256(data).hexdigest() != digest:
        schedules.fail("Report integrity could not be verified. Ask an administrator to review storage.", 503)
    # Do not create generic FileRecords or download grants for appointment PDFs.
    schedules.audit(db, current, row, "allergy_report_read")
    db.commit()
    return data


def reconcile_report(db, actor, appointment_id, report_id):
    current, row = authorized(db, actor, appointment_id, writing=True)
    report = db.get(Report, report_id)
    if not report or report.appointment_id != row.id:
        schedules.fail("Report not found.", 404)
    if report.state == "processing" and report.recorded_at < utcnow() - timedelta(seconds=180):
        report.state = "failed"
        report.payload_ciphertext = crypto().seal(report.id, dict(message=
            "The unfinished processing attempt was closed. It cannot publish later. Select the report again explicitly, or continue with manual entry."))
        schedules.audit(db, current, row, "allergy_report_reconciled")
        db.flush()
    result = snapshot(db, row)
    db.commit()
    return result
