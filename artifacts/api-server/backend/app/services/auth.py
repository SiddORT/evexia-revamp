import hashlib
import hmac
import secrets
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta

import jwt
from sqlalchemy import delete, func, or_, select, text
from sqlalchemy.orm import Session, defer, object_session

from app.core.config import Settings
from app.core.security import (
    access_token, decode_access, hash_password, new_refresh_token, token_digest, utcnow,
    verify_password,
)
from app.db.models import AuditEvent, AuthSession, LoginAttempt, MRProfile, RefreshSession, User
from app.repositories import sessions as repository
from app.schemas.auth import CurrentUser, TokenResponse
from app.db.staff_models import StaffProfile
from app.db.role_models import CustomRole
from app.core.master_catalogue import ASSIGNABLE_ACTIONS
from app.db.doctor_models import DoctorDirectory, DoctorAccount


class AuthError(Exception):
    pass


class AccessExpired(AuthError):
    """A signature-verified access JWT expired; this is not session revocation."""
    pass


class SessionReplaced(AuthError):
    """A presented, owner-bound credential belongs to a new-login revocation."""


def _was_replaced(db: Session, session: AuthSession | None, user: User) -> bool:
    # Never classify unknown, foreign, expired or security-version-invalid
    # credentials. Only persisted revocation evidence can identify replacement.
    if (not session or session.user_id != user.id or session.status != "REVOKED"
            or session.expires_at <= utcnow() or not user.is_active
            or session.token_version != user.token_version
            or session.identity_version != user.identity_version):
        return False
    try:
        _load_identity(db, user)
    except AuthError:
        return False
    return db.scalar(select(AuditEvent.id).where(
        AuditEvent.actor_id == user.id, AuditEvent.session_id == session.id,
        AuditEvent.action == "session_revoked", AuditEvent.outcome == "success",
        AuditEvent.reason == "new_login",
    ).limit(1)) is not None


class TooManyAttempts(Exception):
    pass


class RegistrationUnavailable(Exception):
    pass


@dataclass(frozen=True)
class Identity:
    user: User
    mr: MRProfile | None = None
    session_id: str | None = None
    staff: StaffProfile | None = None
    zone_grants: frozenset[str] = frozenset()
    doctor: DoctorDirectory | None = None
    _role_snapshot: str | None = field(init=False, repr=False)
    _protected_snapshot: bool = field(init=False, repr=False)
    _token_version_snapshot: int = field(init=False, repr=False)
    _identity_version_snapshot: int = field(init=False, repr=False)

    def __post_init__(self) -> None:
        # ORM entities are mutable; preserve the authenticated snapshot independently
        # so revalidation can notice changes even in the same SQLAlchemy identity map.
        object.__setattr__(self, "_role_snapshot", self.user.system_role)
        object.__setattr__(self, "_protected_snapshot", self.user.is_protected_system_admin)
        object.__setattr__(self, "_token_version_snapshot", self.user.token_version)
        object.__setattr__(self, "_identity_version_snapshot", self.user.identity_version)

    @property
    def role(self) -> str | None:
        return self.user.system_role

    @property
    def permissions(self) -> frozenset[str]:
        if (self.user.is_protected_system_admin and self.user.is_active
                and self.user.system_role == "super_admin"):
            return frozenset({"admin.access", "staff.manage", "roles.manage", "domain.provision", "domain.assign_patient"})
        if self.staff is not None:
            return frozenset({"workspace.access"}) | (self.zone_grants & ASSIGNABLE_ACTIONS)
        return frozenset()

    def public(self) -> CurrentUser:
        details = {}
        if self.doctor is not None:
            details = dict(doctor_id=self.doctor.id, doctor_number=self.doctor.doctorNumber,
                           display_name=self.doctor.name)
        if self.mr is not None:
            from app.db.mr_models import MRDirectory
            from app.services.directory_runtime import ready
            db = object_session(self.user)
            if db is None or self.mr.user_id != self.user.id:
                raise AuthError()
            current = ready(db)
            # Explicit authenticated ownership only. Identity-only profiles are
            # not matched by name/email or attached to another directory entry.
            row = db.execute(select(MRDirectory.id, MRDirectory.name_ciphertext).where(
                MRDirectory.id == self.mr.id, MRDirectory.deleted_at.is_(None),
            )).one_or_none()
            details["display_name"] = (
                current.decrypt("mr_directory", row.id, "name", row.name_ciphertext)
                if row is not None else None
            )
        if self.staff is not None:
            from app.core.config import get_settings
            from app.db.designation_models import Designation
            from app.services.staff_crypto import StaffCrypto
            db = object_session(self.user)
            if db is None:
                raise AuthError()
            designation = db.get(Designation, self.staff.designation_id)
            role = db.get(CustomRole, self.staff.custom_role_id) if self.staff.custom_role_id else None
            details = dict(
                staff_name=StaffCrypto(get_settings()).decrypt(
                    self.staff.id, "name", self.staff.name_ciphertext),
                # Saved designation, including retained/inactive definitions.
                staff_designation=designation.name if designation else None,
                # Never trust the legacy StaffProfile.role business-label copy.
                staff_role=role.name if role and role.deleted_at is None else None,
            )
            details["display_name"] = details["staff_name"]
        return CurrentUser(
            id=self.user.id, email=self.user.email, username=self.user.username,
            system_role=self.user.system_role, mr_id=self.mr.id if self.mr else None,
            permissions=sorted(self.permissions),
            identity_kind="staff" if self.staff is not None else self.user.system_role,
            **details,
        )


