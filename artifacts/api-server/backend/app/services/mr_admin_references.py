"""Only the protected system Admin is a reporting-account target."""
from sqlalchemy import select, text
from app.db.models import User

REVISION = "0136_mr_reporting_admin"

# These reviewed consent-only successors leave MR reporting storage unchanged.
# Do not admit arbitrary future heads or the separate Admin-reporting branch.
READ_ONLY_PREDECESSOR_REVISIONS = (
    {"0135_allergy_results"},
    {"0135_allergy_results", "0135_testimonial_consent"},
    {"0136_allergy_consent_merge"},
    {"0140_doctor_episodes"},
)


def ready(db, *, allow_predecessor=False):
    """Successor-only probe; never require this column on predecessor readiness."""
    from app.services.mrs import MRError
    column = db.scalar(text("""
        SELECT EXISTS(SELECT 1 FROM pg_attribute
          WHERE attrelid=to_regclass('mr_directory') AND attname='reportingAdminId'
            AND NOT attisdropped AND atttypid='uuid'::regtype)
    """))
    constraints = dict(db.execute(text("""
        SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid=to_regclass('mr_directory')
          AND convalidated AND conname IN
          ('ck_mr_manager_kind','ck_mr_manager_snapshot','fk_mr_reporting_admin')
    """)).all())
    guard = db.scalar(text("""
        SELECT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
          WHERE t.tgrelid=to_regclass('mr_directory')
            AND t.tgname='mr_reporting_admin_guard' AND t.tgenabled IN ('O','A')
            AND NOT t.tgisinternal AND p.proname='mr_reporting_admin_guard')
    """))
    valid_shape = (
        len(constraints) == 3
        and "num_nonnulls" in constraints.get("ck_mr_manager_kind", "")
        and all("reportingAdminId" in constraints.get(key, "") for key in
                ("ck_mr_manager_kind", "ck_mr_manager_snapshot", "fk_mr_reporting_admin"))
        and "REFERENCES users(id)" in constraints.get("fk_mr_reporting_admin", "")
    )
    if allow_predecessor and not column and not guard and "fk_mr_reporting_admin" not in constraints:
        # Only reviewed predecessors may omit Admin reporting. A wrong-type
        # or partially installed column must not be mistaken for absence.
        absent = db.scalar(text("""
            SELECT NOT EXISTS(SELECT 1 FROM pg_attribute
              WHERE attrelid=to_regclass('mr_directory') AND attname='reportingAdminId'
                AND NOT attisdropped)
        """))
        revisions = set(db.scalars(text("SELECT version_num FROM alembic_version")))
        normalized = {
            name: "".join(char for char in definition.lower() if not char.isspace() and char not in '()"')
            for name, definition in constraints.items()
        }
        old_constraints = normalized == {
            "ck_mr_manager_kind": "checkreportingmanageridisnullorreportingstaffidisnull",
            "ck_mr_manager_snapshot": "checkreportingmanageridisnull=reporting_manager_name_ciphertextisnull",
        }
        if absent and revisions in READ_ONLY_PREDECESSOR_REVISIONS and old_constraints:
            return False
    if not column or not valid_shape or not guard:
        raise MRError("MR reporting schema is not active. Preserve your draft; an approved schema application is required.",
                      503, "mr_reporting_schema")
    db.execute(text('SELECT "reportingAdminId" FROM mr_directory LIMIT 0'))
    return True


def target(db, account_id, *, lock=False):
    statement = select(User).where(
        User.id == account_id, User.is_protected_system_admin.is_(True),
        User.system_role == "super_admin", User.is_active.is_(True)
    ).execution_options(populate_existing=True)
    with db.no_autoflush:
        return db.scalar(statement.with_for_update(read=True) if lock else statement)


def saved_label(account_id):
    # No invented personal name, email/login, password or credential metadata.
    return f"Super Admin · Account ID: {account_id}"


def choices(db, actor, edited_id, selected_id, query, limit):
    from app.services import mrs
    def work():
        mrs.authorize(db, actor, action="edit" if edited_id else "add", lock=False)
        if edited_id:
            mrs.find(db, edited_id)
        ids = list(db.scalars(select(User.id).where(
            User.is_protected_system_admin.is_(True), User.system_role == "super_admin",
            User.is_active.is_(True)).limit(1)))
        rows = [dict(id=key, name=saved_label(key), status="active", deleted=False) for key in ids]
        selected = next((row for row in rows if row["id"] == selected_id), None)
        visible = [row for row in rows if query.strip().lower() in row["name"].lower()]
        db.commit()
        return dict(items=visible, selected=selected, selectedEligible=selected is not None,
                    total=len(visible), limit=limit, offset=0, nextCursor=None, partial=False)
    return mrs.transaction(db, work)
