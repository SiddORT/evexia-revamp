"""One explicitly confirmed deleted-Staff email transfer, never identity adoption."""
import json
import secrets
import uuid
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import func, or_, select, text

from app.core.security import utcnow
from app.db.models import User, MRProfile, AuditEvent
from app.db.staff_models import StaffProfile
from app.db.doctor_models import DoctorAccount
from app.repositories import sessions
from app.services import account_crypto
from app.services.staff_crypto import StaffCrypto


class ReleaseReview(Exception):
    def __init__(self, result):
        self.result = result


class ReleaseCrypto(account_crypto.AccountCrypto):
    @staticmethod
    def aad(record_id, field):
        if field not in ("confirmation", "evidence"):
            raise account_crypto.AccountCryptoError()
        return f"evexia:doctor-email-release:v1:{record_id}:{field}".encode()

    @staticmethod
    def validate(field, value):
        if field not in ("confirmation", "evidence") or not isinstance(value, str) or len(value) > 20000:
            raise account_crypto.AccountCryptoError()


def blocked():
    raise HTTPException(409, "This email has conflicting or changed ownership. No account was converted. Refresh the Doctor and obtain a fresh ownership review.")


def released_for(db, staff, saved, link, recipient, crypto, settings):
    """A historical row is exempt only for its exact archived Doctor transfer."""
    row = db.execute(text("""SELECT * FROM doctor_staff_email_releases
        WHERE identifier_index=:digest"""), {"digest": crypto.lookup_index(recipient)}).mappings().one_or_none()
    if not row:
        return False
    evidence = json.loads(ReleaseCrypto(settings).decrypt(row["id"], "evidence", row["evidence_ciphertext"]))
    owner = db.scalar(text("SELECT user_id FROM account_identifier_reservations WHERE identifier_index=:digest"),
                      {"digest": row["identifier_index"]})
    return bool(link and row["staff_id"] == staff.id and row["former_user_id"] == staff.user_id
                and row["doctor_id"] == saved.id and row["new_user_id"] == link.user_id
                and owner == link.user_id and staff.deleted_at is not None
                and evidence["recipient"] == recipient and evidence["staff_email_index"] == staff.email_index)


