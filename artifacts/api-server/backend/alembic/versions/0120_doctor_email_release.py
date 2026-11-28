"""Prepared only: immutable evidence for explicitly confirmed deleted Staff emails."""
from alembic import op
import sqlalchemy as sa

revision = "0120_doctor_email_release"
down_revision = "0118_patient_doctor_mapping"
branch_labels = depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout='5s'")
    op.create_table("doctor_staff_email_releases",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("identifier_index", sa.String(64), nullable=False, unique=True),
        sa.Column("staff_id", sa.Uuid(), sa.ForeignKey("staff_profiles.id"), nullable=False),
        sa.Column("former_user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("doctor_id", sa.Uuid(), sa.ForeignKey("doctor_directory.id"), nullable=False),
        sa.Column("new_user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("evidence_ciphertext", sa.Text(), nullable=False),
        sa.CheckConstraint("identifier_index ~ '^[0-9a-f]{64}$' AND evidence_ciphertext LIKE 'v1:%'",
                           name="ck_doctor_release_encrypted"),
        sa.CheckConstraint("former_user_id <> new_user_id AND actor_id <> former_user_id AND actor_id <> new_user_id",
                           name="ck_doctor_release_distinct"))
    op.create_index("ix_doctor_release_former", "doctor_staff_email_releases", ["former_user_id"])
    op.execute("""
      CREATE TRIGGER doctor_release_immutable BEFORE UPDATE OR DELETE ON doctor_staff_email_releases
        FOR EACH ROW EXECUTE FUNCTION inventory_immutable();
      CREATE TRIGGER doctor_release_no_truncate BEFORE TRUNCATE ON doctor_staff_email_releases
        FOR EACH STATEMENT EXECUTE FUNCTION inventory_immutable();

      CREATE FUNCTION guard_released_staff() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (SELECT 1 FROM doctor_staff_email_releases WHERE staff_id=OLD.id)
           AND (NEW.deleted_at IS DISTINCT FROM OLD.deleted_at OR NEW.deleted_at IS NULL
                OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.id IS DISTINCT FROM OLD.id
                OR NEW.email_index IS DISTINCT FROM OLD.email_index
                OR NEW.email_ciphertext IS DISTINCT FROM OLD.email_ciphertext
                OR NEW.employee_code IS DISTINCT FROM OLD.employee_code) THEN
          RAISE EXCEPTION 'Released Staff history cannot be restored or reassigned';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER released_staff_retention BEFORE UPDATE ON staff_profiles
        FOR EACH ROW EXECUTE FUNCTION guard_released_staff();
      CREATE FUNCTION guard_released_staff_user() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (SELECT 1 FROM doctor_staff_email_releases WHERE former_user_id=OLD.id)
           AND (NEW.is_active OR NEW.email_index IS NOT NULL OR NEW.system_role IS NOT NULL
                OR NEW.is_protected_system_admin OR NEW.username IS DISTINCT FROM OLD.username
                OR NEW.username_index IS DISTINCT FROM OLD.username_index
                OR NEW.identity_version < OLD.identity_version OR NEW.token_version < OLD.token_version) THEN
          RAISE EXCEPTION 'Released former Staff account must remain disabled';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER released_staff_user BEFORE UPDATE ON users
        FOR EACH ROW EXECUTE FUNCTION guard_released_staff_user();
      CREATE FUNCTION guard_released_staff_alias() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM pg_advisory_xact_lock(73182451);
        IF EXISTS (SELECT 1 FROM doctor_staff_email_releases WHERE identifier_index=NEW.identifier_index) THEN
          RAISE EXCEPTION 'Released email cannot be a Staff login alias';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER released_staff_alias BEFORE INSERT OR UPDATE ON staff_login_identifiers
        FOR EACH ROW EXECUTE FUNCTION guard_released_staff_alias();

      CREATE FUNCTION verify_doctor_email_release() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM users a WHERE a.id=NEW.actor_id
                        AND a.is_protected_system_admin AND a.system_role='super_admin' AND a.is_active)
           OR NOT EXISTS (SELECT 1 FROM staff_profiles s JOIN users u ON u.id=s.user_id
                WHERE s.id=NEW.staff_id AND u.id=NEW.former_user_id AND s.deleted_at IS NOT NULL
                  AND NOT u.is_active AND u.email_index IS NULL AND u.system_role IS NULL
                  AND NOT u.is_protected_system_admin)
           OR NOT EXISTS (SELECT 1 FROM doctor_accounts d JOIN users u ON u.id=d.user_id
                JOIN account_identifier_reservations r ON r.user_id=u.id
                WHERE d.doctor_id=NEW.doctor_id AND d.user_id=NEW.new_user_id
                  AND u.system_role='doctor' AND u.email_index=NEW.identifier_index
                  AND r.identifier_index=NEW.identifier_index AND r.field='email')
           OR EXISTS (SELECT 1 FROM staff_login_identifiers WHERE identifier_index=NEW.identifier_index)
        THEN RAISE EXCEPTION 'Incomplete deleted Staff email release'; END IF;
        RETURN NULL;
      END $$;
      CREATE CONSTRAINT TRIGGER doctor_release_complete AFTER INSERT ON doctor_staff_email_releases
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_doctor_email_release();
    """)


def downgrade():
    raise RuntimeError("Email ownership evidence cannot be discarded; reviewed forward recovery is required.")
