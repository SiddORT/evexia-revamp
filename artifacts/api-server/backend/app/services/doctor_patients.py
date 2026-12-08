"""Doctor-self enrollment, listing, and status toggle, separate from management authorization."""
from sqlalchemy import func, select

from app.core.security import utcnow
from app.db.immunotherapy_models import ImmunotherapyOrder
from app.db.models import Patient as PatientOwner
from app.db.patient_models import PatientDirectory
from app.schemas.doctor_patients import DoctorPatient, DoctorPatientPage, DoctorPatientStatusResult
from app.services import directory_runtime as encrypted
from app.services.auth import revalidate_identity
from app.services.patients import PatientError, transaction


def authorize(db, actor, *, lock=False):
    from app.services.zone_policy import lock_policy
    lock_policy(db)
    current = revalidate_identity(db, actor, lock=lock)
    if current.role != "doctor" or current.doctor is None:
        raise PatientError("Doctor access required.", 403, "access_denied")
    encrypted.ready(db)
    return current


def it_patient_ids(db, patient_ids):
    """Return subset of patient_ids with saved non-cancelled/non-rejected Immunotherapy orders."""
    ids = {pid for pid in patient_ids if pid is not None}
    if not ids:
        return set()
    return set(db.scalars(
        select(ImmunotherapyOrder.patient_id)
        .where(
            ImmunotherapyOrder.patient_id.in_(ids),
            ImmunotherapyOrder.status.notin_(("Cancelled", "Rejected")),
        )
        .distinct()
    ).all())


def create(db, actor, body):
    from app.schemas.patients import PatientFields
    from app.services import mrs, patients, domain
    from app.schemas.domain import DomainError
    from app.schemas.doctor_patients import DoctorPatientCreated

    def work():
        current = authorize(db, actor, lock=True)
        mrs.graph_lock(db)
        # No supplied Doctor/MR, identifiers, edit metadata or permissions.
        enrollment = PatientFields(**body.model_dump(), doctorId=current.doctor.id)
        try:
            _, mr, _ = patients.assignment(db, current.doctor.id)
            domain._lock_mrs(db, {mr.id})
        except (mrs.MRError, DomainError):
            raise PatientError(
                "Patient creation requires your active Doctor assignment with an active MR and Zone. "
                "Ask an administrator to review your assignment; your draft is preserved.",
                409, "doctor_patient_assignment",
            ) from None
        patients.unique(db, enrollment)
        # Same encrypted insert, MR owner lock, PAT allocation and initial
        # mapping/audit transaction as fresh Admin enrollment, without its gate.
        row = patients._insert(db, current, enrollment)
        result = DoctorPatientCreated(id=row.id, code=row.code)
        db.commit()
        return result
    return transaction(db, work)


MAX_PATIENT_SCAN = 10000


