"""Read-only bounded reports. Never load credentials or mutate lifecycle history."""
import re

from app.db.models import AuditEvent, AuthSession, MRProfile, User
from app.db.staff_models import StaffProfile
from app.db.role_models import CustomRole
from app.db.doctor_models import DoctorAccount, DoctorDirectory
from app.repositories.report_labels import BROWSER_ACTIONS, RESOURCE_NAMES
from app.repositories.sessions import revocation_reason_projection
from app.services.account_crypto import read, matching_user_ids
from sqlalchemy import String, and_, case, cast, exists, func, literal, or_, select, union


def account_category(kind):
    """Reporting identity, deliberately independent of current login eligibility."""
    if kind in ("mr", "doctor"):
        # Role survives directory deactivation, unlinking and soft deletion.
        return User.system_role == kind
    if kind == "admin":
        staff = exists(select(StaffProfile.id).where(StaffProfile.user_id == User.id))
        return or_(
            and_(User.system_role == "super_admin", User.is_protected_system_admin.is_(True)),
            and_(
                User.system_role.is_(None), User.is_protected_system_admin.is_(False),
                or_(
                    staff,
                    # Username-only credentials identify the Admin portal even
                    # if their staff link is no longer available. A null role
                    # alone (including an unknown actor) is not Admin evidence.
                    and_(User.username_index.is_not(None), User.email_index.is_(None)),
                ),
            ),
        )
    raise ValueError("Unsupported reporting account category")


def eligible():
    # Same eligibility as auth._load_identity; legacy memberships grant nothing.
    mr = exists(select(MRProfile.id).where(
        MRProfile.user_id == User.id, MRProfile.is_active.is_(True),
    ))
    staff = exists(select(StaffProfile.id).where(
        StaffProfile.user_id == User.id, StaffProfile.status == "active", StaffProfile.deleted_at.is_(None),
        StaffProfile.workspace_login_enabled.is_(True),
        or_(StaffProfile.custom_role_id.is_(None), exists(select(CustomRole.id).where(
            CustomRole.id == StaffProfile.custom_role_id))),
    ))
    doctor = exists(select(DoctorAccount.doctor_id).join(
        DoctorDirectory, DoctorDirectory.id == DoctorAccount.doctor_id
    ).where(DoctorAccount.user_id == User.id, DoctorDirectory.status == "active",
            DoctorDirectory.deleted_at.is_(None)))
    return and_(User.is_active.is_(True), or_(
        and_(User.system_role == "super_admin", User.is_protected_system_admin.is_(True)),
        and_(User.system_role == "mr", User.is_protected_system_admin.is_(False), mr),
        and_(User.system_role == "doctor", User.is_protected_system_admin.is_(False),
             User.email_index.is_not(None), User.username_index.is_(None),
             User.password_setup_required.is_(False), doctor),
        and_(User.system_role.is_(None), User.email_index.is_(None), User.username_index.is_not(None),
             User.is_protected_system_admin.is_(False), staff),
    ))


def valid_session(now):
    return and_(
        eligible(), AuthSession.status == "ACTIVE", AuthSession.expires_at > now,
        AuthSession.token_version == User.token_version,
        AuthSession.identity_version == User.identity_version,
    )


def user_columns():
    return [
        User.id.label("user_id"),
        User.username_ciphertext.label("user_username_ciphertext"),
        User.email_ciphertext.label("user_email_ciphertext"),
        User.username_index.label("user_username_index"),
        User.email_index.label("user_email_index"),
        User.system_role.label("role"),
        case(
            (User.is_active.is_(False), "disabled"),
            (eligible(), "enabled"),
            (User.system_role.is_(None), "unmapped"), else_="ineligible",
        ).label("account_state"),
    ]


def public_user(row):
    if row["user_id"] is None:
        return None
    # Identity text is rendered only as text, never as markup.
    username = read(row["user_id"], "username", row["user_username_ciphertext"], row["user_username_index"])
    email = read(row["user_id"], "email", row["user_email_ciphertext"], row["user_email_index"])
    return dict(id=row["user_id"], label=username or email, role=row["role"],
                account_state=row["account_state"])


def session_query(now):
    state = effective_state(now)
    return select(
        AuthSession.id, AuthSession.created_at, AuthSession.last_refreshed_at,
        AuthSession.expires_at, AuthSession.revoked_at, AuthSession.persistent,
        case(
            (AuthSession.status == "REVOKED", revocation_reason_projection()),
            else_=None,
        ).label("revocation_reason"),
        state.label("state"), *user_columns(),
    ).select_from(AuthSession).outerjoin(User, User.id == AuthSession.user_id)