def audit(db: Session, action: str, request_id: str, outcome: str, identity: Identity | None = None) -> None:
    db.add(AuditEvent(
        action=action, outcome=outcome, request_id=request_id,
        actor_id=identity.user.id if identity else None,
        resource_type="user" if identity else None,
        resource_id=identity.user.id if identity else None,
    ))


def _limit_key(settings: Settings, scope: str, identifier: str) -> str:
    return hmac.new(settings.signing_key.encode(), f"{scope}:{identifier}".encode(), hashlib.sha256).hexdigest()


def limit_state(db: Session, settings: Settings, scope: str, identifier: str, max_attempts: int) -> tuple[str, bool]:
    key = _limit_key(settings, scope, identifier)
    # Serialize competing attempts on PostgreSQL so parallel requests cannot bypass the limit.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"), {"key": key})
    since = utcnow() - timedelta(minutes=15)
    count = db.scalar(select(func.count()).select_from(LoginAttempt).where(
        LoginAttempt.identifier_hash == key, LoginAttempt.attempted_at >= since,
    ))
    return key, count >= max_attempts


def record_attempt(db: Session, *keys: str) -> None:
    for key in keys:
        db.add(LoginAttempt(identifier_hash=key))


def register(*_args, **_kwargs):
    """Public registration must never grant system access."""
    raise RegistrationUnavailable()


def _load_identity(db: Session, user: User, lock: bool = False, allow_password_setup: bool = False) -> Identity:
    from app.services.account_crypto import ready
    ready(db)
    if not user.is_active or (user.password_setup_required and not allow_password_setup):
        raise AuthError()
    if (user.system_role == "super_admin") != user.is_protected_system_admin:
        raise AuthError()
    if user.system_role is None:
        query = select(StaffProfile).where(StaffProfile.user_id == user.id).execution_options(populate_existing=True)
        if lock:
            query = query.with_for_update()
        staff = db.scalar(query)
        if (not staff or staff.deleted_at is not None or not staff.workspace_login_enabled or staff.status != "active"
                or user.email is not None or not user.username or user.is_protected_system_admin):
            raise AuthError()
        grants = frozenset()
        if staff.custom_role_id is not None:
            role_query = select(CustomRole).where(CustomRole.id == staff.custom_role_id).execution_options(populate_existing=True)
            if lock:
                role_query = role_query.with_for_update(read=True)
            role = db.scalar(role_query)
            if not role or role.deleted_at is not None:
                raise AuthError()
            grants = frozenset(role.permissions) & ASSIGNABLE_ACTIONS
        return Identity(user, staff=staff, zone_grants=grants)
    if user.system_role == "doctor":
        from app.services.directory_runtime import ready as directory_ready
        directory_ready(db)
        query = select(DoctorDirectory).join(
            DoctorAccount, DoctorAccount.doctor_id == DoctorDirectory.id
        ).where(DoctorAccount.user_id == user.id).options(
            # Authentication does not consume optional Doctor website content.
            # Do not couple identity/refresh to its independently staged schema,
            # and fail explicitly if future auth code accidentally reads it.
            defer(DoctorDirectory.website_ciphertext, raiseload=True)
        ).execution_options(populate_existing=True)
        # Do not invert directory-row -> linked-User invalidation locks. Sensitive
        # callers already hold User; the directory trigger must acquire that same
        # lock before any eligibility change can commit. Link ownership is immutable.
        doctor = db.scalar(query)
        if (not doctor or doctor.deleted_at is not None or doctor.status != "active"
                or not user.email or user.username is not None
                or not doctor.email or doctor.email.strip().lower() != user.email.strip().lower()):
            raise AuthError()
        return Identity(user, doctor=doctor)
    if user.system_role not in ("super_admin", "mr"):
        raise AuthError()
    profile_query = select(MRProfile).where(
        MRProfile.user_id == user.id,
    ).execution_options(populate_existing=True)
    if lock:
        profile_query = profile_query.with_for_update()
    mr = db.scalar(profile_query) if user.system_role == "mr" else None
    if user.system_role == "mr" and (mr is None or not mr.is_active):
        raise AuthError()
    return Identity(user, mr)


