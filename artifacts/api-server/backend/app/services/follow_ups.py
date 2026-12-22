"""Doctor-only patient follow-ups scoped to currently assigned non-deleted patients."""
import uuid
from zoneinfo import ZoneInfo
from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError
from app.core.security import utcnow
from app.db.followup_models import DoctorFollowUp
from app.db.models import AuditEvent
from app.db.patient_models import PatientDirectory as Patient
from app.schemas.follow_ups import FollowUpPatient, FollowUpRecord
from app.services import directory_runtime as encrypted, doctor_patients, mrs
from app.services.file_policy import FileError
from app.services.followup_crypto import seal, unseal


def fail(message="This follow-up record is unavailable.", status=404, code="followup_unavailable"):
    raise FileError(status, code, message)


def transaction(db, work):
    try:
        db.execute(text("SET LOCAL lock_timeout='5s'"))
        db.execute(text("SET LOCAL statement_timeout='10s'"))
        return work()
    except SQLAlchemyError:
        db.rollback()
        fail("Follow-ups are unavailable. Retry explicitly.", 503, "followup_storage")
    except Exception:
        db.rollback()
        raise


def ready(db):
    if not db.scalar(text("SELECT to_regclass('doctor_follow_ups')")):
        fail("Follow-ups persistence is pending migration.", 503, "followup_activation_pending")


def actor_scope(db, actor):
    current = doctor_patients.authorize(db, actor, lock=True)
    mrs.graph_lock(db)
    ready(db)
    return current


def patient_scope(db, current, patient_id):
    row = db.scalar(select(Patient).where(
        Patient.id == patient_id,
        Patient.doctorId == current.doctor.id,
        Patient.deleted_at.is_(None),
    ).with_for_update().execution_options(populate_existing=True))
    if row is None:
        fail("Patient is unavailable for your current assignment.", 404, "followup_patient_unavailable")
    return row


def request_lock(db, current, request_id):
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:scope,0))"),
        dict(scope=f"doctor-followup:{current.user.id}:{request_id}"),
    )


def _to_record(row: DoctorFollowUp, patient_name: str, patient_code: str, is_it: bool, keys) -> dict:
    return FollowUpRecord(
        id=row.id,
        requestId=row.request_id,
        patient=FollowUpPatient(
            id=row.patient_id,
            code=patient_code,
            name=patient_name,
            isItPatient=is_it,
        ),
        date=row.followup_date,
        time=row.followup_time,
        mode=row.mode,
        type=row.followup_type,
        dosage=row.dosage,
        notes=unseal(keys, row.id, row.notes_ciphertext),
        status=row.status,
        createdAt=row.created_at,
        updatedAt=row.updated_at,
    ).model_dump(mode="json")


def listing(db, actor, *, patient_id=None, mode=None, followup_type=None, status=None, limit=25, offset=0):
    current = actor_scope(db, actor)
    clauses = [
        DoctorFollowUp.creator_id == current.user.id,
        DoctorFollowUp.doctor_id == current.doctor.id,
        Patient.doctorId == current.doctor.id,
        Patient.deleted_at.is_(None),
    ]
    if patient_id is not None:
        patient_scope(db, current, patient_id)
        clauses.append(DoctorFollowUp.patient_id == patient_id)
    if mode is not None:
        clauses.append(DoctorFollowUp.mode == mode)
    if followup_type is not None:
        clauses.append(DoctorFollowUp.followup_type == followup_type)
    if status is not None:
        clauses.append(DoctorFollowUp.status == status)

    source = (
        select(
            DoctorFollowUp,
            Patient.code.label("patient_code"),
            Patient.name_ciphertext.label("patient_name_ciphertext"),
            func.count().over().label("scoped_total"),
        )
        .join(Patient, Patient.id == DoctorFollowUp.patient_id)
        .where(*clauses)
        .order_by(
            DoctorFollowUp.followup_date.desc(),
            DoctorFollowUp.followup_time.desc(),
            DoctorFollowUp.created_at.desc(),
            DoctorFollowUp.id.desc(),
        )
        .limit(limit)
        .offset(offset)
    )
    rows = db.execute(source).all()
    total = rows[0].scoped_total if rows else db.scalar(
        select(func.count())
        .select_from(DoctorFollowUp)
        .join(Patient, Patient.id == DoctorFollowUp.patient_id)
        .where(*clauses)
    )
    it_ids = doctor_patients.it_patient_ids(db, [row[0].patient_id for row in rows])
    with encrypted.crypto_scope(db) as keys:
        items = [
            _to_record(
                followup,
                keys.decrypt("patient_directory", followup.patient_id, "name", name_ct),
                patient_code,
                followup.patient_id in it_ids,
                keys,
            )
            for followup, patient_code, name_ct, _total in rows
        ]
    result = dict(items=items, total=total, limit=limit, offset=offset)
    db.commit()
    return result


