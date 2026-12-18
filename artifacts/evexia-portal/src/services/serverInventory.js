import { presentExportTable } from './exportDatePresentation.js';
import { quantityHundredths, displayQuantity } from './quantities.js';
import { formatAllergenConcentration } from './allergenConcentrations.js';
import { getSession, inventoryRequest as request } from '../auth/adminSession.js';
import { orderConsumptionSchemas } from '@workspace/api-zod';

export const UNIT = 'ml';
export const STOCK_STATUSES = [
  { value: 'all', label: 'All statuses' },
  { value: 'in_stock', label: 'Physical stock present' },
  { value: 'out_of_stock', label: 'No displayed physical stock' },
  { value: 'stock_alert', label: 'Physical stock at/below threshold' },
];
export const STOCK_QUANTITY_SCOPE = 'Displayed physical stock includes usable stock, remaining unknown-expiry opening stock (including Unallocated balances), and unexpired in-house reserves (reserve only; 0.00 usable). Other unusable stock is excluded. Unknown-expiry allergen openings and in-house reserves cannot be issued or consumed directly. Usable quantity does not authorize use of Unallocated stock. Filters compare displayed physical quantity; operational low-stock alerts remain based on usable stock. Allergen stock becomes unusable at 00:00 Asia/Kolkata on its expiry date.';
export const stockItemTypeLabel = (itemKind) => (
  itemKind === 'combo' ? 'Assembled combo'
    : itemKind === 'in_house_reserve' ? 'In-house reserve'
      : 'Individual allergen'
);
const clean = (params) => Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== '' && v != null && !(Array.isArray(v) && !v.length)));

export const listStock = (params, signal) => request('/stock', { params: clean({ ...params, product_ids: params?.product_ids?.join?.(',') ?? params?.product_ids }), signal });
export const stockHistory = (id, params, signal) => request(`/stock/${id}/history`, { params: clean(params), signal });
export async function listOrderConsumption(params, signal) {
  const sent = clean({ ...params, offset: params?.offset ?? 0, limit: Math.min(25, Number(params?.limit) || 25) });
  const response = await request('/consumption', { params: sent, signal });
  try {
    const data = orderConsumptionSchemas.ListOrderConsumptionResponse.parse(response);
    if (![data.total, data.filtered, data.offset, data.limit].every(Number.isSafeInteger)
      || data.total < data.filtered || data.filtered < 0 || data.offset !== sent.offset || data.limit !== sent.limit
      || data.items.length !== Math.max(0, Math.min(data.limit, data.filtered - data.offset))
      || new Set(data.items.map((row) => row.id)).size !== data.items.length) throw new Error();
    for (const row of data.items) {
      const isManual = row.source === 'manual' || row.attribution === 'manual';
      if (![row.allergenId, row.lotId].every((id) => uuid.test(id))
        || (row.locationId !== null && !uuid.test(row.locationId))
        || (row.orderId !== null && !uuid.test(row.orderId))
        || !row.allergenName || !row.locationName
        || (!isManual && (!row.orderId || !row.orderNumber || (row.attribution === 'unavailable') !== (row.suborder === null)))
        || !/^\d+\.\d{2}$/.test(row.quantity)) throw new Error();
      displayQuantity(row.quantity);
    }
    return data;
  } catch {
    throw new Error('Consumption returned unreadable information. No partial result is shown. Retry or ask the operator to reconcile the saved evidence.');
  }
}
export const orderConsumptionFilters = (params, signal) => request('/consumption/filter-options', { params: clean(params), signal });
export const exportOrderConsumption = (params, signal) => request('/consumption/export', { params: clean(params), download: true, signal });
export const manualConsumptionChoices = (allergenId, signal) => request('/consumption/choices', { params: clean({ allergen_id: allergenId || undefined }), signal });
export const createManualConsumption = (body) => request('/consumption/manual', { body });
export const editManualConsumption = (id, body) => request(`/consumption/manual/${id}/edit`, { body });
export const listAdjustments = (params, signal) => request('/adjustments', { params: clean(params), signal });
export const adjustmentFilters = (params, signal) => request('/adjustments/filter-options', { params: clean(params), signal });
export const exportAdjustments = (params, signal) => request('/adjustments/export', { params: clean(params), download: true, signal });
export const downloadAdjustmentSample = (signal) => request('/adjustments/sample', { download: true, signal });
export const reviewAdjustmentImport = (file, signal) => request('/adjustments/import/review', { file, params: { filename: file.name }, signal });
export const commitAdjustmentImport = (file, digest, signal) => request('/adjustments/import/commit', { file, params: { filename: file.name, digest, confirm: true }, signal });
export const getAdjustment = (id, signal) => request(`/adjustments/${id}`, { signal });
export const isReserveLine = (lot) => lot?.sourceKind === 'reserve' || lot?.source === 'in_house_reserve' || lot?.reserveOnly === true;
export const isDilutedLot = (lot) => Boolean(lot?.reserveId) && lot?.sourceKind !== 'reserve' && lot?.source !== 'in_house_reserve' && !lot?.reserveOnly;
/** Actual batch concentration only; never derived from the current catalogue. */
export const concentrationLabel = (value) => (value == null || String(value).trim() === '' ? 'Concentration unavailable' : formatAllergenConcentration(value));
export const DILUTION_FACTORS = [2, 5, 10];
export const lotOriginLabel = (lot) => isReserveLine(lot)
  ? `In-house reserve${lot.reserveId ? ` ${lot.reserveId}` : ''} (reserve only, not inventory)`
  : isDilutedLot(lot) ? `In-house dilution from reserve ${lot.reserveId}`
  : lot.source === 'adjustment'
  ? `Manual adjustment${lot.adjustmentId ? ` ${lot.adjustmentId}` : ''}`
  : lot.source === 'opening' ? `Opening stock${lot.openingId ? ` ${lot.openingId}` : ''}`
  : lot.receiptNumber || (lot.itemKind === 'combo' ? 'Assembled combo' : 'Receipt unavailable');