def _reject(db: Session, action: str, reason: str, request_id: str | None,
            user_id: uuid.UUID | None = None, session_id: str | None = None) -> None:
    # Rejection is itself a security outcome; commit it before raising. These
    # entry points run before application mutations and own this transaction.
    repository.event(db, action, "failure", request_id, user_id, session_id, reason)
    db.commit()
    raise AuthError()


def _effective_session(db: Session, session: AuthSession | None, user: User,
                       request_id: str | None, *, commit_expiry: bool = False) -> bool:
    if not session or session.user_id != user.id or session.status != "ACTIVE":
        return False
    if session.expires_at <= utcnow():
        session.status = "EXPIRED"
        repository.event(db, "session_expired", "success", request_id, user.id, session.id)
        if commit_expiry:
            db.commit()
        return False
    return (session.token_version == user.token_version
            and session.identity_version == user.identity_version)


def login(db: Session, identifier: str, password: str, settings: Settings,
          remember_me: bool, request_id: str, ip: str, portal: str | None = None) -> tuple[Identity, str]:
    identifier = identifier.lower()
    identifier_key, identifier_blocked = limit_state(db, settings, "login-identifier", identifier, 5)
    ip_key, ip_blocked = limit_state(db, settings, "login-ip", ip, 30)
    from app.services.account_crypto import lookup
    from app.services.staff_identifiers import resolve
    account_user = db.scalar(select(User).where(lookup(db, identifier)))
    if len(identifier) < 3 or any(c.isspace() for c in identifier):
        account_user = None  # Preserve the non-staff login identifier contract.
    alias_owner = resolve(db, identifier)
    # Staff's account number is not a third login credential. Never
    # choose arbitrarily when multiple namespaces disagree.
    user = db.get(User, alias_owner) if alias_owner else account_user
    if account_user and alias_owner and account_user.id != alias_owner:
        user = None
    if user and user.system_role is None and alias_owner != user.id:
        user = None
    valid = verify_password(password, user.password_hash) if user else verify_password(
        password, _DUMMY_HASH,
    )
    identity = None
    if user and valid and user.is_active:
        try:
            identity = _load_identity(db, user)
        except AuthError:
            pass
    if identity and ((portal == "mr" and identity.role != "mr")
                     or (portal == "doctor" and identity.role != "doctor")
                     or (portal == "admin" and identity.role in ("mr", "doctor"))
                     or (portal is None and identity.role == "doctor")):
        identity = None
    if not identity or identifier_blocked or ip_blocked:
        record_attempt(db, identifier_key, ip_key)
        audit(db, "login", request_id, "rate_limited" if identifier_blocked or ip_blocked else "failure")
        db.commit()
        if identifier_blocked or ip_blocked:
            raise TooManyAttempts()
        raise AuthError()
    # Password verification happened without a lock; serialize creation against
    # password/identity changes and reject a stale password snapshot.
    password_snapshot = user.password_hash
    locked = repository.lock_user(db, user.id)
    if (not locked or locked.password_hash != password_snapshot
            or locked.token_version != identity._token_version_snapshot
            or locked.identity_version != identity._identity_version_snapshot):
        _reject(db, "login", "identity_changed", request_id)
    identity = _load_identity(db, locked)
    if identity.staff is not None and resolve(db, identifier) != locked.id:
        _reject(db, "login", "identity_changed", request_id)
    now = utcnow()
    # Only the reloaded, validated identity can opt out of replacement. Portal
    # selectors and custom role names are not account classification authority.
    independent = (
        (identity.role == "super_admin" and locked.is_protected_system_admin)
        or (identity.role is None and identity.staff is not None)
    )
    # Only a still-usable MR or Doctor session counts as replaced.
    replacing = identity.role in ("mr", "doctor") and db.scalar(select(AuthSession.id).where(
        AuthSession.user_id == locked.id, AuthSession.status == "ACTIVE",
        AuthSession.expires_at > now, AuthSession.token_version == locked.token_version,
        AuthSession.identity_version == locked.identity_version).limit(1)) is not None
    repository.replace_active_sessions(db, locked, request_id, now, replace_valid=not independent)
    session = AuthSession(
        id=secrets.token_urlsafe(32), user_id=locked.id, family_id=uuid.uuid4(),
        status="ACTIVE", token_version=locked.token_version,
        identity_version=locked.identity_version, persistent=remember_me, created_at=now,
        expires_at=now + (timedelta(days=settings.refresh_token_days)
                               if remember_me else timedelta(hours=settings.session_refresh_hours)),
    )
    db.add(session)
    db.flush()
    token = create_refresh(db, identity, settings, session=session)
    repository.event(db, "session_created", "success", request_id, locked.id, session.id)
    repository.event(db, "login_success", "success", request_id, locked.id, session.id)
    if replacing:
        from app.services import notification_events
        notification_events.account(db, locked.id, "session_replaced", f"session:{session.family_id}")
    audit(db, "login", request_id, "success", identity)
    db.execute(delete(LoginAttempt).where(LoginAttempt.identifier_hash == identifier_key))
    db.commit()
    return Identity(identity.user, identity.mr, session.id, identity.staff, identity.zone_grants, identity.doctor), token


