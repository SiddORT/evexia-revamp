import { allergyDetailRoute } from '../scheduling/allergyRoutes.js';
import { INVENTORY_REPORTS } from '../../services/inventoryReports.js';

// Only mounted destinations belong here. URL identifiers are used for matching,
// never as display labels. Optional sidebar category headings are omitted.
const masters = [
  ['zones', 'Zone Master', 'Zone', 'zone'],
  ['courier-partners', 'Courier Partner Master', 'Courier Partner', 'courier-partner'],
  ['mrs', 'MR Master', 'MR', 'mr'],
  ['doctors', 'Doctor Master', 'Doctor', 'doctor'],
  ['doctor-mr-mapping', 'Doctor MR Mapping'],
  ['doctor-patient-mapping', 'Doctor Patient Mapping'],
  ['product-categories', 'Allergen Category Master', 'Allergen Category', 'product-category'],
  ['storage-locations', 'Storage Location Master', 'Storage Location', 'storage-location'],
  ['headquarters', 'Headquarter Master', 'Headquarter', 'headquarter'],
  ['designations', 'Designation Master', 'Designation', 'designation'],
  ['patients', 'Patient Master', 'Patient', 'patient'],
  ['opening-stock', 'Opening Stock', 'Opening Stock'],
  ['products', 'Product Master', 'Product', 'product'],
  ['hsn', 'HSN Master'],
  ['symptoms', 'Symptom Master'],
  ['allergens', 'Allergen Master', 'Allergen', 'allergen'],
  ['vendors', 'Vendor Master', 'Vendor', 'vendor'],
  ['sales-targets', 'Sales Target Master', 'Sales Target', 'sales-target'],
  ['opening-balances', 'Opening Balance Master', 'Opening Balance', 'opening-balance'],
].map(([slug, label, singular, imported]) => ({
  path: `/admin/masters/${slug}`, label, singular, imported, group: 'Masters',
}));

const destinations = [
  ...masters,
  { path: '/admin/languages', label: 'Language Master', imported: 'language', group: 'Masters' },
  { path: '/admin/stellergo-kit-test', label: 'Stellergo Kit Test', singular: 'Stellergo Template' },
  { path: '/admin/pricing-rules', label: 'Pricing Rules', singular: 'Pricing Rule', imported: 'pricing-rules' },
  ...[
    ['purchase-orders', 'Purchase Orders', 'Purchase Order'],
    ['purchase-received', 'Purchase Received', 'Receipt'],
    ['stock-status', 'Stock Status'],
    ['consumption', 'Consumption'],
    ['manual-adjustments', 'Manual Adjustment'],
    ['low-stock-alerts', 'Low Stock Alerts'],
    ['in-house-stock', 'In-House Stock', 'In-House Stock'],
    ['move-stocks', 'Move Stocks', 'Stock Movement'],
    ['expiring', 'Expiring Stock'], ['expired', 'Expired Stock'],
    ['disposal', 'Disposal'], ['finished-floor', 'Finished Floor'],
  ].map(([slug, label, singular]) => ({ path: `/admin/inventory/${slug}`, label, singular, group: 'Inventory' })),
  ...[
    ['staff', 'Staff Management', 'User Management'],
    ['staff-access', 'Staff Access', 'User Management'],
    ['roles-permissions', 'Roles & Permissions', 'User Management'],
    ['shipments', 'Shipments'], ['documents', 'Documents'],
    ['activity-logs', 'Sessions & Activity Logs'], ['download-logs', 'Download Logs'],
    ['email-logs', 'Email Logs'], ['mr-outstanding', 'MR Outstanding', 'Reports'],
    ['reports/order-details', 'Order Details', 'Reports'],
    ['reports/mr-report', 'MR Report', 'Reports'],
    ['reports/mr-discount-report', 'MR Discount Report', 'Reports'],
    ['reports/sales-target-report', 'Sales Target Report', 'Reports'],
    ['reports/mr-mini-dashboard', 'MR Mini Dashboard', 'Reports'],
    ['reports/transaction-report', 'Transaction Report', 'Reports'],
    ['reports/doctors-report', 'Doctors Report', 'Reports'],
    ['reports/doctor-ledger', 'Doctor Ledger Report', 'Reports'],
    ['reports/mr-ledger', 'MR Ledger Report', 'Reports'],
    ['reports/profit-loss', 'Profit & Loss Report', 'Reports'],
    ...INVENTORY_REPORTS.map(([slug, label]) => [`reports/inventory/${slug}`, label, 'Reports']),
    ['reports/outstanding-payments', 'Outstanding Payments', 'Reports'],
    ['reports/gst', 'GST Report', 'Reports'],
    ['reports/kit-report', 'KIT Report', 'Reports'],
    ['reports/allergen-demand', 'Monthly Allergen Demand Report', 'Reports'],
    ['accounts/settlements', 'Settlements', 'Accounts'],
    ['accounts/credit-notes', 'Credit Notes', 'Accounts'],
    ['reports/upcoming-dosage', 'Upcoming Dosage Notifications', 'Reports'],
    ['reports/booster-conversions', 'Booster Conversions', 'Reports'],
    ['settings', 'Settings'],
  ].map(([slug, label, group]) => ({ path: `/admin/${slug}`, label, group })),
];

