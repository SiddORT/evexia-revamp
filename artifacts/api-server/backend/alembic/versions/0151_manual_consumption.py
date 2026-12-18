"""Add immutable inventory_manual_consumptions table for manual allergen consumption."""
from alembic import op
import sqlalchemy as sa

revision = "0151_manual_consumption"
down_revision = "0150_allergen_remark"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "inventory_manual_consumptions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("product_id", sa.Uuid(), sa.ForeignKey("allergen_products.id"), nullable=False),
        sa.Column("lot_id", sa.Uuid(), sa.ForeignKey("inventory_lots.id"), nullable=False),
        sa.Column("location_id", sa.Uuid(), sa.ForeignKey("storage_locations.id"), nullable=True),
        sa.Column("order_id", sa.Uuid(), sa.ForeignKey("immunotherapy_orders.id"), nullable=True),
        sa.Column("quantity", sa.Numeric(), nullable=False),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("event_id", sa.Uuid(), sa.ForeignKey("audit_events.id"), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload_ciphertext", sa.Text(), nullable=False),
        sa.CheckConstraint(
            "quantity > 0 AND quantity <= 1000000 AND quantity = round(quantity,2)",
            name="ck_manual_consumption_quantity",
        ),
    )
    op.create_index("ix_inventory_manual_consumptions_product_id", "inventory_manual_consumptions", ["product_id"])
    op.create_index("ix_inventory_manual_consumptions_lot_id", "inventory_manual_consumptions", ["lot_id"])
    op.create_index("ix_inventory_manual_consumptions_order_id", "inventory_manual_consumptions", ["order_id"])
    op.create_index("ix_inventory_manual_consumptions_created_at", "inventory_manual_consumptions", ["created_at"])


def downgrade():
    raise RuntimeError("Saved manual consumption records require a reviewed preservation plan; downgrade refused.")
