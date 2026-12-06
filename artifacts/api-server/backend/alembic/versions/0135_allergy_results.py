"""Staged appointment result evidence; no shared-target activation is authorized."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0135_allergy_results"
down_revision = "0134_spotlight_category_merge"
branch_labels = depends_on = None


def upgrade():
    appt = lambda: sa.Column("appointment_id", UUID(), sa.ForeignKey("allergy_appointments.id"), nullable=False)
    actor = lambda: sa.Column("actor_id", UUID(), sa.ForeignKey("users.id"), nullable=False)
    stamp = lambda: sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False)
    role = lambda: sa.Column("actor_role", sa.String(10), nullable=False)
    cipher = lambda: sa.Column("payload_ciphertext", sa.Text(), nullable=False)
    op.create_table("allergy_conducted", appt(), actor(), role(), stamp(), sa.PrimaryKeyConstraint("appointment_id"))
    op.create_table("allergy_result_revisions", appt(), sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("id", UUID(), nullable=False, unique=True), actor(), role(),
        sa.Column("request_id", UUID(), nullable=False), stamp(), cipher(),
        sa.PrimaryKeyConstraint("appointment_id", "revision"),
        sa.UniqueConstraint("actor_id", "request_id", name="uq_allergy_result_request"),
        sa.CheckConstraint("revision > 0", name="ck_allergy_result_revision"),
        sa.CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_allergy_result_cipher"))
    op.create_table("allergy_clinical_reviews", appt(), sa.Column("revision", sa.Integer(), nullable=False),
        actor(), stamp(), sa.PrimaryKeyConstraint("appointment_id", "revision"),
        sa.ForeignKeyConstraint(["appointment_id", "revision"],
                                ["allergy_result_revisions.appointment_id", "allergy_result_revisions.revision"]))
    op.create_table("allergy_reports", sa.Column("id", UUID(), primary_key=True), appt(), actor(),
        sa.Column("request_id", UUID(), nullable=False), stamp(), sa.Column("state", sa.String(10), nullable=False),
        sa.Column("checksum", sa.String(64), nullable=False), sa.Column("size", sa.Integer(), nullable=False), cipher(),
        sa.UniqueConstraint("actor_id", "request_id", name="uq_allergy_report_request"),
        sa.CheckConstraint("state IN ('processing','ready','failed')", name="ck_allergy_report_state"),
        sa.CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_allergy_report_cipher"))
    op.create_index("ix_allergy_reports_appointment_id", "allergy_reports", ["appointment_id"])
    op.execute("""
    CREATE FUNCTION guard_allergy_result_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE a allergy_appointments; r integer;
    BEGIN
      IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'retained allergy evidence'; END IF;
      SELECT * INTO STRICT a FROM allergy_appointments WHERE id=NEW.appointment_id FOR UPDATE;
      IF a.status <> 'confirmed' THEN RAISE EXCEPTION 'confirmed appointment required'; END IF;
      IF NEW.actor_id NOT IN (a.doctor_user_id,a.mr_user_id) THEN RAISE EXCEPTION 'original participant required'; END IF;
      IF TG_TABLE_NAME='allergy_clinical_reviews' THEN
        SELECT max(revision) INTO r FROM allergy_result_revisions WHERE appointment_id=a.id;
        IF NEW.actor_id <> a.doctor_user_id OR NEW.revision <> r THEN RAISE EXCEPTION 'current Doctor review required'; END IF;
      ELSIF NEW.actor_role <> (CASE WHEN NEW.actor_id=a.doctor_user_id THEN 'doctor' ELSE 'mr' END) THEN
        RAISE EXCEPTION 'participant role mismatch';
      END IF;
      RETURN NEW;
    END $$;
    """)
    for table in ("allergy_conducted", "allergy_result_revisions", "allergy_clinical_reviews"):
        op.execute(f"CREATE TRIGGER {table}_guard BEFORE INSERT OR UPDATE OR DELETE ON {table} "
                   "FOR EACH ROW EXECUTE FUNCTION guard_allergy_result_evidence()")
        op.execute(f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} "
                   "FOR EACH STATEMENT EXECUTE FUNCTION inventory_immutable()")
    op.execute("""
    CREATE FUNCTION guard_allergy_report() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE a allergy_appointments;
    BEGIN
      IF TG_OP='DELETE' THEN RAISE EXCEPTION 'retained allergy report'; END IF;
      SELECT * INTO STRICT a FROM allergy_appointments WHERE id=NEW.appointment_id FOR UPDATE;
      IF a.status <> 'confirmed' OR NEW.actor_id NOT IN (a.doctor_user_id,a.mr_user_id) THEN
        RAISE EXCEPTION 'confirmed original participant required';
      END IF;
      IF TG_OP='UPDATE' AND (
        (to_jsonb(NEW)-ARRAY['state','payload_ciphertext']) IS DISTINCT FROM
        (to_jsonb(OLD)-ARRAY['state','payload_ciphertext']) OR OLD.state <> 'processing'
        OR NEW.state NOT IN ('ready','failed')) THEN RAISE EXCEPTION 'invalid report transition'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER allergy_reports_guard BEFORE INSERT OR UPDATE OR DELETE ON allergy_reports
      FOR EACH ROW EXECUTE FUNCTION guard_allergy_report();
    CREATE TRIGGER allergy_reports_no_truncate BEFORE TRUNCATE ON allergy_reports
      FOR EACH STATEMENT EXECUTE FUNCTION inventory_immutable();
    """)


def downgrade():
    raise RuntimeError("Retained patient reports/results cannot be discarded.")