export const listReference = (kind, params, signal) => request(`/references/${kind}`, { params: clean(params), signal });
export const listMovements = (params, signal) => request('/movements', { params: clean({ ...params, allergen_ids: params?.allergen_ids?.join?.(',') ?? params?.allergen_ids }), signal });
export const getMovement = (id, signal) => request(`/movements/${id}`, { signal });
export const previewMovement = (body) => request('/movements/preview', { body });
export const saveMovement = (body) => request('/movements', { body });
export const previewMovementEdit = (id, body) => request(`/movements/${id}/edit/preview`, { body });
export const saveMovementEdit = (id, body) => request(`/movements/${id}/edit`, { body });
export const reconcileMovement = (key) => request(`/requests/${key}`);

export const INVENTORY_INITIALIZATION_GUIDANCE = 'Receipt initialization needs administrator/operator review before inventory can be used. Ask an administrator to have the operator review the read-only initialization report and follow the controlled receipt-initialization procedure in docs/live-inventory.md. Retrying does not initialize receipts. Your draft is preserved; keep this page open.';

export const newKey = () => globalThis.crypto.randomUUID();
export const ownerMove = () => String(getSession()?.user?.id || '');
const journalKey = () => `evexia.move.pending:${ownerMove()}`;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only an opaque owner-bound retry identity is persisted. Drafts stay in memory. */
export function pendingMove() {
  try {
    if (!ownerMove()) throw new Error();
    const raw = localStorage.getItem(journalKey());
    if (raw === null) return null;
    const item = JSON.parse(raw);
    if (item.owner !== ownerMove() || !uuid.test(item.key)) throw new Error();
    return item;
  } catch { throw new Error('Movement retry identity is unavailable. Restore browser storage/session access; do not start a replacement save until the previous outcome is checked.'); }
}
export async function rememberMove(key) {
  const owner = ownerMove();
  if (!owner || !navigator.locks) throw new Error('A safe save needs browser storage and Web Locks. Nothing was sent.');
  await navigator.locks.request(`evexia-move:${owner}`, () => {
    const previous = pendingMove();
    if (ownerMove() !== owner || (previous && previous.key !== key)) throw new Error('Another movement save is unresolved. Check its outcome before saving again.');
    localStorage.setItem(journalKey(), JSON.stringify({ owner, key }));
  });
}
export async function forgetMove(key) {
  const owner = ownerMove();
  if (!owner || !navigator.locks) throw new Error('Retry storage unavailable; check the outcome before a new save.');
  await navigator.locks.request(`evexia-move:${owner}`, () => {
    if (ownerMove() !== owner || pendingMove()?.key !== key) throw new Error('Retry identity changed.');
    localStorage.removeItem(journalKey());
  });
}

/** Compatibility scale: canonical hundredths × 10, not higher-precision stock. */
export const milli = (v) => {
  try { return quantityHundredths(String(v ?? '').trim()) * 10n; } catch { return null; }
};
export const MAX_MILLI = 1000000000n;
export function validateLines(lines) {
  const errors = {};
  let count = 0;
  lines.forEach(({ lot, quantity }) => {
    const n = milli(quantity), a = milli(lot.available);
    if (n === null || n <= 0n) errors[lot.id] = 'Enter a positive quantity; up to six source decimals round half-up to two places, at least 0.01.';
    else if (n > MAX_MILLI) errors[lot.id] = 'Quantity cannot exceed 1000000.';
    else if (a !== null && n > a) errors[lot.id] = `Quantity exceeds available ${lot.available}.`;
    else count++;
  });
  return { errors, count };
}
export function sumMilli(values) {
  const total = values.reduce((s, v) => s + (milli(v) ?? 0n), 0n);
  return displayQuantity(`${total / 1000n}.${String(total % 1000n).padStart(3, '0')}`);
}

