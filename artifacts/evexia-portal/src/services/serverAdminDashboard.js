import { adminDashboardSchemas } from '@workspace/api-zod';
import { adminDashboardRequest } from '../auth/adminSession.js';
import { cents, fiscalBounds, ratio, salesMoney } from './serverMRSales.js';

export const KINDS = ['IT', 'Kit', 'SPT', 'Lupin'];
export const TYPE_LABELS = { IT: 'Immunotherapy', Kit: 'Kits & Consumables', SPT: 'SPT', Lupin: 'Lupin' };
export const STATUSES = ['Pending', 'In process', 'Shipped', 'Delivered', 'Rejected', 'Returned'];
export const INITIAL_FILTERS = { fy: '', mr: '', zone: '', type: '', status: '' };
export const formatINR = salesMoney;
export const formatCount = (v) => new Intl.NumberFormat('en-IN').format(v);
const MONEY = /^(0|[1-9]\d{0,29})\.\d{2}$/;
const count = (v) => Number.isSafeInteger(v) && v >= 0;
const fail = () => { throw new Error('The dashboard response could not be confirmed. Retry; no estimates are shown.'); };
const sameAmount = (a, b) => a.complete === b.complete && a.amount === b.amount;
const metric = (v) => v && typeof v.complete === 'boolean'
  && (v.complete ? typeof v.amount === 'string' && MONEY.test(v.amount) : v.amount === null);
const fields = ['totalSales', 'grossSales', 'actualSales', 'dueAmount'];
function matchesSum(value, parts) {
  if (!metric(value) || parts.some((p) => !metric(p))) fail();
  if (!parts.length || parts.some((p) => !p.complete)) {
    if (value.complete) fail();
  } else if (!value.complete || cents(value.amount) !== parts.reduce((s, p) => s + cents(p.amount), 0n)) fail();
}
function card(value, label) {
  if (value.label !== label || !count(value.total) || value.byType.length !== 4) fail();
  let sum = 0;
  value.byType.forEach((row, i) => {
    if (row.kind !== KINDS[i] || !count(row.count) || row.percentage !== (
      value.total ? ratio(`${row.count}.00`, `${value.total}.00`) : '0.00')) fail();
    sum += row.count;
  });
  if (sum !== value.total) fail();
}

export async function getAdminDashboard({ filters, search = '', offset = 0, signal }) {
  // Financial evidence is already bounded to 20,000 orders/owners. Retrieve the
  // complete outstanding list in that same snapshot rather than mix pages.
  const limit = 20000;
  const params = { search, offset, limit };
  for (const [from, to] of [['fy', 'start_year'], ['mr', 'mr_id'], ['zone', 'zone_id'], ['type', 'kind'], ['status', 'status']]) {
    if (filters[from]) params[to] = filters[from];
  }
  const raw = await adminDashboardRequest('/report', { params, signal });
  const parsed = adminDashboardSchemas.AdminDashboardReportResponse.safeParse(raw);
  if (!parsed.success) fail();
  const data = parsed.data;
  const f = data.filters;
  if (!Number.isInteger(f.startYear) || f.startYear < 1 || f.startYear > 9998
      || !Number.isInteger(data.currentYear) || data.currentYear < 1 || data.currentYear > 9998
      || f.startYear !== (filters.fy ? Number(filters.fy) : data.currentYear)
      || f.mrId !== (filters.mr || null) || f.zoneId !== (filters.zone || null)
      || f.kind !== (filters.type || null) || f.status !== (filters.status || null)) fail();
  const dates = fiscalBounds(f.startYear, 'all');
  if (data.dateFrom !== dates[0] || data.dateTo !== dates[1] || !Number.isFinite(Date.parse(data.asOf))
      || !data.scope.length || !data.directory.scope
      || ['products', 'doctors', 'patients', 'mrs'].some((k) => !count(data.directory[k]))) fail();
  card(data.orders, 'Total Orders');
  if (data.statuses.length !== 6) fail();
  data.statuses.forEach((row, i) => card(row, STATUSES[i]));
  KINDS.forEach((k, i) => {
    if (data.statuses.reduce((sum, row) => sum + row.byType[i].count, 0) !== data.orders.byType[i].count) fail();
    if (f.kind && f.kind !== k && data.orders.byType[i].count) fail();
  });
  if (data.byType.length !== 4) fail();
  data.byType.forEach((row, i) => {
    if (row.kind !== KINDS[i] || row.orders !== data.orders.byType[i].count || !metric(row.achieved)) fail();
    if (['Kit', 'SPT'].includes(row.kind)) {
      if (row.state !== 'configured' || !row.totals || fields.some((k) => !metric(row.totals[k]))) fail();
      if (row.kind === 'SPT' && fields.slice(0, 3).some((k) => !sameAmount(row.totals[k], row.totals.totalSales))) fail();
    } else if (row.state !== 'unconfigured' || row.totals !== null) fail();
  });
  const selected = data.byType.filter((row) => !f.kind || row.kind === f.kind);
  const configured = selected.filter((r) => r.state === 'configured');
  fields.forEach((field) => matchesSum(data.totals[field], configured.map((r) => r.totals[field])));
  matchesSum(data.achieved, selected.map((r) => r.achieved));
  if (data.monthly.length !== 12) fail();
  data.monthly.forEach((row, i) => {
    const month = `${String(f.startYear + (i >= 9 ? 1 : 0)).padStart(4, '0')}-${String((i + 3) % 12 + 1).padStart(2, '0')}`;
    if (row.month !== month || !metric(row.sales)) fail();
  });
  matchesSum(data.totals.totalSales, data.monthly.map((m) => m.sales));
  const dose = data.doses;
  if (['primary', 'booster', 'unclassified', 'unavailable'].some((k) => !count(dose[k]))
      || dose.primary + dose.booster + dose.unclassified + dose.unavailable !== data.orders.byType[0].count
      || dose.complete !== (dose.unavailable === 0)) fail();
  const due = data.mrDue;
  if (due.offset !== offset || due.limit !== limit || due.search !== search || !sameAmount(due.aggregate, data.totals.dueAmount)
      || (due.complete ? !count(due.total) || due.total > 20000 || due.items.length !== Math.min(limit, Math.max(0, due.total - offset))
        : due.total !== null || due.items.length !== 0)) fail();
  const seen = new Set();
  due.items.forEach((row, i) => {
    if (!/^[0-9a-f-]{36}$/i.test(row.id) || !row.name.trim() || seen.has(row.id) || !metric(row.due)
        || !row.due.complete || cents(row.due.amount) <= 0n
        || (i && cents(due.items[i - 1].due.amount) < cents(row.due.amount))) fail();
    seen.add(row.id);
  });
  return data;
}

export async function getAdminDashboardOptions({ resource, query = '', cursor, signal }) {
  const raw = await adminDashboardRequest('/options', { params: { resource, query, ...(cursor ? { cursor } : {}) }, signal });
  const parsed = adminDashboardSchemas.AdminDashboardOptionsResponse.safeParse(raw);
  if (!parsed.success) fail();
  const data = parsed.data;
  if (data.resource !== resource || data.items.length > 50 || !count(data.currentYear)
      || data.currentYear < 1 || data.currentYear > 9998) fail();
  const seen = new Set();
  data.items.forEach((row) => {
    if (!row.label.trim() || !row.value || seen.has(row.value)
        || (resource === 'years' ? !/^[1-9]\d{0,3}$/.test(row.value) || Number(row.value) > 9998
          : !/^[0-9a-f-]{36}$/i.test(row.value))) fail();
    seen.add(row.value);
  });
  return data;
}
