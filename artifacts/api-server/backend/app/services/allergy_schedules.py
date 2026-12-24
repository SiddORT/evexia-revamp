"""Actor-derived schedules, immutable evidence and explicit idempotent mutations."""
import json
import logging
import uuid
from datetime import datetime
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError
from fastapi import HTTPException
from app.core.config import get_settings
from app.core.security import utcnow
from app.db.allergy_schedule_models import AllergyAppointment as Appointment, AllergyAppointmentEvent as Event
from app.db.doctor_models import DoctorDirectory
from app.db.mr_models import MRDirectory
from app.db.patient_models import PatientDirectory
from app.db.models import MRProfile, User, Patient, AuditEvent
from app.services import directory_runtime as encrypted, mrs, notification_events
from app.services.auth import revalidate_identity
from app.services.allergy_schedule_contract import AppointmentCrypto, IST


logger = logging.getLogger(__name__)


class SchedulingUnavailable(Exception):
    """Fixed public message; reason is an internal, source-owned category only."""
    message = ("Allergy Test scheduling is unavailable. Required service capabilities "
               "need administrator review. Retry after the service is restored; "
               "no calendar or booking eligibility has been verified.")

    def __init__(self, reason):
        self.reason = reason
        super().__init__(self.message)


def fail(message, status=409):
    raise HTTPException(status, message)


def ready(db):
    try:
        _ready(db)
    except DBAPIError as exc:
        # Only recognized capability/availability faults become retryable 503s.
        # Never stringify DB exceptions: they may include SQL and bound values.
        state = getattr(exc.orig, "sqlstate", None)
        if state in {"42P01", "42703", "42883"}:
            raise SchedulingUnavailable("schema_capability") from None
        if state in {"55P03", "57014", "53300", "57P01", "57P02", "57P03"} or (
                isinstance(state, str) and len(state) == 5 and state.startswith("08")):
            raise SchedulingUnavailable("database_availability") from None
        logger.error(json.dumps({"event": "scheduling_readiness_unexpected",
                                 "request_id": db.info.get("request_id"),
                                 "failure_kind": "database"}))
        raise


def _ready(db):
    # Capability probe only: never apply this staged schema or accept arbitrary heads.
    db.execute(text("SELECT id,request_id,doctor_id,patient_id,mr_id,doctor_user_id,mr_user_id,"
                    "scheduled_at,status,version,created_by,created_at,confirmed_by,confirmed_at,"
                    "rejected_by,rejected_at,payload_ciphertext FROM allergy_appointments LIMIT 0"))
    db.execute(text("SELECT id,appointment_id,event,actor_id,recorded_at,attempt_id "
                    "FROM allergy_appointment_events LIMIT 0"))
    for table, name, function, kind in (
            ("allergy_appointments", "allergy_appointment_guard", "guard_allergy_appointment", 27),
            ("allergy_appointments", "allergy_appointment_no_truncate", "inventory_immutable", 34),
            ("allergy_appointment_events", "allergy_event_guard", "inventory_immutable", 27),
            ("allergy_appointment_events", "allergy_event_no_truncate", "inventory_immutable", 34)):
        if not db.scalar(text("SELECT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid "
                              "WHERE t.tgrelid=to_regclass(:t) AND t.tgname=:n AND t.tgenabled='O' "
                              "AND t.tgtype=:kind AND p.proname=:function AND NOT t.tgisinternal)"),
                         dict(t=table, n=name, kind=kind, function=function)):
            raise SchedulingUnavailable("retention_guards")
    if not db.scalar(text("SELECT EXISTS(SELECT 1 FROM pg_constraint "
                          "WHERE conrelid='email_attempts'::regclass AND conname='ck_email_attempt_purpose' "
                          "AND pg_get_constraintdef(oid) LIKE '%allergy_schedule%')")):
        raise SchedulingUnavailable("email_purpose")
    # Both required event assignments must be present, but administrator edits
    # and versions are not reset or treated as migration seed corruption here.
    from app.db.email_template_models import EmailTemplate
    from app.services.allergy_schedule_contract import EVENTS
    for event, (template_id, _, _) in EVENTS.items():
        if not db.scalar(select(EmailTemplate.id).where(
                EmailTemplate.id == uuid.UUID(template_id), EmailTemplate.event_key == event)):
            raise SchedulingUnavailable("email_assignments")


def authorize(db, actor, *, mutation=False):
    from app.services.zone_policy import lock_policy
    db.execute(text("SET LOCAL lock_timeout='5s'"))
    db.execute(text("SET LOCAL statement_timeout='10s'"))
    lock_policy(db)
    if mutation:
        mrs.graph_lock(db)
    current = revalidate_identity(db, actor, lock=mutation)
    if current.role not in ("doctor", "mr"):
        fail("Doctor or MR access required.", 403)
    encrypted.ready(db)
    ready(db)
    return current


def scope(actor):
    if actor.role == "doctor":
        return (Appointment.doctor_id == actor.doctor.id, Appointment.doctor_user_id == actor.user.id)
    return (Appointment.mr_id == actor.mr.id, Appointment.mr_user_id == actor.user.id)


