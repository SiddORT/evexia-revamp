"""Explicit prerequisite for authorized consumers of saved Doctor websites."""
from sqlalchemy import text

from app.services.patients import PatientError


def require_website(db):
    # Call after Doctor authorization. Missing storage is not a missing contact;
    # never return a fabricated blank website or change schema from a read.
    if not db.scalar(text(
        "SELECT EXISTS (SELECT 1 FROM pg_attribute "
        "WHERE attrelid=to_regclass('doctor_directory') "
        "AND attname='website_ciphertext' AND NOT attisdropped "
        "AND atttypid='text'::regtype)"
    )):
        raise PatientError(
            "Doctor Master contact storage is not active. An administrator must "
            "review the staged Doctor website migration before new designs can be saved.",
            503, "doctor_contacts_unavailable",
        )