# A valid Argon2id hash prevents a non-existent account from skipping expensive verification.
_DUMMY_HASH = hash_password("not-a-real-account-password")


def create_refresh(db: Session, identity: Identity, settings: Settings,
                   family_id: uuid.UUID | None = None, persistent: bool = False,
                   family_expires_at: datetime | None = None,
                   session: AuthSession | None = None) -> str:
    if session is None:
        raise ValueError("A refresh credential must be bound to a persistent session")
    value = new_refresh_token()
    absolute_expiry = session.expires_at
    db.add(RefreshSession(
        token_hash=token_digest(value), user_id=identity.user.id,
        identity_version=identity.user.identity_version,
        family_id=session.family_id, session_id=session.id,
        expires_at=absolute_expiry, family_expires_at=absolute_expiry,
        persistent=session.persistent,
    ))
    return value


def identity_from_token(db: Session, token: str, settings: Settings) -> Identity:
    request_id = db.info.get("request_id")
    expired = False
    try:
        try:
            claims = decode_access(token, settings)
        except jwt.ExpiredSignatureError:
            # Inspect signed claims only to distinguish an expired access token
            # from revoked ownership/security versions. Never authorize it.
            expired = True
            claims = decode_access(token, settings, inspect_expired=True)
        if (claims["typ"] != "access" or type(claims["ver"]) is not int
                or type(claims["identity_version"]) is not int or "org" in claims
                or not isinstance(claims["sid"], str) or not 32 <= len(claims["sid"]) <= 64
                or not isinstance(claims["jti"], str)):
            raise AuthError()
        user_id = uuid.UUID(claims["sub"])
    except (jwt.PyJWTError, ValueError, KeyError, TypeError, AuthError):
        _reject(db, "token_validation_failure", "invalid_token", request_id)
    user = db.get(User, user_id)
    if (not user or not user.is_active or user.token_version != claims["ver"]
            or user.identity_version != claims["identity_version"]):
        _reject(db, "token_version_rejection", "identity_version", request_id)
    session = repository.get_session(db, claims["sid"])
    if not _effective_session(db, session, user, request_id, commit_expiry=True):
        replaced = _was_replaced(db, session, user)
        try:
            _reject(db, "authentication_rejection", "session_invalid", request_id)
        except AuthError:
            if replaced:
                raise SessionReplaced() from None
            raise
    if expired:
        try:
            _reject(db, "token_validation_failure", "invalid_token", request_id)
        except AuthError:
            raise AccessExpired() from None
    try:
        identity = _load_identity(db, user)
    except AuthError:
        _reject(db, "authentication_rejection", "identity_invalid", request_id)
    return Identity(identity.user, identity.mr, session.id, identity.staff, identity.zone_grants, identity.doctor)


