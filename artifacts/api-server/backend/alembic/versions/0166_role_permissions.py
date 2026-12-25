"""Permit the report, history page, Stellergo and sensitive-action grants.

Only the saved-role allowlist widens. No role receives any of them.
"""
import re

from alembic import op
import sqlalchemy as sa

revision = "0166_role_permissions"
down_revision = "0165_custom_symptom_review"
branch_labels = depends_on = None

REPORTS = (
    "report_order_details",
    "report_kit",
    "report_territory_sales",
    "report_allergen_demand",
    "report_mr_discount",
    "report_profit_loss",
    "report_gst",
    "report_transactions",
    "report_outstanding",
    "report_doctor_ledger",
    "report_mr_ledger",
    "report_mr_dashboard",
    "report_mr",
    "report_doctors",
    "report_sales_target",
    "report_upcoming_dosage",
    "report_booster",
    "report_inv_purchases",
    "report_inv_in_house",
    "report_inv_finished",
    "report_inv_expired",
    "report_inv_forecast",
    "report_inv_consumption",
    "report_inv_pending_po",
    "report_inv_demand",
)
ADDED_PERMISSIONS = tuple(f"{report}.{action}" for report in REPORTS for action in ("view", "export")) + (
    "patient_dosage_history.view",
    "doctor_payment_history.view",
    "talk_to_data_log.view",
    "stellergo.view",
    "stellergo.add",
    "stellergo.edit",
    "stellergo.status",
    "stellergo.import",
    "stellergo.export",
    "product.assemble",
    "stock_status.adjustment_create",
    "stock_status.adjustment_import",
    "kits.decide",
    "lupin.decide",
    "setting_templates.test_send",
)


def upgrade():
    previous = op.get_bind().scalar(sa.text("""
        SELECT pg_get_expr(conbin, conrelid) FROM pg_constraint
        WHERE conrelid='custom_roles'::regclass AND conname='ck_custom_roles_permissions'
    """))
    # Every quoted literal of the predecessor contract is a permission key.
    retained = set(re.findall(r"'([a-z0-9_]+\.[a-z0-9_]+)'", previous or ""))
    if "talk_to_data.use" not in retained or "zone.view" not in retained:
        raise RuntimeError("Expected predecessor permission contract is missing")
    keys = ",".join(f"'{key}'" for key in sorted(retained | set(ADDED_PERMISSIONS)))
    op.drop_constraint("ck_custom_roles_permissions", "custom_roles", type_="check")
    op.create_check_constraint(
        "ck_custom_roles_permissions",
        "custom_roles",
        f"permissions <@ ARRAY[{keys}]::varchar[] AND cardinality(permissions) <= 512 "
        "AND array_position(permissions, NULL) IS NULL",
    )


def downgrade():
    raise RuntimeError("Downgrade refused: preserve saved role grants through a reviewed forward migration.")