def create(db, actor, body):
    current = actor_scope(db, actor)
    request_lock(db, current, body.requestId)
    existing = db.scalar(select(DoctorFollowUp).where(
        DoctorFollowUp.creator_id == current.user.id,
        DoctorFollowUp.request_id == body.requestId,
    ))
    if existing is not None:
        patient = patient_scope(db, current, existing.patient_id)
        with encrypted.crypto_scope(db) as keys:
            existing_notes = unseal(keys, existing.id, existing.notes_ciphertext)
            same = (
                existing.doctor_id == current.doctor.id
                and existing.patient_id == body.patientId
                and existing.followup_date == body.date
                and existing.followup_time == body.time
                and existing.mode == body.mode
                and existing.followup_type == body.type
                and existing.dosage == body.dosage
                and existing_notes == body.notes
            )
            if not same:
                fail("This request ID already belongs to a different follow-up.", 409, "followup_request_conflict")
            is_it = existing.patient_id in doctor_patients.it_patient_ids(db, [existing.patient_id])
            result = _to_record(existing, patient.name, patient.code, is_it, keys)
        db.commit()
        return result

    patient = patient_scope(db, current, body.patientId)
    is_it = patient.id in doctor_patients.it_patient_ids(db, [patient.id])
    if body.dosage is not None and not is_it:
        fail("Dosage can only be recorded for Immunotherapy patients.", 422, "followup_dosage_not_allowed")

    now = utcnow()
    row_id = uuid.uuid4()
    with encrypted.crypto_scope(db) as keys:
        notes_ct = seal(keys, row_id, body.notes) if body.notes else None
        row = DoctorFollowUp(
            id=row_id,
            request_id=body.requestId,
            creator_id=current.user.id,
            doctor_id=current.doctor.id,
            patient_id=patient.id,
            followup_date=body.date,
            followup_time=body.time,
            mode=body.mode,
            followup_type=body.type,
            dosage=body.dosage if is_it else None,
            notes_ciphertext=notes_ct,
            status="Scheduled",
            created_at=now,
            updated_at=now,
        )
        db.add(row)
        db.flush()
        db.add(AuditEvent(
            actor_id=current.user.id,
            session_id=current.session_id,
            action="doctor_followup_create",
            resource_type="doctor_followup",
            resource_id=row.id,
            outcome="success",
            request_id=db.info.get("request_id"),
            created_at=now,
        ))
        result = _to_record(row, patient.name, patient.code, is_it, keys)
    db.commit()
    return result


def update_status(db, actor, followup_id, body):
    current = actor_scope(db, actor)
    row = db.scalar(select(DoctorFollowUp).where(
        DoctorFollowUp.id == followup_id,
        DoctorFollowUp.creator_id == current.user.id,
        DoctorFollowUp.doctor_id == current.doctor.id,
    ).with_for_update())
    if row is None:
        fail()
    patient = patient_scope(db, current, row.patient_id)
    now = utcnow()
    if body.status == "Missed" and row.status != "Missed":
        saved = f"{row.followup_date.isoformat()} {row.followup_time}"
        local_now = now.astimezone(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m-%d %H:%M")
        if row.status != "Scheduled" or saved >= local_now:
            fail("Only a past Scheduled follow-up can be marked missed.", 409, "followup_not_missable")
    row.status = body.status
    row.updated_at = now
    db.add(AuditEvent(
        actor_id=current.user.id,
        session_id=current.session_id,
        action="doctor_followup_status",
        resource_type="doctor_followup",
        resource_id=row.id,
        outcome="success",
        request_id=db.info.get("request_id"),
        created_at=now,
    ))
    db.flush()
    is_it = patient.id in doctor_patients.it_patient_ids(db, [patient.id])
    with encrypted.crypto_scope(db) as keys:
        result = _to_record(row, patient.name, patient.code, is_it, keys)
    db.commit()
    return result
