"""Allow the requested MR to reject a pending Allergy Test appointment."""
import sqlalchemy as sa
from alembic import op

revision = "0155_allergy_appointment_rejection"
down_revision = "0154_pricing_same_date_revisions"
branch_labels = depends_on = None


def upgrade():
    op.add_column("allergy_appointments", sa.Column("rejected_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=True))
    op.add_column("allergy_appointments", sa.Column("rejected_at", sa.DateTime(timezone=True), nullable=True))
    op.drop_constraint("ck_allergy_status", "allergy_appointments", type_="check")
    op.drop_constraint("ck_allergy_transition", "allergy_appointments", type_="check")
    op.create_check_constraint(
        "ck_allergy_status",
        "allergy_appointments",
        "status IN ('pending','confirmed','rejected')",
    )
    op.create_check_constraint(
        "ck_allergy_transition",
        "allergy_appointments",
        "(status='pending' AND version=1 AND confirmed_by IS NULL AND confirmed_at IS NULL AND rejected_by IS NULL AND rejected_at IS NULL) OR "
        "(status='confirmed' AND version=2 AND confirmed_by=mr_user_id AND confirmed_at IS NOT NULL AND rejected_by IS NULL AND rejected_at IS NULL) OR "
        "(status='rejected' AND version=2 AND rejected_by=mr_user_id AND rejected_at IS NOT NULL AND confirmed_by IS NULL AND confirmed_at IS NULL)",
    )
    op.execute("""
      CREATE OR REPLACE FUNCTION guard_allergy_appointment() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Appointments are retained'; END IF;
        IF ROW(NEW.id,NEW.request_id,NEW.doctor_id,NEW.patient_id,NEW.mr_id,
               NEW.doctor_user_id,NEW.mr_user_id,NEW.scheduled_at,NEW.created_by,
               NEW.created_at,NEW.payload_ciphertext)
           IS DISTINCT FROM
           ROW(OLD.id,OLD.request_id,OLD.doctor_id,OLD.patient_id,OLD.mr_id,
               OLD.doctor_user_id,OLD.mr_user_id,OLD.scheduled_at,OLD.created_by,
               OLD.created_at,OLD.payload_ciphertext)
           OR OLD.status <> 'pending'
           OR NEW.version <> OLD.version+1 THEN
          RAISE EXCEPTION 'Only a pending appointment can be confirmed or rejected once';
        END IF;
        IF NEW.status = 'confirmed' THEN
          IF NEW.confirmed_by <> OLD.mr_user_id OR NEW.confirmed_at IS NULL
             OR NEW.rejected_by IS NOT NULL OR NEW.rejected_at IS NOT NULL
             OR NEW.scheduled_at <= clock_timestamp() THEN
            RAISE EXCEPTION 'Only a future pending appointment can be confirmed once';
          END IF;
        ELSIF NEW.status = 'rejected' THEN
          IF NEW.rejected_by <> OLD.mr_user_id OR NEW.rejected_at IS NULL
             OR NEW.confirmed_by IS NOT NULL OR NEW.confirmed_at IS NOT NULL THEN
            RAISE EXCEPTION 'Only a pending appointment can be rejected once by the requested MR';
          END IF;
        ELSE
          RAISE EXCEPTION 'Only a pending appointment can be confirmed or rejected once';
        END IF;
        RETURN NEW;
      END $$;
    """)


def downgrade():
    op.execute("""
      CREATE OR REPLACE FUNCTION guard_allergy_appointment() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Appointments are retained'; END IF;
        IF ROW(NEW.id,NEW.request_id,NEW.doctor_id,NEW.patient_id,NEW.mr_id,
               NEW.doctor_user_id,NEW.mr_user_id,NEW.scheduled_at,NEW.created_by,
               NEW.created_at,NEW.payload_ciphertext)
           IS DISTINCT FROM
           ROW(OLD.id,OLD.request_id,OLD.doctor_id,OLD.patient_id,OLD.mr_id,
               OLD.doctor_user_id,OLD.mr_user_id,OLD.scheduled_at,OLD.created_by,
               OLD.created_at,OLD.payload_ciphertext)
           OR OLD.status <> 'pending' OR NEW.status <> 'confirmed'
           OR NEW.version <> OLD.version+1 OR NEW.confirmed_by <> OLD.mr_user_id
           OR NEW.scheduled_at <= clock_timestamp() THEN
          RAISE EXCEPTION 'Only a future pending appointment can be confirmed once';
        END IF;
        RETURN NEW;
      END $$;
    """)
    op.drop_constraint("ck_allergy_transition", "allergy_appointments", type_="check")
    op.drop_constraint("ck_allergy_status", "allergy_appointments", type_="check")
    op.create_check_constraint(
        "ck_allergy_status",
        "allergy_appointments",
        "status IN ('pending','confirmed')",
    )
    op.create_check_constraint(
        "ck_allergy_transition",
        "allergy_appointments",
        "(status='pending' AND version=1 AND confirmed_by IS NULL AND confirmed_at IS NULL) OR "
        "(status='confirmed' AND version=2 AND confirmed_by=mr_user_id AND confirmed_at IS NOT NULL)",
    )
    op.drop_column("allergy_appointments", "rejected_at")
    op.drop_column("allergy_appointments", "rejected_by")