def revalidate_identity(db: Session, identity: Identity, lock: bool = False) -> Identity:
    """Reload and validate an identity for sensitive services; lock User before MR/Patient.

    File operations call this first with lock=True (actor User), then lock the
    owner User rows in stable ID order, then MRProfile/Patient, then file rows.
    Release all row locks before slow storage, parser, or scanner I/O.
    """
    if identity.session_id is None:
        raise AuthError()
    query = select(User).where(User.id == identity.user.id).execution_options(populate_existing=True)
    if lock:
        query = query.with_for_update()
    user = db.scalar(query)
    if (not user or not user.is_active or user.system_role != identity._role_snapshot
            or user.is_protected_system_admin != identity._protected_snapshot
            or user.identity_version != identity._identity_version_snapshot
            or user.token_version != identity._token_version_snapshot):
        raise AuthError()
    session = repository.get_session(db, identity.session_id, lock=lock)
    if not _effective_session(db, session, user, db.info.get("request_id")):
        raise AuthError()
    refreshed = _load_identity(db, user, lock=lock)
    if (refreshed.mr.id if refreshed.mr else None) != (identity.mr.id if identity.mr else None):
        raise AuthError()
    if (refreshed.doctor.id if refreshed.doctor else None) != (identity.doctor.id if identity.doctor else None):
        raise AuthError()
    return Identity(refreshed.user, refreshed.mr, identity.session_id, refreshed.staff, refreshed.zone_grants, refreshed.doctor)


def rotate_refresh(db: Session, value: str, settings: Settings, request_id: str) -> tuple[Identity, str]:
    # Deployment skew must not silently ignore an extra historical scope
    # column before migration rejection evidence exists. Hold the ordinary
    # relation lock through rotation so DDL cannot race this check. Compare
    # current mappings, not legacy entities or membership-derived privileges.
    db.execute(text("LOCK TABLE refresh_sessions IN ACCESS SHARE MODE"))
    actual_columns = set(db.scalars(text("""
      SELECT attname FROM pg_catalog.pg_attribute
      WHERE attrelid='refresh_sessions'::regclass AND attnum>0 AND NOT attisdropped
    """)))
    if actual_columns != set(RefreshSession.__table__.columns.keys()):
        _reject(db, "refresh_rejected", "schema_unavailable", request_id)
    digest = token_digest(value)
    # Unlocked lookup only obtains the trustworthy persisted owner. After
    # locking User -> Session -> credential, re-read all state under the locks.
    snapshot = repository.get_credential(db, digest)
    if snapshot is None:
        _reject(db, "refresh_rejected", "unknown", request_id)
    user = repository.lock_user(db, snapshot.user_id)
    session = repository.get_session(db, snapshot.session_id, lock=True)
    row = repository.get_credential(db, digest, lock=True)
    if row is None or row.session_id != snapshot.session_id or not user or not session:
        _reject(db, "refresh_rejected", "invalid", request_id)
    # Immutable migration rejection evidence replaces the retired scope guard.
    # Check before replay/replacement classification, including revoked rows.
    retired = db.scalar(select(AuditEvent.id).where(
        AuditEvent.resource_id == row.id, AuditEvent.actor_id == row.user_id,
        AuditEvent.action == "refresh_rejected", AuditEvent.outcome == "failure",
        AuditEvent.resource_type == "refresh_credential",
        AuditEvent.reason == "legacy_scope_retired",
    ).limit(1))
    if retired:
        _reject(db, "refresh_rejected", "legacy_scope_retired", request_id, user.id, session.id)
    if row.consumed_at or row.revoked_at:
        replaced = (row.user_id == user.id and row.family_id == session.family_id
                    and row.identity_version == user.identity_version
                    and row.expires_at > utcnow() and row.family_expires_at > utcnow()
                    and _was_replaced(db, session, user))
        repository.event(db, "refresh_reuse", "failure", request_id, user.id, session.id, "replayed")
        repository.revoke_session(db, session, "replay", request_id)
        db.commit()
        if replaced:
            raise SessionReplaced()
        raise AuthError()
    if (not user.is_active or row.identity_version != user.identity_version
            or not _effective_session(db, session, user, request_id)):
        _reject(db, "refresh_rejected", "session_invalid", request_id, user.id, session.id)
    if (row.user_id != user.id
            or row.family_id != session.family_id or row.expires_at <= utcnow()
            or row.family_expires_at <= utcnow()):
        _reject(db, "refresh_rejected", "expired_or_invalid", request_id, user.id, session.id)
    try:
        identity = _load_identity(db, user)
    except AuthError:
        _reject(db, "refresh_rejected", "identity_invalid", request_id, user.id, session.id)
    now = utcnow()
    row.consumed_at = now
    new_value = create_refresh(db, identity, settings, session=session)
    db.flush()
    successor = repository.get_credential(db, token_digest(new_value))
    row.replaced_by_id = successor.id
    session.last_refreshed_at = now
    repository.event(db, "refresh_rotated", "success", request_id, user.id, session.id)
    repository.event(db, "session_refreshed", "success", request_id, user.id, session.id)
    repository.event(db, "refresh_success", "success", request_id, user.id, session.id)
    audit(db, "refresh", request_id, "success", identity)
    db.commit()
    return Identity(identity.user, identity.mr, session.id, identity.staff, identity.zone_grants, identity.doctor), new_value


