"""One View/Export resource per Admin report, keyed by its download source.

Resource names stay short: a stored permission key holds at most 32 characters.
"""

REPORT_SOURCES = {
    "order_details": "report_order_details",
    "kit_report": "report_kit",
    "territory_sales_report": "report_territory_sales",
    "allergen_demand_report": "report_allergen_demand",
    "mr_discount_report": "report_mr_discount",
    "profit_loss_report": "report_profit_loss",
    "gst_report": "report_gst",
    "transaction_report": "report_transactions",
    "outstanding_payments": "report_outstanding",
    "doctor_ledger": "report_doctor_ledger",
    "mr_ledger": "report_mr_ledger",
    "mr_mini_dashboard": "report_mr_dashboard",
    "mr_report": "report_mr",
    "doctors_report": "report_doctors",
    "sales_target_report": "report_sales_target",
    "dosage_report": "report_upcoming_dosage",
    "booster_report": "report_booster",
    "inventory_allergen_purchases": "report_inv_purchases",
    "inventory_in_house": "report_inv_in_house",
    "inventory_finished_floor": "report_inv_finished",
    "inventory_expired_disposed": "report_inv_expired",
    "inventory_expiry_forecast": "report_inv_forecast",
    "inventory_consumption": "report_inv_consumption",
    "inventory_pending_orders": "report_inv_pending_po",
    "inventory_demand_outlook": "report_inv_demand",
}
REPORT_ACTIONS = {resource: ("view", "export") for resource in REPORT_SOURCES.values()}
