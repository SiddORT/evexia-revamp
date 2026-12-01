"""Doctor-self enrollment and listing, separate from management authorization/projections."""
from sqlalchemy import func, select

from app.db.patient_models import PatientDirectory
from app.schemas.doctor_patients import DoctorPatientPage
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


def listing(db, actor, *, limit=25, offset=0):
    def work():
        current = authorize(db, actor)
        if not 1 <= limit <= 100 or not 0 <= offset <= 1000000:
            raise PatientError("Invalid page.", 422, "invalid_request")
        # Scope both the page and count before reading/decrypting anything.
        # A window count uses the same statement snapshot as its patient rows.
        clauses = (
            PatientDirectory.doctorId == current.doctor.id,
            PatientDirectory.deleted_at.is_(None),
        )
        with encrypted.crypto_scope(db) as crypto:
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
            result = DoctorPatientPage(
                items=[dict(
                    id=row.id, code=row.code, status=row.status,
                    name=crypto.decrypt("patient_directory", row.id, "name", row.name_ciphertext),
                    gender=crypto.decrypt("patient_directory", row.id, "gender", row.gender_ciphertext),
                ) for row in rows],
                total=total, limit=limit, offset=offset,
            )
        db.commit()
        return result
    return transaction(db, work)