def listing(db, actor, *, limit=25, offset=0, query=""):
    def work():
        current = authorize(db, actor)
        if not 1 <= limit <= 100 or not 0 <= offset <= 1000000:
            raise PatientError("Invalid page.", 422, "invalid_request")
        if not isinstance(query, str) or len(query) > 200:
            raise PatientError("Invalid search query.", 422, "invalid_request")
        # Scope both the page and count before reading/decrypting anything.
        # A window count uses the same statement snapshot as its patient rows.
        clauses = (
            PatientDirectory.doctorId == current.doctor.id,
            PatientDirectory.deleted_at.is_(None),
        )
        needle = query.strip().casefold()
        with encrypted.crypto_scope(db) as crypto:
            if not needle:
                rows = db.execute(select(
                    PatientDirectory.id, PatientDirectory.code,
                    PatientDirectory.name_ciphertext, PatientDirectory.gender_ciphertext,
                    PatientDirectory.status, func.count().over().label("scoped_total"),
                ).where(*clauses).order_by(
                    PatientDirectory.created_at.desc(), PatientDirectory.id.desc(),
                ).limit(limit).offset(offset)).all()
                # An out-of-range page still reports only this Doctor's total.
                total = rows[0].scoped_total if rows else db.scalar(
                    select(func.count()).select_from(PatientDirectory).where(*clauses))
                it_ids = it_patient_ids(db, [row.id for row in rows])
                items = [dict(
                    id=row.id, code=row.code, status=row.status,
                    name=crypto.decrypt("patient_directory", row.id, "name", row.name_ciphertext),
                    gender=crypto.decrypt("patient_directory", row.id, "gender", row.gender_ciphertext),
                    isItPatient=row.id in it_ids,
                ) for row in rows]
            else:
                # Search encrypted names only inside this Doctor's bounded directory.
                rows = db.execute(select(
                    PatientDirectory.id, PatientDirectory.code,
                    PatientDirectory.name_ciphertext, PatientDirectory.gender_ciphertext,
                    PatientDirectory.status,
                ).where(*clauses).order_by(
                    PatientDirectory.created_at.desc(), PatientDirectory.id.desc(),
                ).limit(MAX_PATIENT_SCAN + 1)).all()
                if len(rows) > MAX_PATIENT_SCAN:
                    raise PatientError(
                        "Patient directory exceeds safe search limits.",
                        422, "patient_search_limit",
                    )
                matches = []
                for row in rows:
                    name = crypto.decrypt("patient_directory", row.id, "name", row.name_ciphertext)
                    if needle in f"{row.code} {name}".casefold():
                        matches.append((row, name))
                total = len(matches)
                page_matches = matches[offset:offset + limit]
                it_ids = it_patient_ids(db, [row.id for row, _ in page_matches])
                items = [dict(
                    id=row.id, code=row.code, status=row.status, name=name,
                    gender=crypto.decrypt("patient_directory", row.id, "gender", row.gender_ciphertext),
                    isItPatient=row.id in it_ids,
                ) for row, name in page_matches]
            result = DoctorPatientPage(items=items, total=total, limit=limit, offset=offset)
        db.commit()
        return result
    return transaction(db, work)


def detail(db, actor, patient_id):
    def work():
        current = authorize(db, actor)
        row = db.execute(select(
            PatientDirectory.id, PatientDirectory.code,
            PatientDirectory.name_ciphertext, PatientDirectory.gender_ciphertext,
            PatientDirectory.status,
        ).where(
            PatientDirectory.id == patient_id,
            PatientDirectory.doctorId == current.doctor.id,
            PatientDirectory.deleted_at.is_(None),
        )).one_or_none()
        if row is None:
            raise PatientError("Patient record not found.", 404, "not_found")
        it_ids = it_patient_ids(db, [row.id])
        with encrypted.crypto_scope(db) as crypto:
            result = DoctorPatient(
                id=row.id,
                code=row.code,
                status=row.status,
                name=crypto.decrypt("patient_directory", row.id, "name", row.name_ciphertext),
                gender=crypto.decrypt("patient_directory", row.id, "gender", row.gender_ciphertext),
                isItPatient=row.id in it_ids,
            )
        db.commit()
        return result
    return transaction(db, work)


def update_status(db, actor, patient_id, body):
    from app.services import mrs, patients

    def work():
        current = authorize(db, actor, lock=True)
        mrs.graph_lock(db)
        row = db.scalar(select(PatientDirectory).where(
            PatientDirectory.id == patient_id,
            PatientDirectory.doctorId == current.doctor.id,
            PatientDirectory.deleted_at.is_(None),
        ).execution_options(populate_existing=True).with_for_update())
        if row is None:
            raise PatientError("Patient record not found.", 404, "not_found")
        snapshot = db.get(PatientOwner, row.id)
        if snapshot is None:
            raise PatientError("Patient identity is missing.", 409, "patient_identity_missing")
        owner = patients.lock_owner(db, row, snapshot.assigned_mr_id)
        row.status = body.status
        owner.is_active = body.status == "active"
        owner.version += 1
        row.updated_at = utcnow()
        row.updated_by = current.user.id
        patients.audit(db, current, row, "status")
        db.flush()
        result = DoctorPatientStatusResult(id=row.id, status=row.status)
        db.commit()
        return result
    return transaction(db, work)
