// The one list of Admin reports, shared by the Reports page, sidebar search, breadcrumbs and headings.
import {
  AlarmClock, ArrowLeftRight, BadgePercent, BellRing, BookOpen, BookUser, Boxes, CalendarClock, CalendarDays, ClipboardList,
  FlaskConical, LayoutDashboard, Map as MapIcon, PackageCheck, ReceiptText, Repeat, ShoppingCart, Stethoscope, Target,
  Trash2, TrendingDown, TrendingUp, Truck, UsersRound, Warehouse,
} from 'lucide-react';
import { INVENTORY_REPORTS } from './inventoryReports.js';

const report = (slug, name, Icon, words = '') => ({
  slug, name, Icon, href: `/admin/reports/${slug}`, search: `reports ${name} ${words}`.toLocaleLowerCase(),
});

const INVENTORY_ICONS = {
  'allergen-purchases': ShoppingCart,
  'in-house': Warehouse,
  'finished-floor': PackageCheck,
  'expired-disposed': Trash2,
  'expiry-forecast': CalendarClock,
  consumption: FlaskConical,
  'pending-purchase-orders': Truck,
  'demand-outlook': TrendingDown,
};

export const REPORT_CATEGORIES = [
  { id: 'sales-orders', label: 'Sales & Orders', reports: [
    report('order-details', 'Order Details', ClipboardList),
    report('kit-report', 'KIT Report', Boxes),
    report('territory-sales-summary', 'Territory Sales Summary', MapIcon, 'zone hq area collections due'),
    report('allergen-demand', 'Monthly Allergen Demand Report', CalendarDays, 'immunotherapy category territory'),
    report('mr-discount-report', 'MR Discount Report', BadgePercent),
    report('profit-loss', 'Profit & Loss Report', TrendingUp, 'profit and loss'),
    report('gst', 'GST Report', ReceiptText, 'sales purchase tax'),
  ] },
  { id: 'payments-ledgers', label: 'Payments & Ledgers', reports: [
    report('transaction-report', 'Transaction Report', ArrowLeftRight, 'payments credit notes'),
    report('outstanding-payments', 'Outstanding Payments', AlarmClock, 'due unpaid unverified'),
    report('doctor-ledger', 'Doctor Ledger Report', BookOpen, 'debit credit due balance outstanding'),
    report('mr-ledger', 'MR Ledger Report', BookUser, 'debit credit due balance outstanding'),
  ] },
  { id: 'performance', label: 'MR & Doctor Performance', reports: [
    report('mr-mini-dashboard', 'MR Mini Dashboard', LayoutDashboard),
    report('mr-report', 'MR Report', UsersRound),
    report('doctors-report', 'Doctors Report', Stethoscope),
    report('sales-target-report', 'Sales Target Report', Target),
  ] },
  { id: 'dosage-boosters', label: 'Dosage & Boosters', reports: [
    report('upcoming-dosage', 'Upcoming Dosage Notifications', BellRing),
    report('booster-conversions', 'Booster Conversions', Repeat),
  ] },
  { id: 'inventory', label: 'Inventory', reports: INVENTORY_REPORTS.map(([slug, name]) =>
    report(`inventory/${slug}`, name, INVENTORY_ICONS[slug] || ClipboardList, `inventory ${name}`)) },
];

export const REPORTS = REPORT_CATEGORIES.flatMap(({ reports }) => reports);

// Breadcrumbs and page headings take their report name from here.
export const reportName = (slug) => REPORTS.find((item) => item.slug === slug).name;