def logout(db: Session, value: str | None, request_id: str) -> None:
    if value:
        digest = token_digest(value)
        snapshot = repository.get_credential(db, digest)
        if snapshot and snapshot.session_id is None and snapshot.revoked_at is not None:
            # Historical refresh rows revoked during the session migration are
            # intentionally unbound. They cannot identify a session to revoke;
            # treating their replay as an invalid-session failure would create
            # noisy audit events for harmless legacy sign-out retries.
            pass
        elif snapshot:
            # Use the persisted credential only to discover the lock order and
            # candidate owner. Re-read it after User -> Session locks before
            # making any state change, just as refresh rotation does.
            user = repository.lock_user(db, snapshot.user_id)
            session = repository.get_session(db, snapshot.session_id, lock=True)
            row = repository.get_credential(db, digest, lock=True)
            if (not user or not session or not row
                    or row.user_id != snapshot.user_id
                    or row.session_id != snapshot.session_id
                    or session.user_id != snapshot.user_id
                    or session.id != snapshot.session_id):
                # A valid stored credential that no longer resolves to its
                # persisted owner is meaningful unexpected state. Never use a
                # request-supplied identifier to recover or broaden authority.
                repository.event(
                    db, "logout", "failure", request_id,
                    user_id=snapshot.user_id, session_id=snapshot.session_id,
                    reason="invalid_session",
                )
            elif session.status != "REVOKED":
                # Even an expired or previously-consumed refresh credential
                # identifies only its own session. Revoking the session also
                # invalidates every credential in that session's chain.
                transitioned = repository.revoke_session(db, session, "logout", request_id)
                if transitioned:
                    repository.event(
                        db, "logout", "success", request_id,
                        user_id=user.id, session_id=session.id,
                        reason="expired" if session.expires_at <= utcnow() else None,
                    )
    db.commit()


def change_password(db: Session, identity: Identity, current: str, new: str,
                    request_id: str) -> None:
    identity = revalidate_identity(db, identity, lock=True)
    user = identity.user
    if current == new or not verify_password(current, user.password_hash):
        raise AuthError()
    user.password_hash = hash_password(new)
    user.token_version += 1
    repository.revoke_user_sessions(db, user.id, "password_change", request_id)
    repository.event(db, "session_security_changed", "success", request_id, user.id, identity.session_id)
    audit(db, "password_change", request_id, "success", identity)
    from app.services import notification_events
    notification_events.account(db, user.id, "password_changed", f"password:{user.token_version}")
    db.commit()


def token_response(identity: Identity, settings: Settings) -> TokenResponse:
    if identity.session_id is None:
        raise AuthError()
    return TokenResponse(
        access_token=access_token(
            identity.user.id, identity.user.token_version, identity.user.identity_version, settings,
            identity.session_id,
        ),
        expires_in=settings.access_token_minutes * 60,
        user=identity.public(),
    )


def refresh_session(db: Session, value: str) -> RefreshSession:
    row = db.scalar(select(RefreshSession).where(
        RefreshSession.token_hash == token_digest(value),
    ))
    if row is None:
        raise AuthError()
    return row