def review_or_release(db, settings, actor, saved, link, recipient, crypto, confirmation):
    """Caller holds policy, actor, graph and namespace locks. No commits here."""
    staff_crypto = StaffCrypto(settings)
    matches = list(db.scalars(select(StaffProfile).where(or_(
        StaffProfile.email_index == staff_crypto.email_index(recipient),
        func.lower(StaffProfile.employee_code) == recipient))))
    if not matches:
        if confirmation:
            blocked()
        return None
    if len(matches) == 1 and released_for(db, matches[0], saved, link, recipient, crypto, settings):
        if confirmation:  # stale confirmation must not become a resend
            blocked()
        return None
    if len(matches) != 1 or link:
        blocked()
    snapshot = matches[0]
    # User -> profile is the same order used by Staff mutation/session services.
    former = sessions.lock_user(db, snapshot.user_id)
    staff = db.get(StaffProfile, snapshot.id, populate_existing=True, with_for_update=True)
    digest = crypto.lookup_index(recipient)
    reservation = db.execute(text("""SELECT * FROM account_identifier_reservations
        WHERE identifier_index=:digest FOR UPDATE"""), {"digest": digest}).mappings().one_or_none()
    aliases = list(db.scalars(text("SELECT user_id FROM staff_login_identifiers WHERE identifier_index=:digest"),
                              {"digest": digest}))
    current_owners = list(db.scalars(select(User.id).where(or_(User.email_index == digest, User.username_index == digest))))
    if (not staff or staff.deleted_at is None or not former or former.system_role is not None
            or former.is_protected_system_admin or not former.username or not staff.employee_code
            or staff.employee_code.lower() == recipient or former.username.lower() == recipient
            or (former.email is not None and former.email.lower() != recipient)
            or db.scalar(select(MRProfile.id).where(MRProfile.user_id == former.id))
            or db.scalar(select(DoctorAccount.doctor_id).where(DoctorAccount.user_id == former.id))
            or any(owner != former.id for owner in current_owners)
            or aliases != [former.id] or not staff.login_identifiers_ready
            or not reservation or reservation["user_id"] != former.id or reservation["field"] != "email"
            or crypto.decrypt(former.id, "email", reservation["identifier"]).lower() != recipient
            or staff_crypto.decrypt(staff.id, "email", staff.email_ciphertext).lower() != recipient
            or db.scalar(text("SELECT user_id FROM account_identifier_reservations WHERE identifier_index=:digest"),
                         {"digest": crypto.lookup_index(staff.employee_code.lower())}) != former.id
            or digest in (crypto.lookup_index("reena.ai20206@gmail.com"),
                          crypto.lookup_index("crm-admin@allergyevexia.in"), crypto.lookup_index("evx-001"))):
        blocked()
    # A new owner must not bypass an in-flight send or recipient throttle that
    # was recorded against the former identity.
    from app.db.email_delivery_models import EmailAttempt
    from app.services.email_delivery import MailCrypto
    recent = list(db.scalars(select(EmailAttempt).where(
        EmailAttempt.purpose == "account_invitation",
        EmailAttempt.recipient_index == MailCrypto(settings).lookup_index(recipient),
        EmailAttempt.created_at > utcnow() - timedelta(minutes=15))))
    if any(row.status in ("pending", "sending") and row.updated_at > utcnow() - timedelta(minutes=2)
           for row in recent):
        raise HTTPException(409, "An invitation to this email is pending. Check Communication Logs before release or another send.")
    if len(recent) >= 5:
        raise HTTPException(429, "Invitation limit reached for this email. Retry after 15 minutes.")
    evidence = dict(recipient=recipient, staff_email_index=staff.email_index,
                    staff_version=staff.version, deleted_at=staff.deleted_at.isoformat(),
                    staff_email_ciphertext=staff.email_ciphertext, employee_code=staff.employee_code,
                    former_email_ciphertext=former.email_ciphertext, former_email_index=former.email_index,
                    former_username_ciphertext=former.username_ciphertext, former_username=former.username,
                    former_is_active=former.is_active,
                    former_identity_version=former.identity_version, former_token_version=former.token_version,
                    reservation=dict(identifier_index=digest, identifier=reservation["identifier"],
                                     user_id=str(former.id), field=reservation["field"]), email_alias=True)
    binding = dict(actor=str(actor.user.id), session=actor.session_id, doctor=str(saved.id),
                   doctor_version=saved.version, staff=str(staff.id), former=str(former.id), evidence=evidence)
    envelope = ReleaseCrypto(settings)
    if not confirmation:
        payload = json.dumps(dict(binding=binding, expires=(utcnow() + timedelta(minutes=5)).timestamp()))
        token = envelope.encrypt(saved.id, "confirmation", payload)
        raise ReleaseReview(dict(id=None, status="release_required", confirmation_token=token,
            message="This saved Doctor email belongs only to a deleted ordinary Staff account. No email has been sent.",
            former_staff_code=staff.employee_code))
    try:
        approved = json.loads(envelope.decrypt(saved.id, "confirmation", confirmation.token))
        if approved["expires"] <= utcnow().timestamp() or approved["binding"] != binding:
            blocked()
    except (ValueError, KeyError, account_crypto.AccountCryptoError):
        blocked()
    # Recheck under the same transaction locks; a consumed confirmation cannot
    # pass again once ownership/link or credential versions change.
    former.email = None
    former.is_active = False
    former.password_setup_required = True
    former.identity_version += 1
    former.token_version += 1
    sessions.revoke_user_sessions(db, former.id, "identity_invalid", db.info.get("request_id"))
    db.execute(text("DELETE FROM staff_login_identifiers WHERE identifier_index=:digest AND user_id=:owner"),
               {"digest": digest, "owner": former.id})
    db.flush()
    # Insert without the email first: the namespace trigger must never see two
    # owners. This temporary identity is invisible outside this transaction.
    from app.core.security import hash_password
    new_user = User(id=uuid.uuid4(), email=None, username=None, system_role="doctor",
                    password_hash=hash_password(secrets.token_urlsafe(48)), password_setup_required=True,
                    is_active=True, is_protected_system_admin=False, identity_version=0, token_version=0)
    db.add(new_user)
    db.flush()
    release_id = uuid.uuid4()
    evidence["reason"] = confirmation.reason.strip()
    db.execute(text("""INSERT INTO doctor_staff_email_releases
        (id,identifier_index,staff_id,former_user_id,doctor_id,new_user_id,actor_id,evidence_ciphertext)
        VALUES (:id,:digest,:staff,:former,:doctor,:new,:actor,:evidence)"""),
        dict(id=release_id, digest=digest, staff=staff.id, former=former.id, doctor=saved.id,
             new=new_user.id, actor=actor.user.id,
             evidence=envelope.encrypt(release_id, "evidence", json.dumps(evidence))))
    db.execute(text("""UPDATE account_identifier_reservations SET user_id=:new,identifier=:ciphertext
        WHERE identifier_index=:digest AND user_id=:former"""),
        dict(new=new_user.id, ciphertext=crypto.encrypt(new_user.id, "email", recipient),
             digest=digest, former=former.id))
    new_user.email = recipient
    db.flush()
    db.add(DoctorAccount(doctor_id=saved.id, user_id=new_user.id))
    db.add(AuditEvent(actor_id=actor.user.id, session_id=actor.session_id,
        action="doctor_staff_email_release", resource_type="doctor_staff_email_release",
        resource_id=release_id, outcome="success", reason="confirmed_deleted_staff",
        request_id=db.info.get("request_id")))
    db.flush()
    return new_user


def ready(db):
    if db.scalar(text("SELECT to_regclass('doctor_staff_email_releases')")) is None:
        raise account_crypto.AccountCryptoError()
    columns = set(db.scalars(text("""SELECT attname FROM pg_attribute
        WHERE attrelid='doctor_staff_email_releases'::regclass AND attnum>0 AND NOT attisdropped""")))
    if columns != {"id", "identifier_index", "staff_id", "former_user_id", "doctor_id",
                   "new_user_id", "actor_id", "recorded_at", "evidence_ciphertext"}:
        raise account_crypto.AccountCryptoError()
    for name in ("doctor_release_immutable", "doctor_release_no_truncate", "doctor_release_complete",
                 "released_staff_retention", "released_staff_user", "released_staff_alias"):
        if not db.scalar(text("SELECT 1 FROM pg_trigger WHERE tgname=:name AND NOT tgisinternal"), {"name": name}):
            raise account_crypto.AccountCryptoError()