const orderKinds = {
  immunotherapy: 'Immunotherapy', 'kits-consumables': 'Kits & Consumables', spt: 'SPT', lupin: 'Lupin',
};
const segment = (label, href) => ({ label, href });
const savedLabel = (data) => data.label?.trim() || (data.loading ? 'Loading Record…' : 'Record Unavailable');

function childTrail(parent, rest, data, { orders = false, mrDoctor = false } = {}) {
  if (!rest) return [];
  if (parent.path === '/admin/stellergo-kit-test' && (rest === 'allergens' || rest.startsWith('allergens/'))) {
    const libraryPath = '/admin/stellergo-kit-test/allergens';
    if (rest === 'allergens') return [segment('Allergen Library')];
    const sub = rest.slice('allergens/'.length);
    if (sub === 'new') return [segment('Allergen Library', libraryPath), segment('Add Library Entry')];
    if (sub === 'import') return [segment('Allergen Library', libraryPath), segment('Import Library Entries')];
    return [segment('Allergen Library', libraryPath), segment(savedLabel(data)), ...(data.editing ? [segment('Edit')] : [])];
  }
  if (rest === 'new') return [segment(`Add ${parent.singular || 'Record'}`)];
  if (rest === 'import') return [segment('Import')];
  if (rest === 'assemble' && parent.path === '/admin/masters/products') return [segment('Assemble Product')];
  if (rest === 'consumption' && parent.path === '/admin/inventory/stock-status') return [segment('Order Consumption')];
  const history = rest.endsWith('/payments') ? 'Payment History' : rest.endsWith('/dosage-history') ? 'Dosage History' : null;
  const editing = data.editing || rest.endsWith('/edit') || (!orders && !mrDoctor
    && (parent.group === 'Masters' || parent.path === '/admin/pricing-rules'));
  const recordPath = `${parent.path}/${rest.split('/')[0]}`;
  return [
    segment(savedLabel(data), history || (orders && editing) ? recordPath : undefined),
    ...(history ? [segment(history)] : editing ? [segment('Edit')] : []),
  ];
}

