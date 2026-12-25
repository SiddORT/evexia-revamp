// One View/Export resource per Admin report, grouped like the Reports page.
// Resource names are short because a saved permission key holds 32 characters.
import { INVENTORY_REPORTS } from '../services/inventoryReports.js';

const INVENTORY_KEYS = {
  'allergen-purchases': ['report_inv_purchases', 'inventory_allergen_purchases'],
  'in-house': ['report_inv_in_house', 'inventory_in_house'],
  'finished-floor': ['report_inv_finished', 'inventory_finished_floor'],
  'expired-disposed': ['report_inv_expired', 'inventory_expired_disposed'],
  'expiry-forecast': ['report_inv_forecast', 'inventory_expiry_forecast'],
  consumption: ['report_inv_consumption', 'inventory_consumption'],
  'pending-purchase-orders': ['report_inv_pending_po', 'inventory_pending_orders'],
  'demand-outlook': ['report_inv_demand', 'inventory_demand_outlook'],
};
// [page slug, permission resource, download source, name]
const report = (slug, resource, source, name) => ({ slug, resource, source, name });

export const REPORT_GROUPS = [
  { label: 'Sales & Orders', reports: [
    report('order-details', 'report_order_details', 'order_details', 'Order Details'),
    report('kit-report', 'report_kit', 'kit_report', 'KIT Report'),
    report('territory-sales-summary', 'report_territory_sales', 'territory_sales_report', 'Territory Sales Summary'),
    report('allergen-demand', 'report_allergen_demand', 'allergen_demand_report', 'Monthly Allergen Demand Report'),
    report('mr-discount-report', 'report_mr_discount', 'mr_discount_report', 'MR Discount Report'),
    report('profit-loss', 'report_profit_loss', 'profit_loss_report', 'Profit & Loss Report'),
    report('gst', 'report_gst', 'gst_report', 'GST Report'),
  ] },
  { label: 'Payments & Ledgers', reports: [
    report('transaction-report', 'report_transactions', 'transaction_report', 'Transaction Report'),
    report('outstanding-payments', 'report_outstanding', 'outstanding_payments', 'Outstanding Payments'),
    report('doctor-ledger', 'report_doctor_ledger', 'doctor_ledger', 'Doctor Ledger Report'),
    report('mr-ledger', 'report_mr_ledger', 'mr_ledger', 'MR Ledger Report'),
  ] },
  { label: 'MR & Doctor Performance', reports: [
    report('mr-mini-dashboard', 'report_mr_dashboard', 'mr_mini_dashboard', 'MR Mini Dashboard'),
    report('mr-report', 'report_mr', 'mr_report', 'MR Report'),
    report('doctors-report', 'report_doctors', 'doctors_report', 'Doctors Report'),
    report('sales-target-report', 'report_sales_target', 'sales_target_report', 'Sales Target Report'),
  ] },
  { label: 'Dosage & Boosters', reports: [
    report('upcoming-dosage', 'report_upcoming_dosage', 'dosage_report', 'Upcoming Dosage Notifications'),
    report('booster-conversions', 'report_booster', 'booster_report', 'Booster Conversions'),
  ] },
  { label: 'Inventory', reports: INVENTORY_REPORTS.map(([slug, name]) =>
    report(`inventory/${slug}`, ...INVENTORY_KEYS[slug], name)) },
];
const REPORT_LIST = REPORT_GROUPS.flatMap(({ reports }) => reports);
export const REPORT_SLUG_RESOURCES = Object.freeze(Object.fromEntries(REPORT_LIST.map((r) => [r.slug, r.resource])));
export const REPORT_SOURCE_RESOURCES = Object.freeze(Object.fromEntries(REPORT_LIST.map((r) => [r.source, r.resource])));
