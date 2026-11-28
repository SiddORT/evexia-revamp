"""Doctor-only provisioning within the existing account namespace and transaction."""
import secrets
import uuid

from fastapi import HTTPException
from pydantic import EmailStr, TypeAdapter
from sqlalchemy import func, or_, select, text

from app.core.security import hash_password
from app.db.doctor_models import DoctorAccount, DoctorDirectory
from app.db.models import User
from app.repositories.sessions import lock_user
from app.services import account_crypto, mrs


def provision(db, settings, record_id, version):
    # Shared directory graph lock serializes edits, bulk actions and invitations.
    mrs.graph_lock(db)
    link = db.get(DoctorAccount, record_id)
    user = lock_user(db, link.user_id) if link else None
    saved = db.get(DoctorDirectory, record_id, populate_existing=True, with_for_update=True)
    if not saved or saved.deleted_at is not None:
        raise HTTPException(404, "Doctor is missing or deleted. Refresh Doctor Master.")
    if saved.version != version:
        raise HTTPException(409, "Doctor changed. Refresh before inviting.")
    if saved.status != "active":
        raise HTTPException(409, "Activate the saved Doctor before inviting.")
    try:
        recipient = str(TypeAdapter(EmailStr).validate_python(saved.email)).lower()
    except ValueError:
        raise HTTPException(409, "Save a valid Doctor email address before inviting.") from None
    crypto = account_crypto.ready(db)
    # Same lock and reservations as Staff/MR/account writers; no email-based adoption.
    db.execute(text("SELECT pg_advisory_xact_lock(73182451)"))
    # Unresolved historical Staff contacts may not yet have an active alias in
    # the account reservation table. Do not take their identifier while review
    # is pending, including retained/deleted Staff history.
    from app.db.staff_models import StaffProfile
    from app.services.staff_crypto import StaffCrypto
    staff_crypto = StaffCrypto(settings)
    if db.scalar(select(StaffProfile.id).where(or_(
            StaffProfile.email_index == staff_crypto.email_index(recipient),
            func.lower(StaffProfile.employee_code) == recipient)).limit(1)):
        raise HTTPException(409, "This email conflicts with a retained Staff identifier. Resolve ownership before inviting; no account was converted.")
    owner = db.scalar(text(
        "SELECT user_id FROM account_identifier_reservations WHERE identifier_index=:digest"
    ), {"digest": crypto.lookup_index(recipient)})
    if owner is not None and (link is None or owner != link.user_id):
        raise HTTPException(409, "This email belongs to or is reserved by another account. No identity was linked or converted.")
    if link:
        if (not user or user.system_role != "doctor" or user.is_protected_system_admin
                or not user.is_active or user.username is not None):
            raise HTTPException(409, "Linked Doctor account conflicts with saved identity or is disabled. Operator review is required.")
        # Explicit resend is the only way to adopt a changed directory recipient.
        # Directory invalidation already ended previous credentials.
        if not user.email or user.email.lower() != recipient:
            user.email = recipient
            user.identity_version += 1
            user.token_version += 1
            user.password_setup_required = True
    else:
        user = User(id=uuid.uuid4(), email=recipient, username=None,
                    password_hash=hash_password(secrets.token_urlsafe(48)),
                    password_setup_required=True, system_role="doctor",
                    is_active=True, is_protected_system_admin=False,
                    identity_version=0, token_version=0)
        db.add(user)
        db.flush()
        db.add(DoctorAccount(doctor_id=saved.id, user_id=user.id))
    db.flush()
    return saved, user


def ready(db):
    """Exact additive schema guard, called before inherited predecessor probes."""
    if db.scalar(text("SELECT to_regclass('doctor_accounts')")) is None:
        raise account_crypto.AccountCryptoError()
    columns = set(db.scalars(text("""SELECT attname FROM pg_attribute
        WHERE attrelid='doctor_accounts'::regclass AND attnum>0 AND NOT attisdropped""")))
    if columns != {"doctor_id", "user_id"}:
        raise account_crypto.AccountCryptoError()
    for name in ("doctor_identity_invalidation", "doctor_account_ownership", "doctor_user_identity"):
        if not db.scalar(text("SELECT 1 FROM pg_trigger WHERE tgname=:name AND NOT tgisinternal"), {"name": name}):
            raise account_crypto.AccountCryptoError()
