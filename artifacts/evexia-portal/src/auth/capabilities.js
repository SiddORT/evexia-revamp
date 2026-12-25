import { ADMIN_PERMISSION_MODULES, ADMIN_CAPABILITY_PATHS } from './adminCapabilityCatalogue.js';
import { REPORT_SLUG_RESOURCES, REPORT_SOURCE_RESOURCES } from './reportCapabilities.js';

const lateOrder = order => ['Approved', 'In process', 'Shipped', 'Delivered'].includes(order?.status);
export function canEditSavedOrder(user, resource, order) {
  return Boolean(order?.adminEditable && hasCapability(user, resource, 'edit')
    && (!lateOrder(order) || hasCapability(user, 'custom', 'approved_order_edit')));
}
export function canManageKitsParking(user, order) {
  return Boolean(order?.parkingEditable && canReadResource(user, 'kits') && hasCapability(user, 'custom', 'kits_parking')
    && (!lateOrder(order) || hasCapability(user, 'custom', 'approved_order_edit')));
}
// Pure capability helpers. The server remains authoritative; this only decides
// what a verified identity may see or attempt in the browser.
export const ZONE_PERMISSIONS = Object.freeze([
  { key: 'zone.view', label: 'View', hint: 'Read live zone records without mutations or transfers.' },
  { key: 'zone.add', label: 'Add', hint: 'Create zones manually.' },
  { key: 'zone.edit', label: 'Edit', hint: 'Update zones and activate or deactivate them.' },
  { key: 'zone.delete', label: 'Delete', hint: 'Soft-delete zones.' },
  { key: 'zone.export', label: 'Export', hint: 'Download CSV and Excel exports.' },
  { key: 'zone.import', label: 'Import', hint: 'Download samples, review files and commit create-only imports.' },
]);
export const ZONE_KEYS = Object.freeze(ZONE_PERMISSIONS.map((item) => item.key));
export const MASTER_CATALOGUE = Object.freeze([
  { key: 'headquarter', label: 'Headquarter', path: 'headquarters', import: 'headquarter' },
  { key: 'zone', label: 'Zone', path: 'zones', import: 'zone' },
  { key: 'mr', label: 'MR', path: 'mrs', import: 'mr' },
  { key: 'patient', label: 'Patient', path: 'patients', import: 'patient' },
  { key: 'doctor', label: 'Doctor', path: 'doctors', import: 'doctor' },
  { key: 'product_category', label: 'Allergen Category', path: 'product-categories', import: 'product-category' },
  { key: 'location', label: 'Storage Location', path: 'storage-locations', import: 'storage-location' },
  { key: 'courier', label: 'Courier Partner', path: 'courier-partners', import: 'courier-partner' },
  { key: 'language', label: 'Language', path: 'languages', import: 'language' },
  { key: 'designation', label: 'Designation', path: 'designations', import: 'designation' },
  { key: 'allergen', label: 'Allergen', path: 'allergens', import: 'allergen' },
  { key: 'hsn', label: 'HSN', path: 'hsn', import: 'hsn', actions: ['view', 'add', 'edit', 'import', 'export'] },
  { key: 'symptom', label: 'Symptom', path: 'symptoms', import: 'symptom', actions: ['view', 'add', 'edit', 'import', 'export'] },
  { key: 'product', label: 'Product', path: 'products', import: 'product',
    actions: ['view', 'add', 'edit', 'delete', 'import', 'export', 'assemble'],
    hints: { assemble: 'Warning: consumes allergen stock and creates finished products. Assemblies cannot be undone.' } },
  { key: 'vendor', label: 'Vendor', path: 'vendors', import: 'vendor' },
  { key: 'sales_target', label: 'Sales Target', path: 'sales-targets', import: 'sales-target' },
  { key: 'opening_balance', label: 'Opening Balance', path: 'opening-balances', import: 'opening-balance' },
  { key: 'opening_stock', label: 'Opening Stock', path: 'opening-stock', import: 'opening-stock', actions: ['view', 'add', 'edit', 'import', 'export'] },
]);
export const MASTER_PERMISSIONS = Object.freeze(MASTER_CATALOGUE.flatMap((master) => [
  ...ZONE_PERMISSIONS.filter(({ key }) => !master.actions || master.actions.includes(key.split('.')[1])).map(({ key, label, hint }) => ({
    key: `${master.key}.${key.split('.')[1]}`, label, master: master.key,
    hint: hint.replaceAll('zones', master.label.toLowerCase() + ' records'),
  })),
  ...(master.actions?.includes('assemble')
    ? [{ key: `${master.key}.assemble`, label: 'Assemble', master: master.key, hint: master.hints.assemble }] : []),
]));
export const MASTER_KEYS = Object.freeze(MASTER_PERMISSIONS.map(({ key }) => key));
const MASTER_ACTIONS = Object.freeze(['view', 'add', 'edit', 'delete', 'import', 'export']);
const PROCUREMENT_ACTIONS = Object.freeze(['view', 'add', 'edit', 'delete', 'export', 'print', 'history', 'activity', 'analytics']);
export const ACTION_LABELS = Object.freeze({
  view: 'View', add: 'Add', edit: 'Edit', delete: 'Delete', cancel: 'Cancel order', import: 'Import', export: 'Export',
  print: 'Print / PDF', history: 'History', activity: 'Activity', analytics: 'Analytics',
  create: 'Create', upload_attachment: 'Upload file',
  read_attachment: 'Read file', status: 'Status',
  kits_parking: 'Manage Business Parking', approved_order_edit: 'Edit Orders After Approval',
  reassign: 'Reassign', area: 'Correct Area', preview: 'Preview', dispatch: 'Dispatch',
  delivery: 'Delivery', return: 'Return', verify: 'Verify', revert: 'Reverse',
  ledger: 'Ledger', consumption: 'Order use', adjustment_edit: 'Edit manual adjustment', consumption_edit: 'Edit manual consumption',
  separate: 'Separate', cost: 'Cost',
  use: 'Use', flush: 'Flush', transfer: 'Transfer', convert: 'Convert', default: 'Default', download: 'Download',
  assemble: 'Assemble', adjustment_create: 'Create manual adjustment', adjustment_import: 'Import manual adjustments',
  decide: 'Approve / Reject', test_send: 'Send test message',
});
export const PERMISSION_MODULES = Object.freeze([
  { key: 'masters', label: 'Masters', info: 'Master grants do not delegate protected account operations or manual stock adjustments.',
    resources: MASTER_CATALOGUE.map((item) => ({ ...item, actions: item.actions || MASTER_ACTIONS })) },
  { key: 'inventory', label: 'Inventory', resources: [
    { key: 'purchase_order', label: 'Purchase Orders', actions: PROCUREMENT_ACTIONS },
    { key: 'purchase_received', label: 'Purchase Received', actions: PROCUREMENT_ACTIONS },
    { key: 'stock_movement', label: 'Move Stocks', actions: ['view', 'create', 'edit', 'activity', 'analytics'] },
    { key: 'stock_status', label: 'Stock Status', actions: ['view', 'export', 'history', 'ledger', 'consumption', 'adjustment_edit', 'consumption_edit', 'adjustment_create', 'adjustment_import'],
      protected: ['Manual stock adjustment export'],
      labels: {
        history: 'History', ledger: 'Ledger', consumption: 'Order use',
        adjustment_edit: 'Edit manual adjustment', consumption_edit: 'Edit manual consumption',
        adjustment_create: 'Create manual adjustment', adjustment_import: 'Import manual adjustments',
      },
      hints: {
        adjustment_create: 'Warning: adds or removes real stock. Also opens the Manual Adjustment list.',
        adjustment_import: 'Warning: changes real stock in bulk from a file. Also opens the Manual Adjustment list.',
        consumption: 'Read committed IT ingredient consumption and record/export manual consumption.',
        adjustment_edit: 'View and edit saved Manual Adjustment entries via append-only audited revisions. Does not grant Add, Import, or Export.',
        consumption_edit: 'Edit saved Manual Consumption entries via append-only audited revisions. Never edits Order-generated consumption rows.',
      } },
  ] },
  { key: 'orders', label: 'Orders',
    info: 'Immunotherapy and SPT approval, payment decisions, IRN corrections and Free KIT classification retain their protected actor rules. The late-edit exception never grants those actions. File grants cover upload or view/download of verified associated prescriptions/attachments without relaxing ownership. Unapproved live Immunotherapy document actions stay unavailable until their distinct templates are approved.',
    resources: [
    { key: 'immunotherapy', label: 'Immunotherapy', actions: ['view', 'add', 'edit', 'import', 'export', 'upload_attachment', 'read_attachment', 'print', 'cancel'],
      hints: { print: 'Current approved Box/Bottle labels: status, generation/retry and private PDF opening. No other row documents, bulk reference layouts or historical prescription-folder preparation. Existing approval and saved-file association prerequisites still apply.' } },
    { key: 'spt', label: 'SPT', actions: ['view', 'add', 'edit', 'import', 'export', 'cancel'] },
    { key: 'kits', label: 'Kits & Consumables', actions: ['view', 'add', 'edit', 'import', 'export', 'upload_attachment', 'read_attachment', 'cancel', 'decide'],
      hints: { decide: 'Warning: approves or rejects Kits & Consumables orders. Shows their saved prices and payment position.' } },
    { key: 'lupin', label: 'Lupin', actions: ['view', 'add', 'edit', 'import', 'export', 'upload_attachment', 'read_attachment', 'cancel', 'decide'],
      hints: { decide: 'Warning: approves or rejects Lupin orders. The decision is recorded in the staff member’s name.' } },
  ] },
  { key: 'users', label: 'User Management',
    info: 'Staff metadata and role metadata do not grant credentials, login/access assignment, permission changes, protected-system-account operations, password resets or global session revocation.',
    resources: [
    { key: 'staff', label: 'Staff Management', actions: ['view', 'add', 'edit', 'delete', 'status'] },
    { key: 'staff_access', label: 'Staff Access', actions: ['view'], labels: { view: 'View Access' },
      protected: ['Assign Role', 'Enable / Disable Login'] },
    { key: 'role', label: 'Roles', actions: ['view', 'add', 'edit', 'delete'] },
    { key: 'permissions', label: 'Permissions', actions: ['view'], labels: { view: 'View Permissions' },
      protected: ['Change Role Permissions'] },
  ] },
  ...ADMIN_PERMISSION_MODULES,
  { key: 'custom', label: 'Custom permissions', resources: [
    { key: 'custom', label: 'Order exceptions', actions: ['kits_parking', 'approved_order_edit'],
      hints: {
        kits_parking: 'KIT Business Parking only, with KIT read access. No pricing, PO, item or approval powers. Approved, In process, Shipped and Delivered also require Edit Orders After Approval. Returned and Free KIT orders stay locked.',
        approved_order_edit: 'Supplements each order family’s Edit permission in In process, Shipped and Delivered. Does not grant Business Parking, decisions, shipment transitions, IRN correction or MR access. Physical/formulation corrections without a supported adjustment policy are rejected atomically.',
      } },
  ] },
]);
export const ASSIGNABLE_KEYS = Object.freeze(PERMISSION_MODULES.flatMap(({ resources }) =>
  resources.flatMap(({ key, actions }) => actions.map((action) => `${key}.${action}`))));
