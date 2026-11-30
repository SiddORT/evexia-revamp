"""Prepared inventory, pricing, reporting and Settings grants; never upgrades roles."""
from alembic import op
import sqlalchemy as sa

revision = "0126_admin_inventory_pricing"
down_revision = "0125_admin_workflow_grants"
branch_labels = depends_on = None

# Frozen independently from the live catalogue and predecessor Python modules.
CRUD = ("view", "add", "edit", "delete", "import", "export")
PROCUREMENT = ("view", "add", "edit", "delete", "export", "print", "history", "activity", "analytics")
BASE = {
    "headquarter": CRUD, "zone": CRUD, "mr": CRUD, "patient": CRUD, "doctor": CRUD,
    "product_category": CRUD, "location": CRUD, "courier": CRUD, "language": CRUD,
    "designation": CRUD, "allergen": CRUD, "product": CRUD, "vendor": CRUD,
    "sales_target": CRUD, "opening_balance": CRUD, "hsn": ("view", "add", "edit"),
    "opening_stock": ("view", "add", "edit", "import", "export"),
    "purchase_order": PROCUREMENT, "purchase_received": PROCUREMENT,
    "stock_movement": ("view", "create", "activity", "analytics"),
    "stock_status": ("view", "export", "history"),
    "immunotherapy": ("view", "add", "edit", "import", "export", "upload_attachment", "read_attachment"),
    "spt": ("view", "add", "edit", "import", "export"),
    "kits": ("view", "add", "edit", "import", "export", "upload_attachment", "read_attachment"),
    "lupin": ("view", "add", "edit", "import", "export", "upload_attachment", "read_attachment"),
    "staff": ("view", "add", "edit", "delete", "status"), "staff_access": ("view",),
    "role": ("view", "add", "edit", "delete"), "permissions": ("view",),
    "custom": ("kits_parking", "approved_order_edit"),
    "doctor_mapping": ("view", "reassign", "area", "history"),
    "patient_mapping": ("view", "reassign", "history"),
    "shipment": ("view", "preview", "dispatch", "delivery", "return", "export"),
    "settlement": ("view", "verify"),
    "credit_note": ("view", "create", "revert"),
}
ADDITIONS = {
    "immunotherapy": ("view", "add", "edit", "import", "export", "upload_attachment", "read_attachment", "print"),
    "stock_status": ("view", "export", "history", "ledger", "consumption"),
    "setting_batch": ("view", "edit"),
    "setting_gst": ("view", "edit", "history"),
    "setting_invoice": ("view", "edit", "history"),
    "setting_extract": ("view", "edit"),
    "setting_cron": ("view", "edit"),
    "setting_communication": ("view", "add", "edit", "default", "delete"),
    "setting_templates": ("view", "add", "edit", "delete", "history"),
    "setting_role_url": ("view",),
    "setting_free_kit": ("view", "edit"),
    "dashboard": ("view",), "activity_log": ("view", "export"),
    "download_log": ("view",), "email_log": ("view",),
    "document": ("view", "download"),
    "finished_floor": ("view", "separate"), "low_stock": ("view",),
    "disposal": ("view", "dispose", "flush", "cost"),
    "in_house_stock": ("view", "add", "export", "transfer", "convert"),
    "pricing_rule": ("view", "edit", "status", "history", "import", "export"),
}


def keys(resources):
    return sorted(f"{resource}.{action}" for resource, actions in resources.items() for action in actions)


def predicate(values):
    return ("permissions <@ ARRAY[" + ",".join(f"'{value}'" for value in values)
            + f"]::varchar[] AND cardinality(permissions) <= {len(values)}"
            + " AND array_position(permissions, NULL) IS NULL")


def replace(values):
    op.drop_constraint("ck_custom_roles_permissions", "custom_roles", type_="check")
    op.create_check_constraint("ck_custom_roles_permissions", "custom_roles", predicate(values))


def upgrade():
    replace(keys({**BASE, **ADDITIONS}))


def downgrade():
    old = keys(BASE)
    if op.get_bind().scalar(sa.text(
        f"SELECT EXISTS(SELECT 1 FROM custom_roles WHERE NOT ({predicate(old)}))"
    )):
        raise RuntimeError("Inventory/Pricing grants exist; downgrade will not erase saved permissions.")
    replace(old)
