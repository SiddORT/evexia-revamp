/** Display grouping only: lot identities, never batch names, own allocations. */
import { quantityHundredths, renderHundredths } from './quantities.js';

/** Read-only presence check, without rounding or imposing per-entry quantity limits. */
export function hasRemainingQuantity(value) {
  const text = String(value ?? '');
  return /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text) && /[1-9]/.test(text);
}

/** Saved calendar dates from remaining physical allocations only, not original openings. */
export function stockExpiryPresentation(allocations = []) {
  const remaining = allocations.filter((lot) => hasRemainingQuantity(lot.quantity));
  return {
    dates: [...new Set(remaining.map((lot) => lot.expiryDate).filter(Boolean))].sort(),
    hasUndated: remaining.some((lot) => !lot.expiryDate),
  };
}

export function groupStockLots(allocations = []) {
  const groups = new Map();
  allocations.forEach((allocation, index) => {
    const key = allocation.lotId || `missing-lot-${index}`;
    if (!groups.has(key)) groups.set(key, { key, lot: allocation, allocations: [], total: 0n, complete: true });
    const group = groups.get(key);
    group.allocations.push(allocation);
    const quantity = String(allocation.quantity ?? '');
    try { group.total += quantityHundredths(quantity); } catch { group.complete = false; }
  });
  return [...groups.values()].map(({ total, ...group }) => ({
    ...group,
    quantity: group.complete ? renderHundredths(total) : 'Quantity unavailable',
  }));
}

/** Remaining physical lots grouped by lot identity, earliest expiry date first. */
export function remainingBatchExpiries(allocations = []) {
  const remaining = (allocations || []).filter((lot) => hasRemainingQuantity(lot?.quantity));
  return groupStockLots(remaining).sort((a, b) => {
    const aDate = a.lot.expiryDate || '';
    const bDate = b.lot.expiryDate || '';
    if (aDate && bDate && aDate !== bDate) return aDate.localeCompare(bDate);
    if (aDate && !bDate) return -1;
    if (!aDate && bDate) return 1;
    return String(a.lot.batchNo || '').localeCompare(String(b.lot.batchNo || ''), undefined, { numeric: true, sensitivity: 'base' });
  });
}

/** Explicit saved origin for a physical batch; never infers missing provenance. */
export function batchSourceInfo(lot) {
  if (!lot || typeof lot !== 'object') {
    return { kind: 'unavailable', label: 'Source unavailable', available: false };
  }
  if (lot.sourceKind === 'reserve' || lot.source === 'in_house_reserve' || lot.reserveOnly === true) {
    return { kind: 'reserve', label: 'In-house reserve', available: true };
  }
  if (lot.source === 'in_house_dilution' || Boolean(lot.reserveId)) {
    return { kind: 'dilution', label: 'In-house dilution', available: true };
  }
  if (lot.source === 'adjustment' || Boolean(lot.adjustmentId)) {
    return { kind: 'adjustment', label: 'Manual adjustment', available: true };
  }
  if (lot.source === 'opening' || Boolean(lot.openingId)) {
    return { kind: 'opening', label: 'Opening stock', available: true };
  }
  const receiptNumber = typeof lot.receiptNumber === 'string' ? lot.receiptNumber.trim() : '';
  if (receiptNumber || lot.receiptId || lot.lineId || lot.receivedDate) {
    return { kind: 'pr', label: receiptNumber ? `PR (${receiptNumber})` : 'PR', available: true };
  }
  if (lot.assemblyId || lot.itemKind === 'combo') {
    return { kind: 'combo', label: 'Assembled combo', available: true };
  }
  return { kind: 'unavailable', label: 'Source unavailable', available: false };
}

/** Saved calendar date for a physical batch's entry, without inferring missing dates. */
export function batchRecordedDateInfo(lot, { date, timestampDate }) {
  const { kind } = batchSourceInfo(lot);
  if (kind === 'pr') {
    const formatted = lot?.receivedDate ? date(lot.receivedDate) : '—';
    return formatted !== '—' ? { label: formatted, available: true } : { label: 'Date unavailable', available: false };
  }
  if (kind === 'opening') {
    const formatted = lot?.recordedDate ? date(lot.recordedDate) : '—';
    return formatted !== '—' ? { label: formatted, available: true } : { label: 'Date unavailable', available: false };
  }
  if (kind === 'adjustment' || kind === 'dilution' || kind === 'combo' || kind === 'reserve') {
    const formatted = lot?.originalCreatedAt ? timestampDate(lot.originalCreatedAt) : '—';
    return formatted !== '—' ? { label: formatted, available: true } : { label: 'Date unavailable', available: false };
  }
  const recorded = lot?.recordedDate ? date(lot.recordedDate) : '—';
  if (recorded !== '—') return { label: recorded, available: true };
  const created = lot?.originalCreatedAt ? timestampDate(lot.originalCreatedAt) : '—';
  if (created !== '—') return { label: created, available: true };
  return { label: 'Date unavailable', available: false };
}