export function breadcrumbTrail(path, data = {}) {
  path = path.replace(/\/+$/, '') || '/';
  const role = path.startsWith('/mr/') ? 'mr' : path.startsWith('/doctor/') ? 'doctor' : 'admin';
  const home = role === 'admin' ? '/admin' : `/${role}/home`;
  const dashboard = segment('Dashboard', home);
  if (/^\/(?:doctor\/patients|admin\/masters\/patients)\/[0-9a-f-]{36}\/360$/i.test(path)) {
    return [dashboard, ...(role === 'admin' ? [segment('Masters', '/admin/masters')] : []),
      segment('Patient Master', role === 'admin' ? '/admin/masters/patients' : '/doctor/patients'), segment('Patient 360')];
  }
  if (path === home) return [dashboard];
  const allergy = allergyDetailRoute(path);
  if (allergy) {
    const appointment = `/${allergy.role}/allergy-tests/${allergy.id}`;
    return [dashboard, segment(allergy.role === 'doctor' ? 'Schedule Allergy Test' : 'Allergy Tests Schedules', `/${allergy.role}/allergy-tests`),
      segment('Allergy Test', allergy.view !== 'appointment' ? appointment : undefined),
      ...(allergy.view === 'appointment' ? [] : allergy.view === 'insights' ? [segment('Saved Insights')]
        : [segment('Record Results')])];
  }
  if (role === 'doctor') {
    if (/^\/doctor\/customer-spotlight\/testimonials\/[0-9a-f-]{36}\/edit$/i.test(path)) {
      return [dashboard, segment('Customer Spotlight'), segment('Testimonials', '/doctor/customer-spotlight/testimonials'), segment('Edit Testimonial')];
    }
    const routes = {
      '/doctor/patients': [segment('Patient Master', '/doctor/patients')],
      '/doctor/patients/new': [segment('Patient Master', '/doctor/patients'), segment('Add Patient')],
      '/doctor/allergy-tests': [segment('Schedule Allergy Test')],
      '/doctor/episodes': [segment('Episodes')],
      '/doctor/episodes/new': [segment('Episodes', '/doctor/episodes'), segment('New Episode')],
      '/doctor/follow-ups': [segment('Follow-ups')],
      '/doctor/settings': [segment('Settings')],
      '/doctor/profile': [segment('Profile')],
      '/doctor/download-logs': [segment('Download Logs')],
      '/doctor/customer-spotlight/testimonials': [segment('Customer Spotlight'), segment('Testimonials')],
      '/doctor/customer-spotlight/testimonials/new': [segment('Customer Spotlight'), segment('Testimonials', '/doctor/customer-spotlight/testimonials'), segment('Add Testimonial')],
      '/doctor/customer-spotlight/success-stories': [segment('Customer Spotlight'), segment('Success Stories')],
    };
    return [dashboard, ...(routes[path] || [segment('Page Unavailable')])];
  }
  if (path === `/${role}/orders/drafts` || path === `/${role}/orders/immunotherapy/drafts`) {
    // Drafts span order families. Do not imply Immunotherapy read permission.
    return [dashboard, segment('Orders', role === 'mr' ? '/mr/orders' : undefined), segment('Draft Orders')];
  }
  const order = new RegExp(`^/${role}/orders/([^/]+)(?:/(.*))?$`).exec(path);
  if (order && orderKinds[order[1]]) {
    const parent = { path: `/${role}/orders/${order[1]}`, label: orderKinds[order[1]], singular: 'Order' };
    return [dashboard, segment('Orders', role === 'mr' ? '/mr/orders' : undefined),
      segment(parent.label, parent.path), ...childTrail(parent, order[2], data, { orders: true })];
  }
  if (role === 'mr') {
    if (path === '/mr/orders' || path === '/mr/orders/new') return [dashboard, segment('Orders')];
    if (path === '/mr/doctors' || path.startsWith('/mr/doctors/')) {
      const parent = { path: '/mr/doctors', label: 'My Doctors', singular: 'Doctor' };
      return [dashboard, segment(parent.label, parent.path), ...childTrail(parent, path.slice(parent.path.length + 1), data, { mrDoctor: true })];
    }
    const labels = { '/mr/targets': 'Targets', '/mr/accounts': 'Accounts', '/mr/allergy-tests': 'Allergy Tests Schedules', '/mr/settings': 'Settings',
      '/mr/booster-notifications': 'Booster Notifications', '/mr/booster-conversions': 'Booster Conversions' };
    return [dashboard, segment(labels[path] || 'Page Unavailable')];
  }
  if (path === '/admin/masters') return [dashboard, segment('Masters')];
  if (path === '/admin/reports') return [dashboard, segment('Reports')];
  const imported = /^\/admin\/masters\/import\/([^/]+)$/.exec(path);
  const parent = imported ? destinations.find((item) => item.imported === imported[1])
    : destinations.find((item) => path === item.path || path.startsWith(`${item.path}/`));
  if (!parent) return [dashboard, ...(imported ? [segment('Masters', '/admin/masters'), segment('Import Unavailable')] : [segment('Page Unavailable')])];
  // MR Outstanding sits under the Reports label but is a Dashboard drill-down.
  const groupHref = parent.group === 'Masters' ? '/admin/masters'
    : parent.path.startsWith('/admin/reports/') ? '/admin/reports' : undefined;
  const group = parent.group ? [segment(parent.group, groupHref)] : [];
  const children = imported ? [segment('Import')] : path === '/admin/settings' && data.section
    ? [segment(data.section)] : childTrail(parent, path.slice(parent.path.length + 1), data);
  return [dashboard, ...group, segment(parent.label, parent.path), ...children];
}
