import { mrSalesRequest } from '../auth/adminSession.js';
import { FINANCIAL_FIELDS, validateAchievement, validateFinancialAmounts } from './serverMRDashboard.js';
import { cents, fiscalBounds } from './serverMRSales.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONEY = /^-?(0|[1-9]\d{0,29})\.\d{2}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PERIODS = ['all', 'Q1', 'Q2', 'Q3', 'Q4'];
const KINDS = ['IT', 'Kit', 'SPT', 'Lupin'];
const STATUSES = ['Pending', 'In process', 'Shipped', 'Delivered', 'Rejected', 'Returned'];
export const REPORT_LIMIT = 5;
export const REPORT_ORDER_LIMIT = 10;
const count = (v) => Number.isSafeInteger(v) && v >= 0;
const text = (v) => typeof v === 'string' && v.trim() !== '';
const money = (v) => typeof v === 'string' && MONEY.test(v);
const gaps = (row) => count(row.awaitingPrice) && typeof row.needsReview === 'boolean';
const fail = () => { throw new Error('Reporting MRs could not be confirmed. Retry; no estimated figures are shown.'); };

export async function getDirectReportsAvailability({ mrId, signal }) {
  const data = await mrSalesRequest('/direct-reports/availability', { signal });
  if (!data || typeof mrId !== 'string' || !UUID.test(mrId) || data.mrId !== mrId
    || typeof data.available !== 'boolean') fail();
  return { available: data.available };
}

// A total is complete only when every part is, and then equals their exact sum.
function confirmSum(total, parts) {
  const complete = parts.every((part) => part.complete);
  if (total.complete !== complete
    || (complete && cents(total.amount) !== parts.reduce((sum, part) => sum + cents(part.amount), 0n))) fail();
}

function confirmReport(row, year, period) {
  if (!gaps(row) || !Array.isArray(row.types) || row.types.length !== KINDS.length
    || !Array.isArray(row.quarters) || row.quarters.length !== 4) fail();
  row.types.forEach((type, i) => {
    if (!type || type.kind !== KINDS[i] || !count(type.orders) || !gaps(type)) fail();
    validateFinancialAmounts(type.totals);
  });
  validateFinancialAmounts(row.totals);
  FINANCIAL_FIELDS.forEach((field) => confirmSum(row.totals[field], row.types.map((type) => type.totals[field])));
  validateAchievement(row.achievement, year, period);
  row.quarters.forEach((quarter, i) => validateAchievement(quarter, year, `Q${i + 1}`));
}

function confirmTeam(team, total) {
  if (!team || !gaps(team) || !team.sales || typeof team.sales.complete !== 'boolean'
    || (team.sales.complete ? !money(team.sales.amount) : team.sales.amount !== null)
    || !(team.achievement === null || money(team.achievement))
    || typeof team.achievementComplete !== 'boolean' || (team.achievement === null && team.achievementComplete)
    || !count(team.unavailableOrders) || !count(team.missingTargets) || team.missingTargets > total
    || (team.target === null ? team.missingTargets !== total : !money(team.target))) fail();
}

export async function getDirectReports({ year = null, period = 'all', offset = 0, mrId, signal }) {
  if (!PERIODS.includes(period) || !count(offset) || offset > 20000) fail();
  const data = await mrSalesRequest('/direct-reports', {
    params: { ...(year == null ? {} : { start_year: year }), period, offset, limit: REPORT_LIMIT }, signal,
  });
  if (!data || typeof mrId !== 'string' || !UUID.test(mrId) || data.mrId !== mrId
    || !Number.isInteger(data.startYear) || data.startYear < 1 || data.startYear > 9998
    || (year != null && data.startYear !== year) || data.period !== period
    || data.offset !== offset || data.limit !== REPORT_LIMIT
    || !count(data.total) || data.total > 20000 || !Array.isArray(data.items)
    || data.items.length !== Math.min(REPORT_LIMIT, Math.max(0, data.total - offset))) fail();
  const dates = fiscalBounds(data.startYear, period);
  if (data.dateFrom !== dates[0] || data.dateTo !== dates[1]) fail();
  confirmTeam(data.team, data.total);
  const seen = new Set();
  for (const row of data.items) {
    if (!row || typeof row.mrId !== 'string' || !UUID.test(row.mrId)
      || row.mrId.toLowerCase() === mrId.toLowerCase() || seen.has(row.mrId.toLowerCase())
      || !text(row.name) || !text(row.accountId) || !['active', 'inactive'].includes(row.status)) fail();
    seen.add(row.mrId.toLowerCase());
    confirmReport(row, data.startYear, period);
  }
  return data;
}

export async function getDirectReportOrders({ reportMrId, year, period, offset = 0, mrId, signal }) {
  if (!UUID.test(reportMrId) || !PERIODS.includes(period) || !count(offset) || offset > 20000) fail();
  const data = await mrSalesRequest(`/direct-reports/${reportMrId}/orders`, {
    params: { start_year: year, period, offset, limit: REPORT_ORDER_LIMIT }, signal,
  });
  if (!data || data.mrId !== mrId || data.reportMrId !== reportMrId || data.startYear !== year
    || data.period !== period || data.offset !== offset || data.limit !== REPORT_ORDER_LIMIT
    || !count(data.total) || data.total > 20000 || !Array.isArray(data.items)
    || data.items.length !== Math.min(REPORT_ORDER_LIMIT, Math.max(0, data.total - offset))) fail();
  const [from, to] = fiscalBounds(year, period);
  for (const row of data.items) {
    if (!row || !text(row.number) || !KINDS.includes(row.kind) || !STATUSES.includes(row.status)
      || !DAY.test(row.date) || row.date < from || row.date > to
      || typeof row.freeKit !== 'boolean' || (row.freeKit && row.kind !== 'Kit')) fail();
  }
  return data;
}