def public(row):
    payload = AppointmentCrypto(get_settings()).open(row)
    return dict(id=row.id, patient_name=payload["patient_name"], doctor_name=payload["doctor_name"],
                mr_name=payload["mr_name"], venue=payload["venue"], scheduled_at=row.scheduled_at.astimezone(IST),
                status=row.status, version=row.version)


def venue(doctor):
    # Only authoritative saved directory fields; no postal lookup or invented defaults.
    return ", ".join(str(getattr(doctor, field, "") or "").strip() for field in
                     ("addressLine1", "addressLine2", "landmark", "city", "state", "pincode", "country")
                     if str(getattr(doctor, field, "") or "").strip()) if doctor.addressLine1.strip() else ""


def linked_mr(db, doctor):
    row = db.get(MRDirectory, doctor.mrId, populate_existing=True)
    profile = db.get(MRProfile, doctor.mrId, populate_existing=True)
    user = db.get(User, profile.user_id, populate_existing=True) if profile else None
    if (not row or row.deleted_at or row.status != "active" or not profile or not profile.is_active
            or not user or not user.is_active or user.system_role != "mr"):
        return None, None
    return row, user


def options(db, actor, limit, offset):
    current = authorize(db, actor)
    if current.role != "doctor":
        fail("Doctor booking access required.", 403)
    doctor = current.doctor
    clauses = (PatientDirectory.doctorId == doctor.id, PatientDirectory.deleted_at.is_(None),
               PatientDirectory.status == "active", Patient.is_active.is_(True))
    rows = list(db.scalars(select(PatientDirectory).join(Patient, Patient.id == PatientDirectory.id).where(*clauses).order_by(
        PatientDirectory.id).limit(limit).offset(offset)))
    total = db.scalar(select(func.count()).select_from(PatientDirectory).join(
        Patient, Patient.id == PatientDirectory.id).where(*clauses))
    mr, _ = linked_mr(db, doctor)
    address = venue(doctor)
    guidance = []
    if not total:
        guidance.append("No eligible assigned Patient. Add an active Patient in Patient Master or ask an administrator to review assignments.")
    if not mr:
        guidance.append("Your linked MR is unavailable. Ask an administrator to review your saved MR association and account eligibility.")
    if not address:
        guidance.append("No saved Doctor address. Ask an administrator to save your venue in Doctor Master.")
    result = dict(patients=[dict(id=p.id, name=p.name, code=p.code) for p in rows],
                  total=total, limit=limit, offset=offset,
                  mr=dict(id=mr.id, name=mr.name) if mr else None, venue=address, guidance=guidance)
    db.commit()
    return result


def listing(db, actor, month, limit, offset):
    current = authorize(db, actor)
    year, number = map(int, month.split("-"))
    start = datetime(year, number, 1, tzinfo=IST)
    end = datetime(year + (number == 12), 1 if number == 12 else number + 1, 1, tzinfo=IST)
    clauses = (*scope(current), Appointment.scheduled_at >= start, Appointment.scheduled_at < end)
    # Count and page share a single statement snapshot, including an empty page.
    matched = select(Appointment.id).where(*clauses).cte("matched")
    count = select(func.count()).select_from(matched).scalar_subquery()
    page = select(Appointment).join(matched, matched.c.id == Appointment.id).order_by(
        Appointment.scheduled_at, Appointment.id).limit(limit).offset(offset).subquery()
    from sqlalchemy.orm import aliased
    alias = aliased(Appointment, page)
    rows = db.execute(select(count, alias).select_from(select(count.label("n")).subquery())
                      .outerjoin(alias, text("true"))).all()
    result = dict(items=[public(row) for _, row in rows if row is not None],
                  total=rows[0][0], limit=limit, offset=offset)
    db.commit()
    return result


def request_lock(db, actor_id, key):
    # Serializes initial insert AND absent reconciliation with a delayed save.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
               dict(key=f"allergy-request:{actor_id}:{key}"))


def reconcile(db, actor, request_id):
    current = authorize(db, actor)
    if current.role != "doctor":
        fail("Doctor booking access required.", 403)
    request_lock(db, current.user.id, request_id)
    row = db.scalar(select(Appointment).where(*scope(current), Appointment.request_id == request_id))
    result = dict(state="committed" if row else "absent", appointment=public(row) if row else None)
    # 'absent' is an observation, never permission to replace the request key.
    db.commit()
    return result


def audit(db, actor, row, action):
    db.add(AuditEvent(actor_id=actor.user.id, session_id=actor.session_id,
                      action=action, resource_type="allergy_appointment", resource_id=row.id,
                      outcome="success", request_id=db.info.get("request_id")))


