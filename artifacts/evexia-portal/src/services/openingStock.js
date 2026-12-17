import { getSession, openingStockEditAvailability, openingStockRequest as request } from '../auth/adminSession.js';

const clean = (params) => Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== '' && v != null && (!Array.isArray(v) || v.length > 0)));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const listOpenings = (params, signal) => request('', { params: clean(params), signal });
export const listItemReferences = (_kind, params, signal) => request('/references/items', { params: clean(params), signal });
export const listOpeningFilterReferences = (kind, params, signal) => {
  if (!['categories', 'allergens'].includes(kind)) throw new Error('Unsupported opening stock filter directory.');
  return request(`/filter-references/${kind}`, { params: clean(params), signal });
};
export const getOpening = (id, signal) => request(`/${id}`, { signal });
export const getOpeningForEdit = async (id, signal) => {
  await openingStockEditAvailability(signal);
  return getOpening(id, signal);
};
export const openingActivity = (id, params, signal) => request(`/${id}/activity`, { params: clean(params), signal });
export const openingAnalytics = (id, signal) => request(`/${id}/analytics`, { signal });
export const previewOpening = (body) => request('/preview', { body });
export const commitOpening = (body) => request('', { body });
export const previewOpeningEdit = async (id, body) => {
  await openingStockEditAvailability();
  return request(`/${id}/edit/preview`, { body });
};
export const commitOpeningEdit = (id, body) => request(`/${id}/edit`, { body });
export const reviewImport = (file, signal) => request('/import/review', { file, params: { filename: file.name }, signal });
export const downloadSample = (format) => request('/sample', { params: { format }, download: true });
export const downloadExport = (paramsOrQuery, format) => {
  const filters = typeof paramsOrQuery === 'object' && paramsOrQuery !== null ? paramsOrQuery : { query: paramsOrQuery };
  return request('/export', { params: clean({ ...filters, format }), download: true });
};
export const reconcileOpeningRequest = (key) => request(`/requests/${key}`);

export const newId = () => globalThis.crypto.randomUUID();
export const owner = () => String(getSession()?.user?.id || '');
const journalKey = () => `evexia.opening-stock.pending:${owner()}`;
const notify = () => window.dispatchEvent(new Event('evexia-opening-pending'));

/** Only an opaque owner-bound request identity is stored; drafts stay in memory. */
export function pendingOpening() {
  try {
    if (!owner()) throw new Error();
    const raw = localStorage.getItem(journalKey());
    if (raw === null) return null;
    const item = JSON.parse(raw);
    if (item.owner !== owner() || !uuid.test(item.key)) throw new Error();
    if (item.intent != null && !['create', 'import', 'edit'].includes(item.intent)) throw new Error();
    if (item.intent === 'edit' && !uuid.test(item.recordId || '')) throw new Error();
    return item;
  } catch { throw new Error('Opening stock retry identity is unavailable. Restore browser storage/session access; do not start a replacement save until the previous outcome is checked.'); }
}
export async function rememberOpening(key, intent = {}) {
  const o = owner();
  if (!o || !navigator.locks) throw new Error('A safe save needs browser storage and Web Locks. Nothing was sent.');
  await navigator.locks.request(`evexia-opening-stock:${o}`, () => {
    const previous = pendingOpening();
    if (owner() !== o || (previous && previous.key !== key)) throw new Error('Another opening stock save is unresolved. Check its outcome before saving again.');
    localStorage.setItem(journalKey(), JSON.stringify({ owner: o, key, ...intent }));
    notify();
  });
}
export async function forgetOpening(key) {
  const o = owner();
  if (!o || !navigator.locks) throw new Error('Retry storage unavailable; check the outcome before a new save.');
  await navigator.locks.request(`evexia-opening-stock:${o}`, () => {
    if (owner() !== o || pendingOpening()?.key !== key) throw new Error('Retry identity changed.');
    localStorage.removeItem(journalKey());
    notify();
  });
}
export async function journaled(key, send, intent = { intent: 'create' }) {
  await rememberOpening(key, intent);
  let result;
  try { result = await send(); } catch (e) { e.uncertain = true; throw e; }
  try { await forgetOpening(key); } catch (e) { e.uncertain = true; e.saved = result; throw e; }
  return result;
}
export async function reconcileKey(key) {
  const pending = pendingOpening();
  if (!pending || pending.key !== key) throw new Error('Retry identity changed. Check the current pending save.');
  const r = await reconcileOpeningRequest(key);
  if (!r || !['committed', 'not_committed'].includes(r.state)) throw new Error('The server returned an unclear outcome. Retry the check.');
  await forgetOpening(key);
  return { ...r, key, intent: pending.intent || 'legacy', recordId: pending.recordId };
}

const RATE_RE = /^\d{1,12}(?:\.\d{1,6})?$/;
const MAX_RATE_CENTS = 99999999999999n;
const split = (v) => { const [a, b = ''] = String(v).trim().split('.'); return [a, b]; };
/** Exact half-up rounding of a nonnegative decimal string to two places, in cents. */
const toCents = (v) => { const [a, b] = split(v); const f = (b + '000000').slice(0, 6); return (BigInt(a) * 1000000n + BigInt(f) + 5000n) / 10000n; };
export const validRate = (v) => RATE_RE.test(String(v).trim()) && toCents(v) <= MAX_RATE_CENTS;
import { normalizeQuantity } from './quantities.js';
export function validQuantity(v, kind) {
  const s = String(v).trim();
  try { normalizeQuantity(s, { positive: true, whole: kind === 'combo' }); return true; } catch { return false; }
}
const group = (digits) => BigInt(digits).toLocaleString('en-IN');
const valid = (v) => typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v.trim());
const formatCents = (c) => `INR ${group(String(c / 100n))}.${String(c % 100n).padStart(2, '0')}`;
/** Unit rate: exactly two decimals, half-up, no floating point. */
export const money = (v) => {
  if (!valid(v)) return 'Not set';
  return formatCents(toCents(v));
};
/** Operational opening value: exactly two places, exact half-up. */
export const valueMoney = (v) => {
  return money(v);
};
/** Exact sum of nonnegative decimal strings, rounded half-up to two decimals, no floating point. */
export const sumMoney = (values) => {
  const parts = [];
  let scale = 2;
  for (const v of values || []) {
    if (!valid(v)) continue;
    const [a, b] = split(v);
    if (b.length > scale) scale = b.length;
    parts.push([a, b]);
  }
  let total = 0n;
  const pow = 10n ** BigInt(scale);
  for (const [a, b] of parts) {
    total += BigInt(a) * pow + BigInt(b.padEnd(scale, '0'));
  }
  if (scale === 2) return formatCents(total);
  const divisor = 10n ** BigInt(scale - 2);
  return formatCents((total + divisor / 2n) / divisor);
};
export const locationLabel = (l) => l?.id ? l.name : 'Unallocated';
