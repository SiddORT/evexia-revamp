"""Doctor-self listing, deliberately separate from management projections."""
from sqlalchemy import func, select

from app.db.patient_models import PatientDirectory
from app.schemas.doctor_patients import DoctorPatientPage
from app.services import directory_runtime as encrypted
from app.services.auth import revalidate_identity
from app.services.patients import PatientError, transaction


def listing(db, actor, *, limit=25, offset=0):
    def work():
        current = revalidate_identity(db, actor)
        if current.role != "doctor" or current.doctor is None:
            raise PatientError("Doctor access required.", 403, "access_denied")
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
