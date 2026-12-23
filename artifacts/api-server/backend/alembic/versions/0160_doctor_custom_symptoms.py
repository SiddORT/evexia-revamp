"""Add per-doctor custom symptoms vocabulary table for clinical episode entry."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0160_doctor_custom_symptoms"
down_revision = "0159_readable_it_document_folders"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "doctor_custom_symptoms",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("doctor_id", UUID, sa.ForeignKey("doctor_directory.id"), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column(
            "normalized_name",
            sa.String(200),
            sa.Computed("lower(btrim(regexp_replace(name, '\\s+', ' ', 'g')))", persisted=True),
            nullable=False,
        ),
        sa.Column("created_by", UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("doctor_id", "normalized_name", name="uq_doctor_custom_symptoms_doctor_name"),
        sa.CheckConstraint("length(btrim(name)) BETWEEN 1 AND 200", name="ck_doctor_custom_symptoms_name"),
    )
    op.create_index("ix_doctor_custom_symptoms_doctor_id", "doctor_custom_symptoms", ["doctor_id", "id"])


def downgrade():
    op.drop_index("ix_doctor_custom_symptoms_doctor_id", table_name="doctor_custom_symptoms")
    op.drop_table("doctor_custom_symptoms")