export const formatPrice = (v) => v == null || v === '' || Number.isNaN(Number(v)) ? 'Not set'
  : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(v));

export const dayStartISO = (d) => `${d}T00:00:00.000Z`;
export function dayEndExclusiveISO(d) {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day + 1)).toISOString();
}

const cell = (value) => {
  const text = String(value ?? '');
  const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};
export function exportStockCSV(rows, { asOf, coverage }, preferences) {
  const header = ['Product ID', 'Item type', 'Product', 'Concentration', 'Category', 'Displayed physical quantity', 'Unit', 'State', 'As of (UTC)', 'Sales', 'Openings', 'Usable quantity', 'Unknown-expiry opening quantity (not usable)', 'Displayed physical Unallocated quantity', 'Quantity scope'];
  const records = rows.map((r) => [r.productId, stockItemTypeLabel(r.itemKind), r.name, formatAllergenConcentration(r.concentration), r.category, r.physicalQuantity, r.unit, r.state, asOf,
    coverage?.sales || 'unavailable', coverage?.openings || 'outside coverage', r.quantity, r.unknownExpiryOpeningQuantity, r.physicalUnallocatedQuantity, STOCK_QUANTITY_SCOPE]);
  return '\uFEFF' + presentExportTable(header, records, { timestampColumns: [8] }, preferences)
    .map((c) => c.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** Stock ledger and manual adjustments. */
export const stockLedger = (id, params, signal) => request(`/stock/${id}/ledger`, { params: clean(params), signal });
export const adjustmentChoices = (id, signal) => request(`/stock/${id}/adjustment-choices`, { signal });
export const previewAdjustment = (body) => request('/adjustments/preview', { body });
export const saveAdjustment = (body) => request('/adjustments', { body });
export const previewAdjustmentEdit = (id, body) => request(`/adjustments/${id}/edit/preview`, { body });
export const saveAdjustmentEdit = (id, body) => request(`/adjustments/${id}/edit`, { body });
export const reconcileAdjustment = (key) => request(`/adjustment-requests/${key}`);
export const isSuperAdmin = () => getSession()?.user?.identity_kind === 'super_admin';
export const LEDGER_TYPES = [
  { value: '', label: 'All transaction types' }, { value: 'opening', label: 'Opening stock' }, { value: 'receipt', label: 'Receipt' },
  { value: 'receipt_correction', label: 'Receipt correction' }, { value: 'transfer', label: 'Transfer' }, { value: 'allocation', label: 'Allocation' },
  { value: 'assembly_consumption', label: 'Assembly consumption' }, { value: 'adjustment', label: 'Manual adjustment' },
  { value: 'disposal', label: 'Expired-stock disposal' },
  { value: 'dilution', label: 'In-house dilution' },
  { value: 'precision', label: 'Two-decimal precision boundary' }, { value: 'order_consumption', label: 'Approved order consumption' },
  { value: 'manual_consumption', label: 'Manual consumption' },
  { value: 'order_cancellation', label: 'Cancelled order restoration' },
];
export const typeLabel = (t) => LEDGER_TYPES.find((o) => o.value === t)?.label || String(t || 'Entry');
const adjKey = () => `evexia.adjust.pending:${ownerMove()}`;
export function pendingAdjustment() {
  try {
    if (!ownerMove()) throw new Error();
    const raw = localStorage.getItem(adjKey());
    if (raw === null) return null;
    const item = JSON.parse(raw);
    if (item.owner !== ownerMove() || !uuid.test(item.key)) throw new Error();
    return item;
  } catch { throw new Error('Adjustment retry identity is unavailable. Restore browser storage/session access; do not start a replacement save until the previous outcome is checked.'); }
}
export async function rememberAdjustment(key) {
  const owner = ownerMove();
  if (!owner || !navigator.locks) throw new Error('A safe save needs browser storage and Web Locks. Nothing was sent.');
  await navigator.locks.request(`evexia-adjust:${owner}`, () => {
    const previous = pendingAdjustment();
    if (ownerMove() !== owner || (previous && previous.key !== key)) throw new Error('Another adjustment save is unresolved. Check its outcome before saving again.');
    localStorage.setItem(adjKey(), JSON.stringify({ owner, key }));
  });
}
export async function forgetAdjustment(key) {
  const owner = ownerMove();
  if (!owner || !navigator.locks) throw new Error('Retry storage unavailable; check the outcome before a new save.');
  await navigator.locks.request(`evexia-adjust:${owner}`, () => {
    if (ownerMove() !== owner || pendingAdjustment()?.key !== key) throw new Error('Retry identity changed.');
    localStorage.removeItem(adjKey());
  });
}

/** Allergen expiry and disposal (Super Admin). Values are exact decimal strings; never parsed as Number. */
export const EXPIRY_LIMIT = 25;
export const listExpiry = (params, signal) => request('/expiry', { params: clean(params), signal });
export const reconcileExpiryRead = (params, signal) => request('/expiry/reconcile', { params: clean(params), signal });
export const reviewDisposal = (body) => request('/expiry/review', { body });
export const saveDisposal = (body) => request('/expiry/disposals', { body });
export const reviewEarlyFlush = (body) => request('/expiry/early-flush/review', { body });
export const saveEarlyFlush = (body) => request('/expiry/early-flush', { body });
export const listFinished = (params, signal) => request('/expiry/finished', { params: clean(params), signal });
export const getFinished = (id, signal) => request(`/expiry/finished/${id}`, { signal });
export const reviewFinishedDisposal = (body) => request('/expiry/finished/review', { body });
export const saveFinishedDisposal = (body) => request('/expiry/finished/disposals', { body });
export const saveExpiryCost = (body) => request('/expiry/costs', { body });
export const expiryRequestOutcome = (key) => request(`/expiry/requests/${key}`);
/** Unit cost: up to 9 integer and 6 fractional digits, plain decimal. */
export const validUnitCost = (v) => /^(?:0|[1-9]\d{0,8})(?:\.\d{1,6})?$/.test(String(v ?? '').trim());
export const isZeroCost = (v) => /^0(?:\.0+)?$/.test(String(v ?? '').trim());
/** Provenance is free text: the documented source of the cost (invoice reference, manufacturing worksheet). */
export const provenanceLabel = (v) => (v == null || String(v).trim() === '' ? 'Source not recorded' : String(v));
export const validProvenance = (v) => { const t = String(v ?? '').trim(); return t.length >= 3 && t.length <= 1000; };
/** Shows the server string verbatim with an INR marker; no float rounding. */
export const inr = (v) => (v == null || v === '' ? 'Cost unavailable' : `INR ${v}`);
export const EXPIRY_PENDING_EVENT = 'evexia:expiry-pending';
const expiryKey = () => `evexia.expiry.pending:${ownerMove()}`;
export function pendingExpiry() {
  try {
    if (!ownerMove()) throw new Error();
    const raw = localStorage.getItem(expiryKey());
    if (raw === null) return null;
    const item = JSON.parse(raw);
    if (item.owner !== ownerMove() || !uuid.test(item.key)) throw new Error();
    return item;
  } catch { throw new Error('Expiry save retry identity is unavailable. Restore browser storage/session access; do not start a replacement save until the previous outcome is checked.'); }
}
export async function rememberExpiry(key, kind) {
  const owner = ownerMove();
  if (!owner || !navigator.locks) throw new Error('A safe save needs browser storage and Web Locks. Nothing was sent.');
  await navigator.locks.request(`evexia-expiry:${owner}`, () => {
    const previous = pendingExpiry();
    if (ownerMove() !== owner || (previous && previous.key !== key)) throw new Error('Another expiry save is unresolved. Check its outcome before saving again.');
    localStorage.setItem(expiryKey(), JSON.stringify({ owner, key, kind }));
  });
  window.dispatchEvent(new Event(EXPIRY_PENDING_EVENT));
}
export async function forgetExpiry(key) {
  const owner = ownerMove();
  if (!owner || !navigator.locks) throw new Error('Retry storage unavailable; check the outcome before a new save.');
  await navigator.locks.request(`evexia-expiry:${owner}`, () => {
    if (ownerMove() !== owner || pendingExpiry()?.key !== key) throw new Error('Retry identity changed.');
    localStorage.removeItem(expiryKey());
  });
  window.dispatchEvent(new Event(EXPIRY_PENDING_EVENT));
}
/** Journal the opaque key before sending; keep it when the outcome is uncertain so reloads stay blocked. */
export async function journaledExpiry(key, kind, send) {
  await rememberExpiry(key, kind);
  try {
    const result = await send();
    await forgetExpiry(key);
    return result;
  } catch (e) {
    if (e?.ambiguous || !e?.status || e.status >= 500) { e.uncertain = true; throw e; }
    try { await forgetExpiry(key); } catch { e.uncertain = true; }
    throw e;
  }
}
