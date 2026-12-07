"""Identity-derived saved contacts and all-status current assignment count."""
from sqlalchemy import func, select

from app.db.doctor_models import DoctorDirectory
from app.db.mr_models import MRDirectory
from app.db.patient_models import PatientDirectory
from app.schemas.doctor_profile import DoctorSelfProfile
from app.services import directory_runtime as encrypted, mrs
from app.services.doctor_patients import authorize
from app.services.patients import PatientError, transaction
from app.services.doctor_contact_storage import require_website


def profile(db, actor):
    def work():
        current = authorize(db, actor, lock=True)
        require_website(db)
        # One statement snapshot for contacts, MR relationship and total.
        # Patient Master has precisely this scope, without a status filter.
        count = select(func.count()).select_from(PatientDirectory).where(
            PatientDirectory.doctorId == DoctorDirectory.id,
            PatientDirectory.deleted_at.is_(None),
        ).correlate(DoctorDirectory).scalar_subquery()
        with encrypted.crypto_scope(db) as crypto:
            row = db.execute(select(
                DoctorDirectory.id, DoctorDirectory.name_ciphertext,
                DoctorDirectory.email_ciphertext, DoctorDirectory.phone_ciphertext,
                DoctorDirectory.website_ciphertext,
                MRDirectory.id.label("mr_id"), MRDirectory.name_ciphertext.label("mr_name"),
                count.label("patient_count"),
            ).outerjoin(MRDirectory, (
                (MRDirectory.id == DoctorDirectory.mrId)
                & MRDirectory.deleted_at.is_(None)
            )).where(
                DoctorDirectory.id == current.doctor.id,
                DoctorDirectory.deleted_at.is_(None),
            )).one_or_none()
            if row is None:
                raise PatientError("Doctor profile is unavailable.", 403, "access_denied")
            mr = None
            if row.mr_id:
                mr = dict(
                    name=crypto.decrypt("mr_directory", row.mr_id, "name", row.mr_name) or None,
                    number=mrs.account_labels(db, [row.mr_id]).get(row.mr_id, "") or "",
                )
            result = DoctorSelfProfile(
                name=crypto.decrypt("doctor_directory", row.id, "name", row.name_ciphertext) or None,
                email=crypto.decrypt("doctor_directory", row.id, "email", row.email_ciphertext) or None,
                phone=crypto.decrypt("doctor_directory", row.id, "phone", row.phone_ciphertext) or None,
                website=crypto.decrypt("doctor_directory", row.id, "website", row.website_ciphertext) or None,
                associatedMr=mr, patientCount=row.patient_count,
            )
        db.commit()
        return result
    return transaction(db, work)
