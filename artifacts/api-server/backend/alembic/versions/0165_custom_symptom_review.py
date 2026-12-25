"""Admin decisions on doctor-entered custom symptom names."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0165_custom_symptom_review"
down_revision = "0164_talk_to_data"
branch_labels = depends_on = None


def upgrade():
    # One decision per normalized name. A name without a row is waiting, so
    # custom symptoms saved before this revision need no backfill.
    op.create_table(
        "custom_symptom_decisions",
        sa.Column("normalized_name", sa.String(200), primary_key=True),
        sa.Column("decision", sa.String(8), nullable=False),
        sa.Column("decided_by", UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("decision IN ('approved','declined')", name="ck_custom_symptom_decisions_decision"),
    )


def downgrade():
    op.drop_table("custom_symptom_decisions")
