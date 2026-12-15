import { mrSalesRequest } from '../auth/adminSession.js';
import { validateAchievement } from './serverMRDashboard.js';
import { fiscalBounds } from './serverMRSales.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONEY = /^-?(0|[1-9]\d{0,29})\.\d{2}$/;
const PERIODS = ['all', 'Q1', 'Q2', 'Q3', 'Q4'];
export const REPORT_LIMIT = 5;
const count = (v) => Number.isSafeInteger(v) && v >= 0;
const text = (v) => typeof v === 'string' && v.trim() !== '';
const fail = () => { throw new Error('Reporting MRs could not be confirmed. Retry; no estimated figures are shown.'); };

export async function getDirectReportsAvailability({ mrId, signal }) {
  const data = await mrSalesRequest('/direct-reports/availability', { signal });
  if (!data || typeof mrId !== 'string' || !UUID.test(mrId) || data.mrId !== mrId
    || typeof data.available !== 'boolean') fail();
  return { available: data.available };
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
  const seen = new Set();
  const items = data.items.map((row) => {
    if (!row || typeof row.mrId !== 'string' || !UUID.test(row.mrId)
      || row.mrId.toLowerCase() === mrId.toLowerCase() || seen.has(row.mrId.toLowerCase())
      || !text(row.name) || !text(row.accountId) || !['active', 'inactive'].includes(row.status)
      || !row.sales || typeof row.sales.complete !== 'boolean'
      || (row.sales.complete ? !(typeof row.sales.amount === 'string' && MONEY.test(row.sales.amount))
        : row.sales.amount !== null)) fail();
    seen.add(row.mrId.toLowerCase());
    validateAchievement(row.achievement, data.startYear, period);
    const a = row.achievement;
    return { mrId: row.mrId, name: row.name.trim(), accountId: row.accountId.trim(), status: row.status,
      sales: { amount: row.sales.amount, complete: row.sales.complete },
      achievement: { knownSales: a.knownSales, complete: a.complete, unavailableOrders: a.unavailableOrders,
        targetState: a.targetState, target: a.target, ownTarget: a.ownTarget,
        directReportTarget: a.directReportTarget, directReportCount: a.directReportCount,
        remaining: a.remaining, percentage: a.percentage } };
  });
  return { startYear: data.startYear, period, dateFrom: data.dateFrom, dateTo: data.dateTo,
    total: data.total, offset, limit: REPORT_LIMIT, items };
}