export const STAFF_VISIBLE_PERMISSIONS = Object.freeze(['workspace.access', ...ASSIGNABLE_KEYS]);

export const hasCapability = (user, resource, action) => ASSIGNABLE_KEYS.includes(`${resource}.${action}`)
  && (isSuperAdminIdentity(user) || (isStaffIdentity(user) && user.permissions?.includes(`${resource}.${action}`)));
export const canReadResource = (user, resource) => ASSIGNABLE_KEYS.some((key) => key.startsWith(`${resource}.`) && !key.endsWith('.cancel')
  && (isSuperAdminIdentity(user) || (isStaffIdentity(user) && user.permissions?.includes(key))));

// Either grant opens Communication Logs; the server limits each to its own records.
export const canReadCommunicationLogs = (user) => canReadResource(user, 'email_log') || hasCapability(user, 'setting_templates', 'history');
export const isSuperAdminIdentity = (user) => Boolean(user && user.identity_kind === 'super_admin' && user.permissions?.includes('admin.access'));
export const isStaffIdentity = (user) => Boolean(user && user.identity_kind === 'staff');
export const reportingAllowed = (user, resource, params = {}) => {
  if (isSuperAdminIdentity(user)) return true;
  if (!isStaffIdentity(user)) return false;
  if (resource === 'activity') return true; // Own browser observations only.
  if (resource === 'documents/preview') return hasCapability(user, 'document', 'view');
  if (resource === 'downloads/initiate') {
    const granted = REPORT_SOURCE_RESOURCES[params.source];
    if (granted) return params.kind === 'export' && hasCapability(user, granted, 'export');
    if (params.source === 'stellergo') return hasCapability(user, 'stellergo', params.kind === 'sample' ? 'import' : 'export');
    if (params.source === 'manual_adjustment') return ['sample', 'template'].includes(params.kind)
      && hasCapability(user, 'stock_status', 'adjustment_import');
    const target = ({ storage_location: 'location', kits_orders: 'kits', spt_orders: 'spt', lupin_orders: 'lupin',
      po_invoice: 'purchase_order', pr_receipt: 'purchase_received', shipments: 'shipment', pricing_rules: 'pricing_rule',
      documents: 'document' })[params.source] || params.source;
    const action = params.source === 'documents' ? 'download' : ['sample', 'template'].includes(params.kind) ? 'import'
      : params.kind === 'export' ? 'export' : ['po_invoice', 'pr_receipt'].includes(params.source) ? 'print' : null;
    return Boolean(action && hasCapability(user, target, action));
  }
  if (resource === 'users') return ['activity_log', 'download_log', 'email_log'].some(key => canReadResource(user, key));
  if (resource === 'emails') return canReadResource(user, 'email_log');
  if (resource === 'communications') return canReadCommunicationLogs(user);
  if (resource === 'downloads') return canReadResource(user, 'download_log');
  return ['summary', 'sessions', 'events', 'sessions/export', 'events/export'].includes(resource)
    && (resource.endsWith('/export') ? hasCapability(user, 'activity_log', 'export') : canReadResource(user, 'activity_log'));
};
export const hasZonePermission = (user, key) => isSuperAdminIdentity(user) || (isStaffIdentity(user) && user.permissions.includes(key));
export const canViewZones = (user) => isSuperAdminIdentity(user) || (isStaffIdentity(user) && ZONE_KEYS.some((key) => user.permissions.includes(key)));
export const hasMasterPermission = (user, resource, action) => MASTER_KEYS.includes(`${resource}.${action}`)
  && (isSuperAdminIdentity(user) || (isStaffIdentity(user) && user.permissions?.includes(`${resource}.${action}`)));
