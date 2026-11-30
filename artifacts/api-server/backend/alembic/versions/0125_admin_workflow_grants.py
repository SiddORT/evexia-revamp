"""Prepared Admin mapping, shipment and Accounts grants; no role upgrades."""
from alembic import op
import sqlalchemy as sa

revision = "0125_admin_workflow_grants"
down_revision = "0124_order_correction_grants"
branch_labels = depends_on = None

# Frozen predecessor plus this revision's explicit additions. Do not import the
# runtime catalogue: future additions must not change a historical CHECK.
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
}
ADDITIONS = {
    "doctor_mapping": ("view", "reassign", "area", "history"),
    "patient_mapping": ("view", "reassign", "history"),
    "shipment": ("view", "preview", "dispatch", "delivery", "return", "export"),
    "settlement": ("view", "verify"),
    "credit_note": ("view", "create", "revert"),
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
    # Expands admissible keys only. Existing permission arrays remain identical.
    replace(keys({**BASE, **ADDITIONS}))


def downgrade():
    old = keys(BASE)
    if op.get_bind().scalar(sa.text(
        f"SELECT EXISTS(SELECT 1 FROM custom_roles WHERE NOT ({predicate(old)}))"
    )):
        raise RuntimeError("Expanded Admin grants exist; downgrade will not erase saved permissions.")
    replace(old)
