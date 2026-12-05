"""DDL-free source join; does not activate either staged feature in development.

Keep both existing migration histories intact. The development contract remains
the activation boundary; this join only resolves the merged source graph.
"""
revision = "0134_spotlight_category_merge"
down_revision = ("0133_doctor_spotlight", "0133_product_category_tags")
branch_labels = depends_on = None


def upgrade():
    pass


def downgrade():
    pass