export const canViewMaster = (user, resource) => MASTER_KEYS.some((key) => key.startsWith(`${resource}.`)
  && (isSuperAdminIdentity(user) || (isStaffIdentity(user) && user.permissions?.includes(key))));

const RESOURCE_NAMES = Object.freeze({
  products: 'product', 'opening-stock': 'opening_stock', 'purchase-orders': 'purchase_order',
  'purchase-received': 'purchase_received', 'immunotherapy-orders': 'immunotherapy',
  'spt-orders': 'spt', 'kits-orders': 'kits', 'lupin-orders': 'lupin',
});
export const workflowAllowed = (user, resource, path = '', { body, method, file, params = {} } = {}) => {
  if (resource === 'order-cancellations') {
    const match = /^\/(immunotherapy|kits|spt|lupin)\/[0-9a-f-]{36}\/(?:review|cancel|requests\/[0-9a-f-]{36})$/i.exec(path);
    return Boolean(match && body && !file && (method === undefined || method === 'POST')
      && hasCapability(user, match[1], 'cancel')
      && ASSIGNABLE_KEYS.some(key => key.startsWith(`${match[1]}.`) && !key.endsWith('.cancel')
        && hasCapability(user, match[1], key.split('.')[1])));
  }
  if (['immunotherapy-orders', 'spt-orders', 'kits-orders', 'lupin-orders'].includes(resource)
      && /^\/[0-9a-f-]{36}\/irn(?:\/correct)?$/i.test(path)) {
    return body !== undefined && file === undefined && (method === undefined || method === 'POST')
      && (['kits-orders', 'lupin-orders'].includes(resource) ? isSuperAdminIdentity(user)
        : isSuperAdminIdentity(user) || (isStaffIdentity(user) && hasCapability(user, RESOURCE_NAMES[resource], 'edit')));
  }
  // Kits and Lupin decisions have their own grant and never grant general editing.
  if (['kits-orders', 'lupin-orders'].includes(resource) && /^\/[0-9a-f-]{36}\/(?:approve|reject)$/i.test(path)) {
    return hasCapability(user, RESOURCE_NAMES[resource], 'decide') && body !== undefined && file === undefined
      && (method === undefined || method === 'POST');
  }
  if (isSuperAdminIdentity(user)) return true;
  if (!isStaffIdentity(user)) return false;
  if (resource === 'order-drafts') return path === '' && body === undefined && file === undefined
    && (method === undefined || method === 'GET')
    && (['immunotherapy', 'kits', 'lupin'].some((kind) => hasCapability(user, kind, 'add')) || canReadResource(user, 'spt'));
  const draft = /^order-drafts\/(immunotherapy|kits|lupin)$/.exec(resource);
  if (draft) return hasCapability(user, draft[1], 'add');
  const writing = body !== undefined || file !== undefined;
  if (resource === 'gst-settings' && path === '/reference') return !writing
    && ['setting_gst', 'pricing_rule', 'immunotherapy'].some(key => canReadResource(user, key));
  if (resource === 'purchase-received' && path === '/batch-settings') return writing
    ? hasCapability(user, 'setting_batch', 'edit')
    : canReadResource(user, 'setting_batch') || ['add', 'edit'].some(action => hasCapability(user, 'purchase_received', action));
  const settingsResource = resource === 'kits-orders' && path === '/free-kit-settings' ? 'setting_free_kit' : ({
    'gst-settings': 'setting_gst', 'invoice-settings': 'setting_invoice',
    'low-stock-settings': 'setting_cron', 'immunotherapy-extract-settings': 'setting_extract',
  })[resource];
  if (settingsResource) {
    const action = path === '/history' ? 'history'
      : path === '/bulk/snapshot' ? null : writing || /^\/requests\//.test(path) ? 'edit' : null;
    return action ? hasCapability(user, settingsResource, action) : canReadResource(user, settingsResource);
  }
  if (resource === 'inventory' && path === '/low-stock-alerts') return !writing && canReadResource(user, 'low_stock');
  if (resource === 'in-house-stock') {
    const action = path === '/export' ? 'export'
      : writing || /^\/requests\//.test(path) ? 'add' : null;
    return action ? hasCapability(user, 'in_house_stock', action) : canReadResource(user, 'in_house_stock');
  }
  if (resource === 'inventory' && (path === '/expiry' || path.startsWith('/expiry/'))) {
    const tail = path.slice('/expiry'.length);
    if (/^\/finished(?:\/[0-9a-f-]{36})?$/i.test(tail)) return !writing && canReadResource(user, 'finished_floor');
    if (/^\/finished\/(?:review|disposals)$/.test(tail)) return writing &&
      hasCapability(user, body?.operation === 'push' ? 'finished_floor' : 'disposal', body?.operation === 'push' ? 'separate' : 'dispose');
    if (/^\/requests\//.test(tail)) return hasCapability(user, 'finished_floor', 'separate')
      || ['dispose', 'flush', 'cost'].some(action => hasCapability(user, 'disposal', action));
    const action = tail === '/costs' ? 'cost' : tail.startsWith('/early-flush') ? 'flush'
      : ['/review', '/disposals'].includes(tail) ? 'dispose' : null;
    return action ? hasCapability(user, 'disposal', action) : !writing && canReadResource(user, 'disposal');
  }
  if (resource === 'pricing-rules') {
    const action = path.includes('/import/') || path.endsWith('/sample') ? 'import'
      : path.endsWith('/export') ? 'export' : /(?:history|status-history)(?:\/|$)/.test(path) ? 'history'
        : path.endsWith('/status') ? 'status' : writing && !path.endsWith('generate') ? 'edit' : null;
    return action ? hasCapability(user, 'pricing_rule', action) : canReadResource(user, 'pricing_rule');
  }
  if (resource === 'shipments') {
    const action = path === '/export' ? 'export' : path === '/couriers' ? 'dispatch'
      : /\/ship$/.test(path) ? 'dispatch' : /\/(?:delivery|delivered)$/.test(path) ? 'delivery'
        : /\/return$/.test(path) ? 'return' : path === '' ? null : 'preview';
    return action ? hasCapability(user, 'shipment', action) : canReadResource(user, 'shipment');
  }
  if (resource === 'settlements') {
    if (/^\/credit-requests\//.test(path)) return ['create', 'revert'].some(action => hasCapability(user, 'credit_note', action));
    if (/^\/credit-notes(?:\/|$)/.test(path)) return writing
      ? hasCapability(user, 'credit_note', path.endsWith('/revert') ? 'revert' : 'create')
      : canReadResource(user, 'credit_note');
    if (/^\/references\//.test(path)) return canReadResource(user, 'settlement') || canReadResource(user, 'credit_note');
    if (params.credit_candidates) return !writing && hasCapability(user, 'credit_note', 'create');
    if (/\/verify$/.test(path)) return writing && hasCapability(user, 'settlement', 'verify');
    if (/^\/history\//.test(path)) return !writing
      && (canReadResource(user, 'settlement') || hasCapability(user, 'credit_note', 'create'));
    return !writing && path === '' && canReadResource(user, 'settlement');
  }
  const key = RESOURCE_NAMES[resource];
  const grant = (action) => Array.isArray(action) ? action.some((item) => hasCapability(user, key, item))
    : action === null ? canReadResource(user, key) : hasCapability(user, key, action);
  const uuid = /^\/[0-9a-f-]{36}$/i;
  if (resource === 'opening-stock') {
    if (/^\/[0-9a-f-]{36}\/edit(?:\/preview)?$/i.test(path)) return writing && grant('edit');
    if (['/sample', '/import/review'].includes(path)) return grant('import');
    if (path === '/export') return grant('export');
    if ((path === '' && writing) || path === '/preview') return grant(body?.mode === 'import' ? 'import' : 'add');
    if (/^\/requests\/[0-9a-f-]{36}$/i.test(path)) return grant(['add', 'import', 'edit']);
    return !writing && (path === '' || path === '/references/items' || /^\/filter-references\/(?:categories|allergens)$/.test(path) || uuid.test(path) || /^\/[0-9a-f-]{36}\/(?:activity|analytics)$/i.test(path)) && grant(null);
  }
  if (resource === 'products') {
    if (['/sample', '/import/review', '/import/commit'].includes(path)) return grant('import');
    if (path === '/export') return grant('export');
    if (/^\/assemblies(?:\/preview)?$/.test(path) && writing) return grant('assemble');
    if (path === '' && writing) return grant('add');
    if (uuid.test(path) && writing) return grant(method === 'DELETE' ? 'delete' : 'edit');
    if (/\/status$/.test(path) && writing) return grant('edit');
    if (/^\/requests\/[0-9a-f-]{36}$/i.test(path)) return grant(['add', 'edit', 'delete', 'import', 'assemble']);
    return !writing && (path === '' || path === '/references' || uuid.test(path)
      || /^\/filter-references\/(?:categories|allergens)$/.test(path)) && grant(null);
  }
  if (resource === 'inventory') {
    if (path === '/low-stock-alerts') return !writing && canReadResource(user, 'low_stock');
    if (path === '/consumption' || path === '/consumption/filter-options' || path === '/consumption/choices') {
      return !writing && (hasCapability(user, 'stock_status', 'consumption') || hasCapability(user, 'stock_status', 'consumption_edit'));
    }
    if (path === '/consumption/export') return !writing && hasCapability(user, 'stock_status', 'consumption');
    if (path === '/consumption/manual') return writing && hasCapability(user, 'stock_status', 'consumption');
    if (/^\/consumption\/manual\/[0-9a-f-]{36}\/edit$/i.test(path)) return writing && hasCapability(user, 'stock_status', 'consumption_edit');
    const adjust = (...actions) => actions.some((action) => hasCapability(user, 'stock_status', `adjustment_${action}`));
    if (path === '/adjustments/preview') return writing && adjust('create');
    if (path === '/adjustments/sample') return !writing && adjust('import');
    if (/^\/adjustments\/import\/(?:review|commit)$/.test(path)) return writing && adjust('import');
    if (path === '/adjustments') return writing ? adjust('create') : adjust('edit', 'create', 'import');
    if (path === '/adjustments/filter-options') return !writing && adjust('edit', 'create', 'import');
    if (/^\/stock\/[0-9a-f-]{36}\/adjustment-choices$/i.test(path) || /^\/adjustment-requests\/[0-9a-f-]{36}$/i.test(path)) {
      return !writing && adjust('edit', 'create');
    }
    if (/^\/adjustments\/[0-9a-f-]{36}$/i.test(path)) return !writing && adjust('edit');
    if (/^\/adjustments\/[0-9a-f-]{36}\/edit(?:\/preview)?$/i.test(path)) return writing && hasCapability(user, 'stock_status', 'adjustment_edit');
    if (/^\/expiry(?:\/|$)/.test(path)) return isSuperAdminIdentity(user);
    if (!writing && path === '/references/locations' && params.purpose === 'opening_stock') return canReadResource(user, 'opening_stock');
    // Product assembly picks its location and component lots from these lists.
    if (!writing && ['/references/locations', '/references/lots'].includes(path) && hasCapability(user, 'product', 'assemble')) return true;
    if (!writing && ['/references/staff', '/references/lots'].includes(path)) return hasCapability(user, 'stock_movement', 'create') || hasCapability(user, 'stock_movement', 'edit');
    if (path === '/stock') return !writing && (params.snapshot
      ? hasCapability(user, 'stock_status', 'export') || hasCapability(user, 'stock_status', 'adjustment_create')
      : canReadResource(user, 'stock_status'));
    if (/^\/stock\/[0-9a-f-]{36}\/(?:history|ledger)$/i.test(path)) return !writing
      && hasCapability(user, 'stock_status', path.endsWith('/ledger') ? 'ledger' : 'history');
    if (['/movements', '/movements/preview'].includes(path) && writing) return hasCapability(user, 'stock_movement', 'create');
    if (/^\/movements\/[0-9a-f-]{36}\/edit(?:\/preview)?$/i.test(path) && writing) return hasCapability(user, 'stock_movement', 'edit');
    if (/^\/requests\/[0-9a-f-]{36}$/i.test(path)) return hasCapability(user, 'stock_movement', 'create') || hasCapability(user, 'stock_movement', 'edit');
    if (/^\/movements\/[0-9a-f-]{36}\/(?:activity|analytics)$/i.test(path)) return !writing
      && hasCapability(user, 'stock_movement', path.endsWith('/activity') ? 'activity' : 'analytics');
    return !writing && (/^\/movements(?:\/[0-9a-f-]{36})?$/i.test(path)
      || /^\/references\/(?:locations|staff|lots|movement-sources|movement-destinations|movement-allergens)$/.test(path))
      && canReadResource(user, 'stock_movement');
  }
  if (['immunotherapy-orders', 'spt-orders', 'kits-orders', 'lupin-orders'].includes(resource)) {
    if (resource === 'immunotherapy-orders' && path === '/finished-matches') return writing && grant(['add', 'edit']);
    if (resource === 'kits-orders' && path === '/gst-evidence') return !writing && grant('edit');
    if (['kits-orders', 'lupin-orders'].includes(resource) && /^\/[0-9a-f-]{36}\/financial-review$/i.test(path)) {
      return !writing && grant('decide');
    }
    if (path === '/export') return grant('export');
    if (/^\/import\/(?:review|commit)$/.test(path)) return grant('import');
    if (path === '/policy' || /^\/attachments\/[0-9a-f-]{36}\/cancel$/i.test(path)) return grant('upload_attachment');
    if (path === '/patients' && resource === 'spt-orders') return grant(['add', 'import']);
    if (path === '' && writing) return grant('add');
    if (resource === 'kits-orders' && /^\/[0-9a-f-]{36}\/business-parking$/i.test(path)) {
      return writing && canReadResource(user, 'kits') && hasCapability(user, 'custom', 'kits_parking');
    }
    if (/^\/[0-9a-f-]{36}\/edit$/i.test(path)) return writing && grant('edit');
    // Match existing server decision permissions; resubmission remains MR-only.
    if (resource === 'immunotherapy-orders' && /^\/[0-9a-f-]{36}\/(?:approve|reject)$/i.test(path)) return writing && grant('edit');
    if (resource === 'immunotherapy-orders' && /^\/[0-9a-f-]{36}\/batch-review$/i.test(path)) return !writing && grant('edit');
    if (resource === 'immunotherapy-orders' && path === '/stock-shortages') return !writing && grant('edit');
    if (resource === 'immunotherapy-orders' && /^\/patients\/[0-9a-f-]{36}\/next-dosage$/i.test(path)) return !writing && grant(null);
    return !writing && (path === '' || uuid.test(path) || /^\/references\/(?:patients|doctors|mrs|allergens)$/.test(path)) && grant(null);
  }
  if (['purchase-orders', 'purchase-received'].includes(resource)) {
    if (path === '/overview') return grant('analytics');
    if (resource === 'purchase-received' && ((path === '/batch-settings' && !writing) || path === '/batch-allocations')) return grant(['add', 'edit']);
    if (path === '/export') return grant('export');
    if (path === '/activity') return grant('activity');
    if (path === '/analytics') return grant('analytics');
    if (/\/documents$/.test(path)) return !writing && grant('print');
    if (/\/history$/.test(path)) return !writing && grant('history');
    if (writing && (path === '' || path === '/preview')) return grant('add');
    if (writing && /\/(?:edit|preview)$/.test(path)) return grant('edit');
    if (writing && /\/delete$/.test(path)) return grant('delete');
    if (/^\/requests\/[0-9a-f-]{36}$/i.test(path)) return grant(['add', 'edit', 'delete']);
    return !writing && (path === '' || uuid.test(path) || ['/overview', '/filter-options'].includes(path)
      || /^\/(?:references|filter-options)\/(?:vendors|locations|products|staff|orders)$/.test(path)
      || /^\/sources\/[0-9a-f-]{36}$/i.test(path)) && grant(null);
  }
  return false;
};

// Paths a restricted staff identity may mount. Everything else is redirected
// to /admin before any unrelated screen renders.
export const STAFF_PATHS = Object.freeze(['/admin', '/admin/masters/zones', '/admin/masters/import/zone']);
export const staffPathAllowed = (path, user) => {
  if (/^\/admin\/masters\/patients\/[0-9a-f-]{36}\/360$/i.test(path)) return canViewMaster(user, 'patient');
  if (path === '/admin') return true;
  if (path === '/admin/reports') return Object.values(REPORT_SLUG_RESOURCES).some((resource) => canReadResource(user, resource));
  if (/^\/admin\/masters\/patients\/[0-9a-f-]{36}\/dosage-history$/i.test(path)) return hasCapability(user, 'patient_dosage_history', 'view');
  if (/^\/admin\/masters\/doctors\/[0-9a-f-]{36}\/payments$/i.test(path)) return hasCapability(user, 'doctor_payment_history', 'view');
  if (path === '/admin/masters/products/assemble') return hasCapability(user, 'product', 'assemble');
  const stellergo = /^\/admin\/stellergo-kit-test(?:\/(.*))?$/.exec(path);
  if (stellergo) {
    const tail = stellergo[1] || '';
    const action = tail === 'new' || tail === 'allergens/new' ? 'add' : tail === 'allergens/import' ? 'import'
      : /\/edit$/.test(tail) || /^allergens\/[^/]+$/.test(tail) ? 'edit' : null;
    return action ? hasCapability(user, 'stellergo', action) : canReadResource(user, 'stellergo');
  }
  if (path === '/admin/settings') return true; // Personal/browser preferences require no cross-user grant.
  if (path === '/admin/best-practices') return hasCapability(user, 'best_practices', 'manage');
  if (path === '/admin/masters') return MASTER_CATALOGUE.some(master => canViewMaster(user, master.key));
  if (path === '/admin/email-logs') return canReadCommunicationLogs(user);
  if (ADMIN_CAPABILITY_PATHS[path]) return canReadResource(user, ADMIN_CAPABILITY_PATHS[path]);
  if (path === '/admin/masters/import/pricing-rules') return hasCapability(user, 'pricing_rule', 'import');
  if (path.startsWith('/admin/pricing-rules/')) return path === '/admin/pricing-rules/import'
    ? hasCapability(user, 'pricing_rule', 'import') : hasCapability(user, 'pricing_rule', 'edit');
  if (path === '/admin/inventory/in-house-stock/new') return hasCapability(user, 'in_house_stock', 'add');
  if (['/admin/orders/drafts', '/admin/orders/immunotherapy/drafts'].includes(path)) {
    return ['immunotherapy', 'kits', 'lupin', 'spt'].some((kind) => canReadResource(user, kind));
  }
  if (path === '/admin/languages') return canViewMaster(user, 'language');
  if (path === '/admin/staff') return canReadResource(user, 'staff');
  if (path === '/admin/staff-access') return hasCapability(user, 'staff_access', 'view');
  if (path === '/admin/roles-permissions') return canReadResource(user, 'role') || hasCapability(user, 'permissions', 'view');
  const workflow = /^\/admin\/(inventory|orders)\/([^/]+)(?:\/([^/]+))?(?:\/(edit))?$/.exec(path);
  if (workflow) {
    const resource = ({
      'purchase-orders': 'purchase_order', 'purchase-received': 'purchase_received',
      'stock-status': 'stock_status', 'consumption': 'stock_status', 'manual-adjustments': 'stock_status',
      'low-stock-alerts': 'stock_status', 'move-stocks': 'stock_movement',
      immunotherapy: 'immunotherapy', spt: 'spt', 'kits-consumables': 'kits', lupin: 'lupin',
    })[workflow[2]];
    if (!resource) return false;
    // Stock details are read-only and use the same grants as the listing.
    // Let the page explain malformed identities without granting a write path.
    if (workflow[2] === 'manual-adjustments') {
      if (workflow[3] === 'import') return !workflow[4] && hasCapability(user, 'stock_status', 'adjustment_import');
      return !workflow[3] && !workflow[4]
        && ['adjustment_edit', 'adjustment_create', 'adjustment_import'].some((action) => hasCapability(user, 'stock_status', action));
    }
    if (workflow[2] === 'consumption') return !workflow[3] && !workflow[4] && (hasCapability(user, 'stock_status', 'consumption') || hasCapability(user, 'stock_status', 'consumption_edit'));
    if (workflow[2] === 'stock-status' && workflow[3] === 'consumption') return hasCapability(user, 'stock_status', 'consumption') || hasCapability(user, 'stock_status', 'consumption_edit');
    if (workflow[2] === 'stock-status') return !workflow[4] && canReadResource(user, 'stock_status');
    if (!workflow[3]) return canReadResource(user, resource);
    if (workflow[2] === 'immunotherapy' && workflow[3] === 'drafts' && !workflow[4]) return hasCapability(user, resource, 'add');
    if (workflow[3] === 'new') return hasCapability(user, resource, resource === 'stock_movement' ? 'create' : 'add');
    if (!/^[0-9a-f-]{36}$/i.test(workflow[3])) return false;
    return workflow[4] ? hasCapability(user, resource, 'edit') : canReadResource(user, resource);
  }
  const imported = /^\/admin\/masters\/import\/([^/]+)$/.exec(path);
  if (imported) {
    const master = MASTER_CATALOGUE.find((item) => item.import === imported[1]);
    return Boolean(master && hasMasterPermission(user, master.key, 'import'));
  }
  if (/^\/admin\/masters\/opening-stock\/[0-9a-f-]{36}\/edit$/i.test(path)) return hasCapability(user, 'opening_stock', 'edit');
  const match = /^\/admin\/masters\/([^/]+)(?:\/([^/]+))?$/.exec(path);
  if (!match) return false;
  const master = MASTER_CATALOGUE.find((item) => item.path === match[1]);
  if (!master) return false;
  if (!match[2]) return canViewMaster(user, master.key);
  if (match[2] === 'new') return hasMasterPermission(user, master.key, 'add');
  if (match[2] === 'import' && ['patient', 'opening_stock'].includes(master.key)) return hasMasterPermission(user, master.key, 'import');
  return /^[0-9a-f-]{36}$/.test(match[2]) && canViewMaster(user, master.key);
};