def effective_state(now):
    return case(
        (AuthSession.status == "REVOKED", "REVOKED"),
        (or_(AuthSession.status == "EXPIRED", AuthSession.expires_at <= now), "EXPIRED"),
        (valid_session(now), "ACTIVE"), else_="INVALIDATED",
    )


def public_session(row, current_id):
    fields = ("id", "state", "created_at", "last_refreshed_at", "expires_at",
              "revoked_at", "persistent", "revocation_reason")
    return {**{field: row[field] for field in fields}, "user": public_user(row),
            "is_current": row["id"] == current_id}


def summary(db, now, current_id):
    active = select(func.count(func.distinct(AuthSession.user_id))).select_from(
        AuthSession,
    ).join(User, User.id == AuthSession.user_id).where(valid_session(now)).scalar_subquery()
    total = select(func.count(User.id)).scalar_subquery()
    counts = db.execute(select(total.label("total_users"), active.label("active_users"))).mappings().one()
    current = db.execute(session_query(now).where(AuthSession.id == current_id)).mappings().one()
    return {**dict(counts), "refreshed_at": now, "current_session": public_session(current, current_id)}


def bounded_page(db, query, limit, offset, convert):
    rows = db.execute(query.limit(limit + 1).offset(offset)).mappings().all()
    return {"items": [convert(row) for row in rows[:limit]],
            "limit": limit, "offset": offset, "has_more": len(rows) > limit}


def users(db, limit, offset, q, account_kind=None):
    query = select(*user_columns()).select_from(User)
    if account_kind:
        query = query.where(account_category(account_kind))
    if q:
        query = query.where(User.id.in_(matching_user_ids(db, q)))
    return bounded_page(db, query.order_by(User.created_at.desc(), User.id.desc()),
                        limit, offset, public_user)


def filtered(query, user_column, date_column, user_id, start, end):
    if user_id is not None:
        query = query.where(user_column == user_id)
    if start is not None:
        query = query.where(date_column >= start)
    if end is not None:
        query = query.where(date_column < end)
    return query.order_by(date_column.desc())


def sessions(db, now, current_id, limit, offset, user_id, start, end, q="", state=None, account_kind=None):
    query = filtered(session_query(now), AuthSession.user_id, AuthSession.created_at,
                     user_id, start, end).order_by(AuthSession.id.desc())
    if q:
        query = query.where(or_(
            User.id.in_(matching_user_ids(db, q)),
            and_(AuthSession.id.op("~")(r"^[A-Za-z0-9_-]{1,64}$"),
                 AuthSession.id.icontains(q, autoescape=True)),
        ))
    if state:
        query = query.where(effective_state(now) == state)
    if account_kind:
        query = query.where(account_category(account_kind))
    return bounded_page(db, query, limit, offset, lambda row: public_session(row, current_id))


def safe_literal(value, maximum):
    # Older writers were less strict. Never echo unrestricted legacy strings.
    return value if value and len(value) <= maximum and re.fullmatch(r"[a-z][a-z0-9_]*", value) else None


def safe_ref(value):
    return value if value and len(value) <= 64 and re.fullmatch(r"[A-Za-z0-9._:\-]+", value) else None


def safe_session_ref(value):
    # Use exactly the audit writer's URL-safe opaque session alphabet. Session
    # references are public IDs, not refresh tokens or refresh-family UUIDs.
    return value if value and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value) else None


def public_event(row):
    return dict(
        id=row["id"], user=public_user(row), actor_id=row["actor_id"],
        action=safe_literal(row["action"], 80) or "unavailable",
        outcome=safe_literal(row["outcome"], 16) or "unavailable",
        reason=safe_literal(row["reason"], 40),
        resource_type=safe_literal(row["resource_type"], 60), resource_id=row["resource_id"],
        session_id=safe_session_ref(row["session_id"]), request_id=safe_ref(row["request_id"]),
        created_at=row["created_at"],
    )

def event_text_fields():
    """The safe, event-local projection used by the original search path."""
    def literal(column, maximum, fallback=None):
        return case((and_(func.length(column) <= maximum,
                         column.op("~")(r"^[a-z][a-z0-9_]*$")), column), else_=fallback)

    action = literal(AuditEvent.action, 80, "unavailable")
    outcome = literal(AuditEvent.outcome, 16, "unavailable")
    reason = literal(AuditEvent.reason, 40)
    resource = literal(AuditEvent.resource_type, 60)
    session = case((AuditEvent.session_id.op("~")(r"^[A-Za-z0-9_-]{1,64}$"),
                    AuditEvent.session_id))
    request = case((and_(func.length(AuditEvent.request_id) <= 64,
                        AuditEvent.request_id.op("~")(r"^[A-Za-z0-9._:\-]+$")),
                    AuditEvent.request_id))
    return [
        action, outcome, reason, resource, session, request, cast(AuditEvent.resource_id, String),
        case(BROWSER_ACTIONS, value=action, else_=action),
        case(RESOURCE_NAMES, value=resource, else_=resource),
        case((reason == "browser_reported", "Browser-reported"), else_="Server-recorded"),
    ]