def create(db, actor, body):
    current = authorize(db, actor, mutation=True)
    if current.role != "doctor":
        fail("Doctor booking access required.", 403)
    request_lock(db, current.user.id, body.request_id)
    prior = db.scalar(select(Appointment).where(Appointment.created_by == current.user.id,
                                                Appointment.request_id == body.request_id))
    if prior:
        payload = AppointmentCrypto(get_settings()).open(prior)
        if (prior.patient_id != body.patient_id or prior.mr_id != body.mr_id
                or prior.scheduled_at != body.scheduled_at or payload["request_doctor"] != str(current.doctor.id)):
            fail("This save reference belongs to a different booking. Keep the original request.")
        result = public(prior)
        db.commit()
        return result, None
    doctor = db.get(DoctorDirectory, current.doctor.id, populate_existing=True, with_for_update=True)
    mr, user = linked_mr(db, doctor)
    if not mr or mr.id != body.mr_id:
        fail("Your linked eligible MR changed. Refresh booking options.")
    # Shared graph lock excludes directory/mapping writers; row locks retain
    # eligibility through commit, including account-only disable operations.
    user = db.get(User, user.id, populate_existing=True, with_for_update=True)
    profile = db.get(MRProfile, mr.id, populate_existing=True, with_for_update=True)
    mr = db.get(MRDirectory, mr.id, populate_existing=True, with_for_update=True)
    if not user.is_active or user.system_role != "mr" or not profile.is_active or mr.deleted_at or mr.status != "active":
        fail("Your linked MR is no longer eligible.")
    owner = db.get(Patient, body.patient_id, populate_existing=True, with_for_update=True)
    patient = db.get(PatientDirectory, body.patient_id, populate_existing=True, with_for_update=True)
    if (not patient or patient.deleted_at or patient.status != "active" or patient.doctorId != doctor.id
            or not owner or not owner.is_active):
        fail("Select an active Patient currently assigned to you.")
    address = venue(doctor)
    if not address:
        fail("Ask an administrator to save your Doctor address before scheduling.")
    if body.scheduled_at <= utcnow():
        fail("Choose a future date and time in IST.", 422)
    row = Appointment(id=uuid.uuid4(), request_id=body.request_id, doctor_id=doctor.id,
                      patient_id=patient.id, mr_id=mr.id, doctor_user_id=current.user.id,
                      mr_user_id=user.id, scheduled_at=body.scheduled_at, status="pending", version=1,
                      created_by=current.user.id, created_at=utcnow())
    payload = dict(patient_name=patient.name, doctor_name=doctor.name, mr_name=mr.name, venue=address,
                   doctor_email=current.user.email or "", mr_email=user.email or "",
                   request_doctor=str(doctor.id))
    row.payload_ciphertext = AppointmentCrypto(get_settings()).seal(row.id, payload)
    db.add(row)
    db.flush()
    from app.services.allergy_schedule_mail import intent
    event_id = intent(db, current, row, payload, "allergy_test_scheduled")
    audit(db, current, row, "allergy_test_scheduled")
    notification_events.appointment(db, row, "allergy_test_scheduled")
    result = public(row)
    db.commit()
    return result, event_id


def confirm(db, actor, appointment_id, body):
    current = authorize(db, actor, mutation=True)
    if current.role != "mr":
        fail("Only the requested MR can confirm.", 403)
    row = db.scalar(select(Appointment).where(*scope(current), Appointment.id == appointment_id)
                    .with_for_update().execution_options(populate_existing=True))
    if not row:
        fail("Appointment not found.", 404)
    if row.status == "confirmed":
        result = public(row)
        db.commit()
        return result, None
    if row.status == "rejected":
        fail("This appointment was rejected and cannot be confirmed.")
    if row.version != body.expected_version:
        fail("Appointment changed. Refresh before confirming.")
    if row.scheduled_at <= utcnow():
        fail("This appointment time has passed, so it can no longer be confirmed.")
    row.status, row.version = "confirmed", 2
    row.confirmed_by, row.confirmed_at = current.user.id, utcnow()
    from app.services.allergy_schedule_mail import intent
    payload = AppointmentCrypto(get_settings()).open(row)
    event_id = intent(db, current, row, payload, "allergy_test_confirmed")
    audit(db, current, row, "allergy_test_confirmed")
    notification_events.appointment(db, row, "allergy_test_confirmed")
    result = public(row)
    db.commit()
    return result, event_id


def reject(db, actor, appointment_id, body):
    current = authorize(db, actor, mutation=True)
    if current.role != "mr":
        fail("Only the requested MR can reject.", 403)
    row = db.scalar(select(Appointment).where(*scope(current), Appointment.id == appointment_id)
                    .with_for_update().execution_options(populate_existing=True))
    if not row:
        fail("Appointment not found.", 404)
    if row.status == "rejected":
        result = public(row)
        db.commit()
        return result
    if row.status == "confirmed":
        fail("This appointment is already confirmed and cannot be rejected.")
    if row.version != body.expected_version:
        fail("Appointment changed. Refresh before rejecting.")
    row.status, row.version = "rejected", 2
    row.rejected_by, row.rejected_at = current.user.id, utcnow()
    audit(db, current, row, "allergy_test_rejected")
    notification_events.appointment(db, row, "allergy_test_rejected")
    result = public(row)
    db.commit()
    return result
