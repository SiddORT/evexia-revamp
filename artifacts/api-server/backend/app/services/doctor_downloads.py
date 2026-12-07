"""Narrow record-authorized evidence. Doctor self-history never joins identities."""
import uuid
from datetime import timedelta
from sqlalchemy import select, func, text
from app.core.security import utcnow
from app.db.download_models import DownloadLog as Log
from app.db.spotlight_revision_models import DoctorDownloadBinding as Binding, DoctorDownloadHistoryEpoch
from app.services import spotlight as service, spotlight_revisions as revisions
from app.services import spotlight_presentations as designs, directory_runtime as encrypted
from app.db.spotlight_consent_models import Presentation, Disclosure

LABELS = {"doctor_testimonial": ("Testimonial PDF", "Customer Spotlight"),
          "doctor_allergy_report": ("Private allergy report", "Allergy Test Scheduling")}


def counts(db, ids):
    if not ids:
        return {}
    return dict(db.execute(select(Binding.testimonial_id, func.count()).where(
        Binding.testimonial_id.in_(ids)).group_by(Binding.testimonial_id)).all())


def accept(db, current, operation, source, signature, *, testimonial=None, revision=None, disclosure=None, report=None):
    # Actor, not bearer/session, scopes reconciliation across session renewal.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key,0))"),
               dict(key=f"doctor-download:{current.user.id}:{operation}"))
    existing = db.scalar(select(Binding).where(Binding.actor_id == current.user.id, Binding.operation_id == operation))
    if existing:
        if (existing.testimonial_id, existing.revision_id, existing.disclosure_id, existing.report_id,
            existing.authorization_digest) != (testimonial, revision, disclosure, report, signature):
            service.fail("Download retry belongs to different saved content. Refresh before a new download.",
                         409, "spotlight_stale")
        log = db.get(Log, existing.download_id)
        db.commit()
        return dict(id=log.id, provenance=log.provenance)
    recent = db.scalar(select(func.count()).select_from(Log).where(
        Log.actor_id == current.user.id, Log.created_at >= utcnow() - timedelta(minutes=1)))
    if recent >= 120:
        service.fail("Download initiation limit reached. Retry later.", 429, "spotlight_rate")
    log = Log(id=uuid.uuid4(), actor_id=current.user.id, session_id=current.session_id,
              initiation_id=operation, source=source, kind="document", format="PDF",
              provenance="browser_reported")
    db.add(log)
    db.flush()
    db.add(Binding(download_id=log.id, actor_id=current.user.id, operation_id=operation,
                   testimonial_id=testimonial, revision_id=revision, disclosure_id=disclosure,
                   report_id=report, authorization_digest=signature))
    db.commit()
    return dict(id=log.id, provenance=log.provenance)


def testimonial(db, actor, identity, body):
    current = service.actor_scope(db, actor)
    from app.services.spotlight_capability import require_revisions
    require_revisions(db)
    found = service.scoped_row(db, current, record_id=identity)
    if not found:
        service.fail()
    row = revisions.current(db, found[0])
    revisions.stale(db, row, body.expectedVersion, body.disclosureHash)
    pointer = db.get(Presentation, identity)
    if not pointer:
        service.fail("Save a presentation before downloading.", 409, "spotlight_template")
    with encrypted.crypto_scope(db) as keys:
        designs.view(db, db.get(Disclosure, pointer.disclosure_id), keys)
    if (pointer.status == "Approved") != body.approved:
        service.fail("Consent changed while preparing the PDF. Prepare it again.", 409, "spotlight_stale")
    return accept(db, current, body.operationId, "doctor_testimonial",
                  designs.digest([body.disclosureHash, body.approved, row.version]),
                  testimonial=identity, revision=row.revision_id, disclosure=pointer.disclosure_id)


def allergy(db, actor, body, settings):
    from app.services import allergy_results as results
    from app.db.allergy_result_models import AllergyReport
    # Verify safe source bytes before durable evidence. No bytes enter the log.
    results.source(db, actor, body.appointmentId, body.reportId, settings)
    current, appointment = results.authorized(db, actor, body.appointmentId, writing=True)
    if current.role != "doctor":
        service.fail(status=403)
    report = db.get(AllergyReport, body.reportId)
    if not report or report.appointment_id != appointment.id or report.state != "ready":
        service.fail()
    return accept(db, current, body.operationId, "doctor_allergy_report", report.checksum, report=report.id)


def history(db, actor, limit, offset, start=None, end=None, format=None):
    current = service.actor_scope(db, actor)
    if start and end and start >= end:
        service.fail("Start must precede end.", 422, "spotlight_date")
    # No selectable actor, session, internal object references or filenames.
    clauses = [Log.actor_id == current.user.id, Log.source.in_(tuple(LABELS))]
    if start:
        clauses.append(Log.created_at >= start)
    if end:
        clauses.append(Log.created_at < end)
    if format:
        clauses.append(Log.format == format)
    filtered = select(Log).where(*clauses).cte()
    total = select(func.count()).select_from(filtered).scalar_subquery()
    page = select(filtered).order_by(filtered.c.created_at.desc(), filtered.c.id.desc()).limit(limit).offset(offset).subquery()
    rows = db.execute(select(total.label("total"), page).select_from(select(func.now()).subquery())
        .outerjoin(page, text("true")).order_by(page.c.created_at.desc(), page.c.id.desc())).mappings().all()
    result = dict(items=[dict(id=r["id"], created_at=r["created_at"], format=r["format"],
        label=LABELS.get(r["source"], ("Recorded document", ""))[0],
        module=LABELS.get(r["source"], ("", "Doctor workspace"))[1], provenance=r["provenance"])
        for r in rows if r["id"] is not None], total=rows[0]["total"], limit=limit, offset=offset)
    result["has_more"] = offset + len(result["items"]) < result["total"]
    epoch = db.get(DoctorDownloadHistoryEpoch, True)
    if not epoch:
        service.fail("Doctor download recording has not been initialized.", 503, "spotlight_storage")
    result["historyStartedAt"] = epoch.started_at
    db.commit()
    return result
