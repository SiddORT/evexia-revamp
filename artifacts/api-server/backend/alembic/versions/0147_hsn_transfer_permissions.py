"""Extend custom_roles permission allowlist with hsn.import and hsn.export.

Existing saved custom roles are never modified and gain no implicit grants.
"""
from alembic import op
import sqlalchemy as sa

revision = "0147_hsn_transfer_permissions"
down_revision = "0146_symptom_transfer_permissions"
branch_labels = depends_on = None

CRUD = ("view", "add", "edit", "delete", "import", "export")
PROCUREMENT = ("view", "add", "edit", "delete", "export", "print", "history", "activity", "analytics")
BASE_RESOURCES = {
    **{key: CRUD for key in (
        "headquarter", "zone", "mr", "patient", "doctor", "product_category",
        "location", "courier", "language", "designation", "allergen", "product", "vendor",
        "sales_target", "opening_balance",
    )},
    "symptom": ("view", "add", "edit", "import", "export"),
    "opening_stock": ("view", "add", "edit", "import", "export"),
    "purchase_order": PROCUREMENT, "purchase_received": PROCUREMENT,
    "stock_movement": ("view", "create", "activity", "analytics"),
    "stock_status": ("view", "export", "history", "ledger", "consumption"),
    "immunotherapy": ("view", "add", "edit", "import", "export", "upload_attachment", "read_attachment", "print", "cancel"),
    "spt": ("view", "add", "edit", "import", "export", "cancel"),
    "kits": ("view", "add", "edit", "import", "export", "upload_attachment", "read_attachment", "cancel"),
    "lupin": ("view", "add", "edit", "import", "export", "upload_attachment", "read_attachment", "cancel"),
    "staff": ("view", "add", "edit", "delete", "status"), "staff_access": ("view",),
    "role": ("view", "add", "edit", "delete"), "permissions": ("view",),
    "custom": ("kits_parking", "approved_order_edit"),
    "doctor_mapping": ("view", "reassign", "area", "history"),
    "patient_mapping": ("view", "reassign", "history"),
    "shipment": ("view", "preview", "dispatch", "delivery", "return", "export"),
    "settlement": ("view", "verify"), "credit_note": ("view", "create", "revert"),
    "setting_batch": ("view", "edit"), "setting_gst": ("view", "edit", "history"),
    "setting_invoice": ("view", "edit", "history"), "setting_extract": ("view", "edit"),
    "setting_cron": ("view", "edit"),
    "setting_communication": ("view", "add", "edit", "default", "delete"),
    "setting_templates": ("view", "add", "edit", "delete", "history"),
    "setting_role_url": ("view",), "setting_free_kit": ("view", "edit"), "dashboard": ("view",),
    "activity_log": ("view", "export"), "download_log": ("view",), "email_log": ("view",),
    "document": ("view", "download"), "finished_floor": ("view", "separate"), "low_stock": ("view",),
    "disposal": ("view", "dispose", "flush", "cost"),
    "in_house_stock": ("view", "add", "export", "transfer", "convert"),
    "pricing_rule": ("view", "edit", "status", "history", "import", "export"),
}
OLD_RESOURCES = {**BASE_RESOURCES, "hsn": ("view", "add", "edit")}
NEW_RESOURCES = {**BASE_RESOURCES, "hsn": ("view", "add", "edit", "import", "export")}


def predicate(resources):
    keys = sorted(f"{resource}.{action}" for resource, actions in resources.items() for action in actions)
    return (
        "permissions <@ ARRAY[" + ",".join(f"'{key}'" for key in keys)
        + f"]::varchar[] AND cardinality(permissions) <= {len(keys)} AND array_position(permissions,NULL) IS NULL"
    )


def upgrade():
    op.drop_constraint("ck_custom_roles_permissions", "custom_roles", type_="check")
    op.create_check_constraint("ck_custom_roles_permissions", "custom_roles", predicate(NEW_RESOURCES))


def downgrade():
    old = predicate(OLD_RESOURCES)
    if op.get_bind().scalar(sa.text(f"SELECT EXISTS (SELECT 1 FROM custom_roles WHERE NOT ({old}))")):
        raise RuntimeError("Saved custom roles use HSN import/export permissions; remove them before downgrading.")
    op.drop_constraint("ck_custom_roles_permissions", "custom_roles", type_="check")
    op.create_check_constraint("ck_custom_roles_permissions", "custom_roles", old)
