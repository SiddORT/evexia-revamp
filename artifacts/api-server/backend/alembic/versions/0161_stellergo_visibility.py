"""Template-wide Stellergo visibility, kept outside the immutable saved versions.

Additive only. A template without a row stays visible to All zones.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = "0161_stellergo_visibility"
down_revision = "0160_doctor_custom_symptoms"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "stellergo_template_visibility",
        sa.Column("template_id", pg.UUID(as_uuid=True), primary_key=True),
        sa.Column("mode", sa.String(8), nullable=False),
        sa.Column("zone_ids", pg.JSONB(), nullable=False),
        sa.Column("updated_by", pg.UUID(as_uuid=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("mode IN ('all','zones','hidden')", name="stellergo_visibility_mode"),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(zone_ids) = 'array' "
            "THEN (mode = 'zones') = (jsonb_array_length(zone_ids) > 0) ELSE false END",
            name="stellergo_visibility_zones"),
    )


def downgrade():
    # Dropping saved choices would show restricted or hidden templates to everyone.
    if op.get_bind().scalar(sa.text("SELECT EXISTS (SELECT 1 FROM stellergo_template_visibility)")):
        raise RuntimeError("Saved template visibility must be preserved; downgrade refused.")
    op.drop_table("stellergo_template_visibility")
