"""Add doctor_follow_ups table for Doctor portal follow-up scheduling."""
from alembic import op

revision = "0144_doctor_follow_ups"
down_revision = "0143_spotlight_deletions_source_merge"
branch_labels = depends_on = None


def upgrade():
    op.execute("""
    CREATE TABLE doctor_follow_ups (
      id uuid PRIMARY KEY,
      request_id uuid NOT NULL,
      creator_id uuid NOT NULL REFERENCES users(id),
      doctor_id uuid NOT NULL REFERENCES doctor_directory(id),
      patient_id uuid NOT NULL REFERENCES patient_directory(id),
      followup_date date NOT NULL,
      followup_time varchar(5) NOT NULL,
      mode varchar(24) NOT NULL,
      followup_type varchar(24) NOT NULL,
      dosage varchar(8),
      notes_ciphertext text,
      status varchar(16) NOT NULL DEFAULT 'Scheduled',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT uq_doctor_followup_request UNIQUE (creator_id, request_id),
      CONSTRAINT ck_doctor_followup_time CHECK (followup_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
      CONSTRAINT ck_doctor_followup_mode CHECK (mode IN ('Call','Physical Checkup')),
      CONSTRAINT ck_doctor_followup_type CHECK (followup_type IN ('Normal','Allergy Test','Dosage')),
      CONSTRAINT ck_doctor_followup_dosage CHECK (
        dosage IS NULL OR dosage IN ('PD','DD','B1','B2','B3','B4','B5','B6','B7','B8')
      ),
      CONSTRAINT ck_doctor_followup_notes_cipher CHECK (
        notes_ciphertext IS NULL OR notes_ciphertext LIKE 'v1:%'
      ),
      CONSTRAINT ck_doctor_followup_status CHECK (status IN ('Scheduled','Completed','Cancelled'))
    );
    CREATE INDEX ix_doctor_followup_list
      ON doctor_follow_ups (doctor_id, followup_date, followup_time, id);
    CREATE INDEX ix_doctor_followup_patient
      ON doctor_follow_ups (doctor_id, patient_id, followup_date, id);
    """)


def downgrade():
    op.execute("DROP TABLE IF EXISTS doctor_follow_ups;")
