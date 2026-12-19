"""Allow multiple immutable combination pricing revisions on the same effective date.

Revision versions (uq_it_combination_version) remain strictly monotonic and
all consumers already break same-date ties by version DESC.
"""
from alembic import op

revision = "0154_pricing_same_date_revisions"
down_revision = "0153_adjustment_consumption_edits"
branch_labels = depends_on = None


def upgrade():
    op.execute("ALTER TABLE it_combination_tariffs DROP CONSTRAINT IF EXISTS uq_it_combination_date")


def downgrade():
    op.create_unique_constraint(
        "uq_it_combination_date",
        "it_combination_tariffs",
        ["category_id", "dosage", "member_key", "effective_from"],
    )