def event_search(q, actor_ids=()):
    # Match the public projection, never hidden/unsafe legacy values. NULL actors
    # remain searchable and are not removed by an inner join.
    fields = [
        case((User.id.is_(None), "Unknown/System")), *event_text_fields(),
    ]
    return or_(User.id.in_(actor_ids), *(field.icontains(q, autoescape=True) for field in fields))

def event_candidates(q, count, user_id, start, end, actor_ids=()):
    """Union each source's top K; their union contains the global top K.

    The indexed projection contains only ASCII-safe fields, none allowing '|'.
    A query without '|' cannot cross a field boundary. Disallowed ASCII
    characters cannot match any raw field at all. Alias comparisons stay in
    SQL to preserve PostgreSQL's case semantics.
    """
    indexed_text = func.lower(func.evexia_activity_text_v1(
        AuditEvent.action, AuditEvent.outcome, AuditEvent.reason, AuditEvent.resource_type,
        AuditEvent.session_id, AuditEvent.request_id, AuditEvent.resource_id,
    ))
    raw = select(AuditEvent.id, AuditEvent.created_at).where(
        indexed_text.contains(func.lower(literal(
            q.replace("/", "//").replace("%", "/%").replace("_", "/_")
        )), escape="/") if not impossible_raw_search(q) else literal(False),
    )
    aliases = [
        and_(literal(label).icontains(q, autoescape=True), column == value)
        for mapping, column in ((BROWSER_ACTIONS, AuditEvent.action),
                                (RESOURCE_NAMES, AuditEvent.resource_type))
        for value, label in mapping.items()
    ]
    # Only these two explicit provenance labels exist; no unrestricted reasons.
    browser = AuditEvent.reason == "browser_reported"
    aliases.extend([
        and_(literal("Browser-reported").icontains(q, autoescape=True), browser),
        and_(literal("Server-recorded").icontains(q, autoescape=True),
             or_(AuditEvent.reason.is_(None), AuditEvent.reason != "browser_reported")),
    ])
    friendly = select(AuditEvent.id, AuditEvent.created_at).where(or_(*aliases))
    actors = select(AuditEvent.id, AuditEvent.created_at).join(
        User, User.id == AuditEvent.actor_id,
    ).where(User.id.in_(actor_ids))
    unknown = select(AuditEvent.id, AuditEvent.created_at).where(
        literal("Unknown/System").icontains(q, autoescape=True),
        ~exists(select(User.id).where(User.id == AuditEvent.actor_id)),
    )
    branches = [
        filtered(branch, AuditEvent.actor_id, AuditEvent.created_at, user_id, start, end)
        .order_by(AuditEvent.id.desc()).limit(count)
        for branch in (raw, friendly, actors, unknown)
    ]
    return union(*branches).subquery()
def events(db, limit, offset, user_id, start, end, q="", account_kind=None):
    query = select(
        AuditEvent.id, AuditEvent.actor_id, AuditEvent.action, AuditEvent.outcome,
        AuditEvent.reason, AuditEvent.resource_type, AuditEvent.resource_id,
        AuditEvent.session_id, AuditEvent.request_id, AuditEvent.created_at, *user_columns(),
    ).select_from(AuditEvent).outerjoin(User, User.id == AuditEvent.actor_id)
    query = filtered(query, AuditEvent.actor_id, AuditEvent.created_at, user_id, start, end)
    if account_kind:
        query = query.where(account_category(account_kind))
    actor_ids = matching_user_ids(db, q) if q else []
    # No extractable trigrams: retain the ordered original path rather than
    # walking an entire GIN index for punctuation or very short searches.
    if q and not account_kind and (re.search(r"[A-Za-z0-9]{3}", q) or impossible_raw_search(q)):
        candidates = event_candidates(q, offset + limit + 1, user_id, start, end, actor_ids)
        query = query.join(candidates, candidates.c.id == AuditEvent.id)
    elif q:
        query = query.where(event_search(q, actor_ids))
    return bounded_page(db, query.order_by(AuditEvent.id.desc()), limit, offset, public_event)

def impossible_raw_search(q):
    # Only rule out ASCII characters: PostgreSQL owns Unicode case semantics.
    return any(ord(char) < 128 and not re.fullmatch(r"[A-Za-z0-9_.:\-]", char) for char in q)
