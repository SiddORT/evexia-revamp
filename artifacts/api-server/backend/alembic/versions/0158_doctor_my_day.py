"""Add the Missed follow-up status and Doctor-owned patient engagement dates."""
from alembic import op

revision = "0158_doctor_my_day"
down_revision = "0157_best_practice_publication"
branch_labels = depends_on = None


def upgrade():
    op.execute("""
    ALTER TABLE doctor_follow_ups DROP CONSTRAINT ck_doctor_followup_status;
    ALTER TABLE doctor_follow_ups ADD CONSTRAINT ck_doctor_followup_status
      CHECK (status IN ('Scheduled','Completed','Cancelled','Missed'));
    CREATE TABLE doctor_patient_engagement (
      doctor_id uuid NOT NULL REFERENCES doctor_directory(id),
      patient_id uuid NOT NULL REFERENCES patient_directory(id),
      last_response_date date,
      next_dose_date date,
      not_responding_at timestamptz,
      version integer NOT NULL DEFAULT 1,
      updated_by uuid NOT NULL REFERENCES users(id),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (doctor_id, patient_id),
      CONSTRAINT ck_doctor_engagement_version CHECK (version >= 1),
      CONSTRAINT ck_doctor_engagement_not_responding
        CHECK (not_responding_at IS NULL OR last_response_date IS NOT NULL)
    );
    """)


def downgrade():
    # Fails rather than rewriting saved Missed history.
    op.execute("""
    DROP TABLE IF EXISTS doctor_patient_engagement;
    ALTER TABLE doctor_follow_ups DROP CONSTRAINT ck_doctor_followup_status;
    ALTER TABLE doctor_follow_ups ADD CONSTRAINT ck_doctor_followup_status
      CHECK (status IN ('Scheduled','Completed','Cancelled'));
    """)
