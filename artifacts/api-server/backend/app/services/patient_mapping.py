"""One current Doctor, independent retained MR, immutable encrypted evidence."""
import uuid
from sqlalchemy import func, select, text
from app.core.security import utcnow
from app.db.models import Patient
from app.db.patient_models import PatientAssignmentEvent as Event, PatientDirectory as Directory
from app.db.doctor_models import DoctorDirectory as Doctor
from app.services import patients, mrs, directory_runtime as encrypted


def ready(db):
    db.execute(text("SELECT id,patient_id,kind,actor_id,recorded_at,payload_ciphertext FROM patient_assignment_events LIMIT 0"))
    if not db.scalar(text("""
        SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='patient_directory'::regclass
          AND attname='doctorId' AND NOT attnotnull AND NOT attisdropped)
    """)):
        raise RuntimeError("Nullable Patient Doctor required")
    for name, kind in (("patient_assignment_immutable", 27), ("patient_assignment_no_truncate", 34)):
        if not db.scalar(text("""
            SELECT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
             WHERE t.tgrelid='patient_assignment_events'::regclass AND t.tgname=:name
              AND t.tgenabled='O' AND t.tgtype=:kind AND p.proname='inventory_immutable'
              AND NOT t.tgisinternal)
        """), dict(name=name, kind=kind)):
            raise RuntimeError("Immutable Patient mapping guards required")


def admin(db, actor, action=None):
    if actor.role == "mr":
        raise patients.PatientError("Admin Patient mapping access required.", 403, "access_denied")
    from app.services.capability_policy import authorize
    current = authorize(db, actor, "patient_mapping", action, error=patients.PatientError)
    encrypted.ready(db)
    return current


def doctor_snapshot(db, doctor_id):
    row = db.get(Doctor, doctor_id) if doctor_id else None
    return dict(id=str(row.id), name=row.name, number=row.doctorNumber) if row else None


def mr_snapshot(db, mr_id):
    from app.services.doctor_mapping import mr_snapshot as snapshot
    return snapshot(db, mr_id) or (
        dict(id=str(mr_id), name="MR directory record unavailable", number="") if mr_id else None)


def append(db, actor, row, owner, kind, *, previous_doctor=None, previous_mr=None, reason=""):
    from app.db.mr_models import MRDirectory
    event_id = uuid.uuid4()
    actor_name = actor.user.username or str(actor.user.id)
    if actor.staff:
        from app.services.staff_crypto import StaffCrypto
        from app.core.config import get_settings
        name = StaffCrypto(get_settings()).decrypt(actor.staff.id, "name", actor.staff.name_ciphertext)
        actor_name = f"{name} ({actor_name})"
    elif actor.mr:
        mr = db.get(MRDirectory, actor.mr.id)
        if mr:
            actor_name = f"{mr.name} ({actor_name})"
    payload = dict(patient=dict(id=str(row.id), name=row.name, number=row.code),
        previousDoctor=doctor_snapshot(db, previous_doctor), newDoctor=doctor_snapshot(db, row.doctorId),
        previousMR=mr_snapshot(db, previous_mr), newMR=mr_snapshot(db, owner.assigned_mr_id),
        actor=dict(id=str(actor.user.id), name=actor_name), reason=reason)
    db.add(Event(id=event_id, patient_id=row.id, kind=kind, actor_id=actor.user.id,
        recorded_at=utcnow(), payload_ciphertext=encrypted.crypto().encrypt_mapping(event_id, payload)))
    if row.doctorId and row.doctorId != previous_doctor and kind in ("initial", "map", "change"):
        from app.services import notification_events
        notification_events.patient_assigned(db, row.id, row.doctorId, event_id)


def change(db, actor, row, owner, doctor_id, mr_id, *, reason=""):
    """Caller has graph, destination and owner locks plus optimistic check."""
    old_doctor, old_mr = row.doctorId, owner.assigned_mr_id
    if (old_doctor, old_mr) == (doctor_id, mr_id):
        return False
    from app.services.capability_policy import allowed
    if not allowed(actor, "patient_mapping", "reassign"):
        raise patients.PatientError("Doctor Patient mapping permission is required.", 403, "access_denied")
    row.doctorId, owner.assigned_mr_id = doctor_id, mr_id
    kind = "owner" if old_doctor == doctor_id else (
        "unmap" if doctor_id is None else "map" if old_doctor is None else "change")
    append(db, actor, row, owner, kind, previous_doctor=old_doctor, previous_mr=old_mr, reason=reason)
    return True


def assign(db, actor, patient_id, body):
    def work():
        current = admin(db, actor, "reassign")
        mrs.graph_lock(db)
        row = patients.find(db, patient_id)
        target = db.get(Patient, row.id).assigned_mr_id
        if body.doctorId is None:
            if not body.confirm_unmap:
                raise patients.PatientError("Confirm unmapping and retained MR access explicitly.", 422, "patient_confirmation_required")
        elif body.doctorId != row.doctorId:
            _, mr, _ = patients.assignment(db, body.doctorId, row)
            target = mr.id
            if body.expected_mr_id != target:
                raise patients.PatientError("The selected Doctor's MR differs from the reviewed destination. Reload current state and history before saving.",
                                            409, "patient_stale")
        owner = patients.lock_owner(db, row, target, body.doctorId is not None and body.doctorId != row.doctorId)
        if owner.version != body.expected_version:
            raise patients.PatientError("Patient changed. Review current state and assignment history; your draft must be retained.",
                                        409, "patient_stale")
        if change(db, current, row, owner, body.doctorId, target, reason=body.reason):
            owner.version += 1
            row.updated_at, row.updated_by = utcnow(), current.user.id
            patients.audit(db, current, row, "assignment")
        db.flush()
        result = patients.projection(db, row)
        db.commit()
        return result
    return patients.transaction(db, work)


def history(db, actor, patient_id, limit, offset):
    def work():
        admin(db, actor, "history")
        if not db.get(Directory, patient_id):
            raise patients.PatientError("Patient not found.", 404, "not_found")
        clauses = [Event.patient_id == patient_id]
        total = db.scalar(select(func.count()).select_from(Event).where(*clauses))
        rows = db.scalars(select(Event).where(*clauses).order_by(
            Event.recorded_at.desc(), Event.id.desc()).limit(limit).offset(offset))
        result = dict(items=[dict(id=row.id, kind=row.kind, recordedAt=row.recorded_at,
            details=encrypted.crypto().decrypt_mapping(row.id, row.payload_ciphertext)) for row in rows],
            total=total, limit=limit, offset=offset)
        db.commit()
        return result
    return patients.transaction(db, work)


def listing(db, actor, query="", status="all", doctor_id=None, mapping_state="all", limit=25, offset=0, cursor=None):
    return patients.listing(db, actor, query=query, status=status, limit=limit, offset=offset,
                            cursor=cursor, doctor_id=doctor_id, mapping_state=mapping_state, mapping=True)
