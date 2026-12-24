"""On/off state for library email templates and the allergen expiry digest.

Additive: every existing template keeps sending, and no wording, recipient or
delivery history changes. Order-event templates already store their own state.
"""
from alembic import op
import sqlalchemy as sa

revision = "0163_template_toggles"
down_revision = "0162_notification_events"
branch_labels = depends_on = None


def upgrade():
    op.add_column("email_templates",
                  sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("inventory_expiry_templates",
                  sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("inventory_expiry_templates",
                  sa.Column("version", sa.Integer(), nullable=False, server_default=sa.text("1")))


def downgrade():
    raise RuntimeError("Switched-off messages must not silently start sending again.")
