"""Allow 'detailed' invoiceType on doctor_directory and widen column to varchar(16)."""
from alembic import op

revision = "0145_doctor_invoice_detailed"
down_revision = "0144_doctor_follow_ups"
branch_labels = depends_on = None


def upgrade():
    op.execute("""
    ALTER TABLE doctor_directory
      DROP CONSTRAINT ck_doctor_invoice,
      ALTER COLUMN "invoiceType" TYPE varchar(16),
      ADD CONSTRAINT ck_doctor_invoice CHECK ("invoiceType" IN ('normal','gst','detailed'));
    """)


def downgrade():
    op.execute("""
    ALTER TABLE doctor_directory
      DROP CONSTRAINT ck_doctor_invoice,
      ALTER COLUMN "invoiceType" TYPE varchar(6),
      ADD CONSTRAINT ck_doctor_invoice CHECK ("invoiceType" IN ('normal','gst'));
    """)
