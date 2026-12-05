"""Shared category tags. Prepared only; no runtime activation is authorized.

This descendant includes staged ancestor migrations. Applying it requires a
separate review/approval of that ancestry; do not change the startup target.
Existing and imported categories need no backfill: no assignments means no tags.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = "0133_product_category_tags"
down_revision = "0132_stellergo_library"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "product_category_tags",
        sa.Column("id", pg.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("normalized_key", sa.String(240), nullable=False),
        sa.UniqueConstraint("normalized_key"),
        sa.CheckConstraint("length(name) BETWEEN 1 AND 80 AND name = btrim(name)", name="ck_category_tag_name"),
        sa.CheckConstraint("length(normalized_key) BETWEEN 1 AND 240", name="ck_category_tag_key"),
    )
    op.create_table(
        "product_category_tag_assignments",
        sa.Column("category_id", pg.UUID(as_uuid=True), sa.ForeignKey("product_categories.id"), primary_key=True),
        sa.Column("tag_id", pg.UUID(as_uuid=True), sa.ForeignKey("product_category_tags.id"), primary_key=True),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name="ck_category_tag_position"),
    )
    op.create_index("uq_category_tag_position", "product_category_tag_assignments", ["category_id", "position"], unique=True)


def downgrade():
    op.drop_table("product_category_tag_assignments")
    op.drop_table("product_category_tags")
