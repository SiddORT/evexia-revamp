"""Doctor-only My Day reads and explicit patient engagement updates.

Every query joins the Patient directory on the signed-in Doctor's current
assignment and excludes deleted Patients. Nothing is inferred from activity.
"""
from datetime import datetime, time, timedelta

from sqlalchemy import func, or_, select, text
from sqlalchemy.exc import SQLAlchemyError

from app.core.security import utcnow
from app.db.allergy_schedule_models import AllergyAppointment as Appointment
from app.db.followup_models import DoctorFollowUp as FollowUp, DoctorPatientEngagement as Engagement
from app.db.models import AuditEvent
from app.db.patient_models import PatientDirectory as Patient
from app.services import allergy_schedules, doctor_patients, follow_ups
from app.services import directory_runtime as encrypted
from app.services.allergy_schedule_contract import IST
from app.services.file_policy import FileError

PAGE = 25
RISK_DAYS = 28
NOT_RESPONDING_DAYS = 42
FOLLOWUP_SECTIONS = ("visits", "upcoming", "missed", "overdue")
PATIENT_SECTIONS = ("doseDue", "doseUpcoming", "dropOff", "unrecorded")


def fail(message, status=409, code="my_day_conflict"):
    raise FileError(status, code, message)


def transaction(db, work):
    try:
        db.execute(text("SET LOCAL lock_timeout='5s'"))
        db.execute(text("SET LOCAL statement_timeout='10s'"))
        return work()
    except SQLAlchemyError:
        db.rollback()
        fail("My Day is unavailable. Retry explicitly.", 503, "my_day_storage")
    except Exception:
        db.rollback()
        raise


def ready(db):
    if not db.scalar(text("SELECT to_regclass('doctor_patient_engagement')")):
        fail("My Day persistence is pending migration.", 503, "my_day_activation_pending")


def actor_scope(db, actor):
    current = follow_ups.actor_scope(db, actor)
    ready(db)
    return current


def today_ist():
    return utcnow().astimezone(IST).date()


def assigned(current):
    return (Patient.doctorId == current.doctor.id, Patient.deleted_at.is_(None))


def page_of(db, source, order, offset):
    total = db.scalar(select(func.count()).select_from(source.subquery()))
    return db.execute(source.order_by(*order).limit(PAGE).offset(offset)).all(), total


def followup_section(db, current, keys, name, today, offset):
    visit_today = (FollowUp.followup_date == today) & (FollowUp.mode == "Physical Checkup")
    ascending = (FollowUp.followup_date, FollowUp.followup_time, FollowUp.id)
    where, order = {
        "visits": ((visit_today,), ascending),
        # Includes today's scheduled calls; today's visits have their own section.
        "upcoming": ((FollowUp.status == "Scheduled", FollowUp.followup_date >= today, ~visit_today), ascending),
        "missed": ((FollowUp.status == "Missed",),
                   (FollowUp.followup_date.desc(), FollowUp.followup_time.desc(), FollowUp.id)),
        "overdue": ((FollowUp.status == "Scheduled", FollowUp.followup_date < today), ascending),
    }[name]
    source = select(FollowUp, Patient.code, Patient.name_ciphertext).join(
        Patient, Patient.id == FollowUp.patient_id,
    ).where(
        FollowUp.creator_id == current.user.id,
        FollowUp.doctor_id == current.doctor.id,
        *assigned(current), *where,
    )
    rows, total = page_of(db, source, order, offset)
    it_ids = doctor_patients.it_patient_ids(db, [row[0].patient_id for row in rows])
    items = [follow_ups._to_record(
        row, keys.decrypt("patient_directory", row.patient_id, "name", name_ct),
        code, row.patient_id in it_ids, keys,
    ) for row, code, name_ct in rows]
    return dict(items=items, total=total)


def allergy_section(db, current, keys, today, offset):
    start = datetime.combine(today, time.min, tzinfo=IST)
    source = select(Appointment, Patient.code, Patient.name_ciphertext).join(
        Patient, Patient.id == Appointment.patient_id,
    ).where(
        *allergy_schedules.scope(current), *assigned(current),
        Appointment.scheduled_at >= start,
        Appointment.scheduled_at < start + timedelta(days=1),
    )
    try:
        # A savepoint keeps the other sections readable if scheduling is down.
        with db.begin_nested():
            allergy_schedules.ready(db)
            rows, total = page_of(db, source, (Appointment.scheduled_at, Appointment.id), offset)
    except allergy_schedules.SchedulingUnavailable:
        return dict(items=[], total=0, available=False)
    items = [dict(
        id=row.id, patientId=row.patient_id, patientCode=code,
        patientName=keys.decrypt("patient_directory", row.patient_id, "name", name_ct),
        scheduledAt=row.scheduled_at.astimezone(IST), status=row.status,
    ) for row, code, name_ct in rows]
    return dict(items=items, total=total, available=True)


