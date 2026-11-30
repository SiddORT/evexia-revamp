"""Prepared order exceptions; no saved role is rewritten or automatically granted."""
from alembic import op
import sqlalchemy as sa

revision = "0124_order_correction_grants"
down_revision = "0126_it_bottle_labels"
branch_labels = depends_on = None

# Frozen contract, deliberately independent of the evolving runtime catalogue.
CRUD = ("view", "add", "edit", "delete", "import", "export")
PROCUREMENT = ("view", "add", "edit", "delete", "export", "print", "history", "activity", "analytics")
RESOURCES = {
    "headquarter": CRUD, "zone": CRUD, "mr": CRUD, "patient": CRUD, "doctor": CRUD,
    "product_category": CRUD, "location": CRUD, "courier": CRUD, "language": CRUD,
    "designation": CRUD, "allergen": CRUD, "product": CRUD, "vendor": CRUD,
    "sales_target": CRUD, "opening_balance": CRUD,
    "hsn": ("view", "add", "edit"),
    "opening_stock": ("view", "add", "edit", "import", "export"),
    "purchase_order": PROCUREMENT, "purchase_received": PROCUREMENT,
    "stock_movement": ("view", "create", "activity", "analytics"),
    "stock_status": ("view", "export", "history"),
    "immunotherapy": ("view", "add", "edit", "import", "export", "upload_attachment", "read_attachment"),
    "spt": ("view", "add", "edit", "import", "export"),
    "kits": ("view", "add", "edit", "import", "export", "upload_attachment", "read_attachment"),
    "lupin": ("view", "add", "edit", "import", "export", "upload_attachment", "read_attachment"),
    "staff": ("view", "add", "edit", "delete", "status"),
    "staff_access": ("view",), "role": ("view", "add", "edit", "delete"),
    "permissions": ("view",), "custom": ("kits_parking", "approved_order_edit"),
}
NEW = sorted(f"{resource}.{action}" for resource, actions in RESOURCES.items() for action in actions)
# Actual predecessor constraint is frozen in the earlier migration, not inferred
# from runtime models (HSN and Opening Stock Edit were not added to that CHECK).
OLD = sorted(key for key in NEW if key not in {
    "hsn.view", "hsn.add", "hsn.edit", "opening_stock.edit",
    "kits.edit", "lupin.edit", "custom.kits_parking", "custom.approved_order_edit",
})


def predicate(keys):
    return ("permissions <@ ARRAY[" + ",".join(f"'{key}'" for key in keys)
            + f"]::varchar[] AND cardinality(permissions) <= {len(keys)}"
            + " AND array_position(permissions, NULL) IS NULL")


def replace(keys):
    op.drop_constraint("ck_custom_roles_permissions", "custom_roles", type_="check")
    op.create_check_constraint("ck_custom_roles_permissions", "custom_roles", predicate(keys))


def upgrade():
    replace(NEW)
    op.drop_constraint("ck_spt_status", "spt_orders", type_="check")
    op.create_check_constraint("ck_spt_status", "spt_orders",
        "status IN ('Draft','Saved','Approved','In process','Shipped','Delivered','Returned','Rejected')")


def downgrade():
    db = op.get_bind()
    if db.scalar(sa.text(f"SELECT EXISTS(SELECT 1 FROM custom_roles WHERE NOT ({predicate(OLD)}))")):
        raise RuntimeError("Expanded grants exist; downgrade will not erase saved permissions.")
    if db.scalar(sa.text("SELECT EXISTS(SELECT 1 FROM spt_orders WHERE status='Delivered')")):
        raise RuntimeError("Delivered SPT evidence must be retained.")
    replace(OLD)
    op.drop_constraint("ck_spt_status", "spt_orders", type_="check")
    op.create_check_constraint("ck_spt_status", "spt_orders",
        "status IN ('Draft','Saved','Approved','In process','Shipped','Returned','Rejected')")
