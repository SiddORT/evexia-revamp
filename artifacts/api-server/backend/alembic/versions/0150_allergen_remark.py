"""Add nullable remark column to allergen_products without backfilling existing rows.

Allows Dilution materials (and allergens) to store an optional remark separately
from the canonical concentration field.
"""
from alembic import op
import sqlalchemy as sa

revision = "0150_allergen_remark"
down_revision = "0149_vendor_split_address"
branch_labels = depends_on = None


def upgrade():
    op.add_column("allergen_products", sa.Column("remark", sa.String(500), nullable=True))
    op.create_check_constraint(
        "ck_allergen_remark",
        "allergen_products",
        "remark IS NULL OR (length(remark) BETWEEN 1 AND 500 AND remark = btrim(remark))",
    )


def downgrade():
    raise RuntimeError("Saved allergen remarks require a reviewed preservation plan; downgrade refused.")