def engagement_record(keys, patient_id, code, name_ct, row, today):
    response = row.last_response_date if row else None
    marked = bool(row and row.not_responding_at)
    return dict(
        patientId=patient_id, patientCode=code,
        patientName=keys.decrypt("patient_directory", patient_id, "name", name_ct),
        lastResponseDate=response,
        nextDoseDate=row.next_dose_date if row else None,
        notResponding=marked,
        canMarkNotResponding=bool(
            not marked and response and (today - response).days > NOT_RESPONDING_DAYS),
        version=row.version if row else 0,
    )


def patient_source(current):
    return select(Patient.id, Patient.code, Patient.name_ciphertext, Engagement).outerjoin(
        Engagement,
        (Engagement.patient_id == Patient.id) & (Engagement.doctor_id == current.doctor.id),
    ).where(*assigned(current))


def patient_section(db, current, keys, name, today, offset):
    where, order = {
        "doseDue": (Engagement.next_dose_date <= today, (Engagement.next_dose_date, Patient.code)),
        "doseUpcoming": (Engagement.next_dose_date > today, (Engagement.next_dose_date, Patient.code)),
        "dropOff": (Engagement.last_response_date < today - timedelta(days=RISK_DAYS),
                    (Engagement.last_response_date, Patient.code)),
        "unrecorded": (or_(Engagement.patient_id.is_(None), Engagement.last_response_date.is_(None)),
                       (Patient.code, Patient.id)),
    }[name]
    rows, total = page_of(db, patient_source(current).where(where), order, offset)
    return dict(items=[engagement_record(keys, *row, today) for row in rows], total=total)


def dashboard(db, actor, *, section=None, offset=0):
    current = actor_scope(db, actor)
    today = today_ist()
    names = (section,) if section else (*FOLLOWUP_SECTIONS, "allergy", *PATIENT_SECTIONS)
    start = offset if section else 0
    sections = {}
    with encrypted.crypto_scope(db) as keys:
        for name in names:
            if name == "allergy":
                sections[name] = allergy_section(db, current, keys, today, start)
            elif name in FOLLOWUP_SECTIONS:
                sections[name] = followup_section(db, current, keys, name, today, start)
            else:
                sections[name] = patient_section(db, current, keys, name, today, start)
    db.commit()
    return dict(today=today, sections=sections)


def patient_row(db, current, patient_id):
    row = db.execute(patient_source(current).where(Patient.id == patient_id)).one_or_none()
    if row is None:
        fail("Patient is unavailable for your current assignment.", 404, "my_day_patient_unavailable")
    return row


def engagement(db, actor, patient_id):
    current = actor_scope(db, actor)
    row = patient_row(db, current, patient_id)
    with encrypted.crypto_scope(db) as keys:
        result = engagement_record(keys, *row, today_ist())
    db.commit()
    return result


def locked_engagement(db, actor, patient_id, expected_version):
    current = actor_scope(db, actor)
    # The Patient row lock serializes first inserts and blocks reassignment.
    follow_ups.patient_scope(db, current, patient_id)
    row = db.get(Engagement, (current.doctor.id, patient_id), populate_existing=True, with_for_update=True)
    if (row.version if row else 0) != expected_version:
        fail("These dates changed since you opened them. Reload and review before saving.",
             409, "my_day_stale")
    return current, row


def save(db, current, patient_id, action, now):
    db.add(AuditEvent(
        actor_id=current.user.id, session_id=current.session_id, action=action,
        resource_type="doctor_patient_engagement", resource_id=patient_id,
        outcome="success", request_id=db.info.get("request_id"), created_at=now,
    ))
    db.flush()
    row = patient_row(db, current, patient_id)
    with encrypted.crypto_scope(db) as keys:
        result = engagement_record(keys, *row, today_ist())
    db.commit()
    return result


def update_engagement(db, actor, patient_id, body):
    current, row = locked_engagement(db, actor, patient_id, body.expectedVersion)
    if body.lastResponseDate and body.lastResponseDate > today_ist():
        fail("The last response date cannot be in the future.", 422, "my_day_response_date")
    now = utcnow()
    if row is None:
        row = Engagement(doctor_id=current.doctor.id, patient_id=patient_id, version=1,
                         created_at=now)
        db.add(row)
    else:
        row.version += 1
    # The mark belongs to the response date it was made against.
    if row.last_response_date != body.lastResponseDate:
        row.not_responding_at = None
    row.last_response_date = body.lastResponseDate
    row.next_dose_date = body.nextDoseDate
    row.updated_by, row.updated_at = current.user.id, now
    return save(db, current, patient_id, "doctor_patient_engagement_update", now)


def mark_not_responding(db, actor, patient_id, body):
    current, row = locked_engagement(db, actor, patient_id, body.expectedVersion)
    response = row.last_response_date
    if not response or (today_ist() - response).days <= NOT_RESPONDING_DAYS:
        fail("Not responding can be marked only more than 42 days after the recorded response date.",
             422, "my_day_not_responding_early")
    now = utcnow()
    row.not_responding_at = now
    row.version += 1
    row.updated_by, row.updated_at = current.user.id, now
    return save(db, current, patient_id, "doctor_patient_not_responding", now)
