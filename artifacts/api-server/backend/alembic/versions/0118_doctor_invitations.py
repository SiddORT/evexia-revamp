"""Explicit Doctor accounts, eligibility invalidation and a separate invitation template.

Prepared only. No existing Doctor is provisioned by this migration.
"""
import uuid
from alembic import op
import sqlalchemy as sa

revision = "0118_doctor_invitations"
down_revision = "0116_achievement_history"
branch_labels = depends_on = None

TEMPLATE_ID = "e7e80000-0000-4000-8000-000000000005"
EVENTS = (
    ("e7e80000-0000-4000-8000-000000000001", "password_recovery"),
    ("e7e80000-0000-4000-8000-000000000002", "account_invitation"),
    ("e7e80000-0000-4000-8000-000000000003", "mr_invitation"),
    ("e7e80000-0000-4000-8000-000000000004", "mr_immunotherapy_placed"),
    (TEMPLATE_ID, "doctor_invitation"),
)


def upgrade():
    op.execute("SET LOCAL lock_timeout='5s'")
    op.drop_constraint("ck_users_system_role", "users")
    op.create_check_constraint("ck_users_system_role", "users",
        "system_role IS NULL OR system_role IN ('super_admin','mr','doctor')")
    op.create_table("doctor_accounts",
        sa.Column("doctor_id", sa.Uuid(), sa.ForeignKey("doctor_directory.id"), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False, unique=True))
    op.execute("""
      CREATE FUNCTION guard_doctor_account() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP <> 'INSERT' THEN
          RAISE EXCEPTION 'Doctor account ownership is immutable';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM users WHERE id=NEW.user_id AND system_role='doctor'
                       AND NOT is_protected_system_admin AND email_index IS NOT NULL
                       AND username_index IS NULL)
           OR EXISTS (SELECT 1 FROM mr_profiles WHERE user_id=NEW.user_id)
           OR EXISTS (SELECT 1 FROM staff_profiles WHERE user_id=NEW.user_id) THEN
          RAISE EXCEPTION 'Doctor-only account required';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER doctor_account_ownership BEFORE INSERT OR UPDATE OR DELETE ON doctor_accounts
        FOR EACH ROW EXECUTE FUNCTION guard_doctor_account();
      CREATE TRIGGER doctor_account_no_truncate BEFORE TRUNCATE ON doctor_accounts
        FOR EACH STATEMENT EXECUTE FUNCTION inventory_immutable();

      CREATE FUNCTION guard_doctor_user() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (SELECT 1 FROM doctor_accounts WHERE user_id=NEW.id)
           AND (NEW.system_role IS DISTINCT FROM 'doctor' OR NEW.is_protected_system_admin
                OR NEW.email_index IS NULL OR NEW.username_index IS NOT NULL) THEN
          RAISE EXCEPTION 'Linked Doctor identity cannot be converted';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER doctor_user_identity BEFORE UPDATE ON users
        FOR EACH ROW EXECUTE FUNCTION guard_doctor_user();

      CREATE FUNCTION invalidate_doctor_identity() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE owner uuid;
      BEGIN
        IF NEW.email_ciphertext IS NOT DISTINCT FROM OLD.email_ciphertext
           AND NEW.status IS NOT DISTINCT FROM OLD.status
           AND NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at THEN RETURN NEW; END IF;
        SELECT user_id INTO owner FROM doctor_accounts WHERE doctor_id=OLD.id;
        IF owner IS NULL THEN RETURN NEW; END IF;
        UPDATE users SET token_version=token_version+1, identity_version=identity_version+1,
          password_setup_required=CASE WHEN NEW.email_ciphertext IS DISTINCT FROM OLD.email_ciphertext
                                      THEN true ELSE password_setup_required END
          WHERE id=owner;
        INSERT INTO audit_events(id,actor_id,action,resource_type,resource_id,session_id,reason,outcome)
          SELECT gen_random_uuid(),owner,'session_revoked','user',owner,id,'identity_change','success'
          FROM auth_sessions WHERE user_id=owner AND status <> 'REVOKED';
        UPDATE auth_sessions SET status='REVOKED',revoked_at=clock_timestamp()
          WHERE user_id=owner AND status <> 'REVOKED';
        UPDATE refresh_sessions SET revoked_at=clock_timestamp()
          WHERE user_id=owner AND revoked_at IS NULL;
        RETURN NEW;
      END $$;
      CREATE TRIGGER doctor_identity_invalidation AFTER UPDATE ON doctor_directory
        FOR EACH ROW EXECUTE FUNCTION invalidate_doctor_identity();
    """)
    op.drop_constraint("ck_email_attempt_portal", "email_attempts")
    op.create_check_constraint("ck_email_attempt_portal", "email_attempts",
                               "portal IN ('admin','mr','doctor')")
    op.drop_constraint("ck_email_template_assignment", "email_templates")
    op.drop_constraint("ck_email_template_provenance", "email_templates")
    ids = ",".join("'" + id + "'" for id, _ in EVENTS)
    assignments = " OR ".join(
        f"(id='{id}' AND event_key IS NOT NULL AND event_key='{event}')" for id, event in EVENTS)
    op.create_check_constraint("ck_email_template_assignment", "email_templates",
        assignments + f" OR (id NOT IN ({ids}) AND event_key IS NULL)")
    op.create_check_constraint("ck_email_template_provenance", "email_templates",
        f"(provenance='migration_seed' AND id IN ({ids}) AND created_by IS NULL) OR "
        "(provenance='administrator' AND created_by IS NOT NULL)")
    name, suffix = "Invite Doctor to portal", 0
    while op.get_bind().scalar(sa.text(
            "SELECT 1 FROM email_templates WHERE lower(name)=lower(:name)"), {"name": name}):
        suffix += 1
        name = f"Invite Doctor to portal (required {suffix})"
    values = dict(id=uuid.UUID(TEMPLATE_ID), name=name,
        description="Explicit invitation for a saved Doctor. No clinical or financial access is granted.",
        subject="Your EVEXIA {{portal_name}} invitation",
        html='<div><h1>Doctor portal invitation</h1><p>Hello {{recipient_name}},</p>'
             '<p>You are invited to the {{portal_name}}. Sign in with {{login_id}}.</p>'
             '<p><a href="{{reset_url}}">Set password</a></p>'
             '<p>This one-use link expires in {{expiry_minutes}} minutes.</p>'
             '<p>Fallback link: <a href="{{reset_url}}">{{reset_url}}</a></p>'
             '<p>Account setup does not enable live clinical, ordering or financial services.</p>'
             '<p>If unexpected, ignore this message.</p><p>{{company_name}}</p></div>',
        text="Hello {{recipient_name}},\nYou are invited to the {{portal_name}}.\n"
             "Sign in with {{login_id}}.\nSet password: {{reset_url}}\n"
             "This one-use link expires in {{expiry_minutes}} minutes.\n"
             "Account setup does not enable live clinical, ordering or financial services.\n"
             "If unexpected, ignore this message.\n{{company_name}}",
        event_key="doctor_invitation", version=1, provenance="migration_seed")
    table = sa.table("email_templates", *(sa.column(k, sa.Uuid() if k == "id"
        else sa.Integer() if k == "version" else sa.Text()) for k in values))
    op.bulk_insert(table, [values])


def downgrade():
    raise RuntimeError("Doctor identity and invitation history require reviewed recovery; downgrade refused.")
