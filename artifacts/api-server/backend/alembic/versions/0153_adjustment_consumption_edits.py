"""Add immutable revision tables for manual adjustment and manual consumption edits.

Also adds revision-specific adjustment lots on inventory_lots and extends
custom_roles permission allowlist with stock_status.adjustment_edit and
stock_status.consumption_edit without modifying existing saved roles.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0153_adjustment_consumption_edits"
down_revision = "0152_movement_edit"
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
    "hsn": ("view", "add", "edit", "import", "export"),
    "opening_stock": ("view", "add", "edit", "import", "export"),
    "purchase_order": PROCUREMENT, "purchase_received": PROCUREMENT,
    "stock_movement": ("view", "create", "edit", "activity", "analytics"),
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
NEW_RESOURCES = {
    **BASE_RESOURCES,
    "stock_status": ("view", "export", "history", "ledger", "consumption", "adjustment_edit", "consumption_edit"),
}


def predicate(resources):
    keys = sorted(f"{resource}.{action}" for resource, actions in resources.items() for action in actions)
    return (
        "permissions <@ ARRAY[" + ",".join(f"'{key}'" for key in keys)
        + f"]::varchar[] AND cardinality(permissions) <= {len(keys)} AND array_position(permissions,NULL) IS NULL"
    )


def upgrade():
    op.create_table(
        "inventory_adjustment_revisions",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("adjustment_id", UUID, sa.ForeignKey("inventory_adjustments.id"), nullable=False, index=True),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("actor_id", UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("event_id", UUID, sa.ForeignKey("audit_events.id"), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload_ciphertext", sa.Text, nullable=False),
        sa.UniqueConstraint("adjustment_id", "version", name="uq_adjustment_revision"),
        sa.CheckConstraint("version >= 2", name="ck_adjustment_revision_version"),
        sa.CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_adjustment_revision_cipher"),
    )
    op.execute(
        "CREATE TRIGGER inventory_adjustment_revisions_immutable BEFORE UPDATE OR DELETE "
        "ON inventory_adjustment_revisions FOR EACH ROW EXECUTE FUNCTION inventory_immutable()"
    )
    op.execute(
        "CREATE TRIGGER inventory_adjustment_revisions_no_truncate BEFORE TRUNCATE "
        "ON inventory_adjustment_revisions FOR EACH STATEMENT EXECUTE FUNCTION inventory_immutable()"
    )

    op.create_table(
        "inventory_manual_consumption_revisions",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("consumption_id", UUID, sa.ForeignKey("inventory_manual_consumptions.id"), nullable=False, index=True),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("actor_id", UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("event_id", UUID, sa.ForeignKey("audit_events.id"), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload_ciphertext", sa.Text, nullable=False),
        sa.UniqueConstraint("consumption_id", "version", name="uq_manual_consumption_revision"),
        sa.CheckConstraint("version >= 2", name="ck_manual_consumption_revision_version"),
        sa.CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_manual_consumption_revision_cipher"),
    )
    op.execute(
        "CREATE TRIGGER inventory_manual_consumption_revisions_immutable BEFORE UPDATE OR DELETE "
        "ON inventory_manual_consumption_revisions FOR EACH ROW EXECUTE FUNCTION inventory_immutable()"
    )
    op.execute(
        "CREATE TRIGGER inventory_manual_consumption_revisions_no_truncate BEFORE TRUNCATE "
        "ON inventory_manual_consumption_revisions FOR EACH STATEMENT EXECUTE FUNCTION inventory_immutable()"
    )

    # Support revision-specific lots for edited Add adjustments, matching opening_stock_revisions.
    for constraint in sa.inspect(op.get_bind()).get_unique_constraints("inventory_lots"):
        if constraint["column_names"] == ["adjustment_id"]:
            op.drop_constraint(constraint["name"], "inventory_lots", type_="unique")
    op.add_column("inventory_lots", sa.Column("adjustment_revision", sa.Integer, nullable=False, server_default="1"))
    op.create_unique_constraint("uq_inventory_adjustment_revision", "inventory_lots", ["adjustment_id", "adjustment_revision"])

    op.drop_constraint("ck_custom_roles_permissions", "custom_roles", type_="check")
    op.create_check_constraint("ck_custom_roles_permissions", "custom_roles", predicate(NEW_RESOURCES))


def downgrade():
    raise RuntimeError("Saved adjustment and manual consumption revisions retain immutable evidence; downgrade refused.")
