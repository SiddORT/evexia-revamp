// Pure display projection of a saved Immunotherapy order. Never reprices or mutates.
import { parseAmount } from '../../services/serverImmunotherapy.js';
import { pricingRuleDisplay } from '../../services/pricingRuleDisplay.js';

const RESULT = /^\d{1,6}(?:\.\d{1,2})?$/;
const resultKey = (value) => {
  const text = value == null ? '' : String(value);
  if (!RESULT.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
};
// Decimal string (any length, <=2 fraction digits) to exact minor units.
export const toMinor = (value) => {
  if (typeof value !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
};
const minorString = (minor) => `${minor / 100n}.${String(minor % 100n).padStart(2, '0')}`;
const blank = (v) => v === null || v === undefined || v === '';

// Stable descending sort within the saved group; unreadable results sink last.
export function sortByResult(items) {
  return items.map((item, index) => ({ item, index, key: resultKey(item.result) }))
    .sort((a, b) => {
      if (a.key === null || b.key === null) return a.key === b.key ? a.index - b.index : a.key === null ? 1 : -1;
      return a.key === b.key ? a.index - b.index : a.key > b.key ? -1 : 1;
    });
}

const memberIds = (source) => [
  ...(Array.isArray(source?.memberIds) ? source.memberIds : []),
  ...(Array.isArray(source?.members) ? source.members.map((m) => m?.allergenId ?? m?.id) : []),
].filter((id) => !blank(id));

function itemRate(item, group, evidence, basis) {
  if (basis === 'allergen_rates') {
    const minor = parseAmount(item.rate);
    return minor === null ? { kind: 'missing', label: 'Not recorded' } : { kind: 'amount', minor };
  }
  if (basis === 'legacy') {
    const minor = parseAmount(item.rate);
    return minor === null ? { kind: 'note', label: 'In bottle MRP' } : { kind: 'amount', minor, note: 'Saved rate' };
  }
  // Canonical suborder pricing.
  const tariff = evidence?.tariff;
  if (tariff?.kind === 'individual_sum' && Array.isArray(tariff.individuals)) {
    const source = tariff.individuals.find((s) => memberIds(s).includes(item.allergenId));
    const minor = source ? toMinor(String(source.totalMrp ?? '')) : null;
    if (minor !== null) return { kind: 'amount', minor };
    return { kind: 'missing', label: 'Not recorded' };
  }
  if ((group.items || []).length === 1) {
    const minor = parseAmount(group.mrp);
    return minor === null ? { kind: 'missing', label: 'Awaiting pricing' } : { kind: 'amount', minor };
  }
  if (tariff && Array.isArray(tariff.members) && tariff.members.length > 1) return { kind: 'note', label: 'Included (combination)' };
  return { kind: 'note', label: 'Included in suborder MRP' };
}

function groupBase(group, basis) {
  if (basis === 'allergen_rates') {
    const items = group.items || [];
    if (!items.length) return null;
    const rates = items.map((i) => parseAmount(i.rate));
    return rates.some((r) => r === null) ? null : rates.reduce((n, r) => n + r, 0n);
  }
  return parseAmount(group.mrp);
}

/** gst: { state: 'ready', rate } | { state: 'loading' | 'unconfirmed' | 'error' } */
export function projectOrder(order, gst) {
  const basis = order.pricingBasis === 'suborder_mrp_v1' ? 'canonical'
    : order.pricingBasis === 'allergen_rates' ? 'allergen_rates' : 'legacy';
  const evidenceGroups = Array.isArray(order.pricingEvidence?.groups) ? order.pricingEvidence.groups : [];
  const taxKnown = gst?.state === 'ready';
  const groups = (order.groups || []).map((group, originalIndex) => {
    const evidence = evidenceGroups[originalIndex] || null; // original index, before any sorting
    const base = groupBase(group, basis);
    let tax = null; let total = null;
    if (base !== null && taxKnown) {
      try {
        const shown = pricingRuleDisplay(minorString(base), gst.rate);
        tax = toMinor(shown.gst); total = toMinor(shown.total);
      } catch { tax = null; total = null; }
    }
    const rows = sortByResult(group.items || []).map(({ item, index }) => ({
      item, originalIndex: index,
      rate: itemRate(item, group, evidence, basis),
      extract: blank(item.extract) ? null : String(item.extract),
      dilution: blank(item.dilution) ? null : String(item.dilution),
    }));
    return {
      id: group.id, originalIndex, base, tax, total, rows,
      label: basis === 'canonical' ? group.id : group.id || `Saved group ${originalIndex + 1}`,
      category: evidence?.categoryName || null,
      combination: evidence?.tariff?.kind === 'individual_sum' ? 'Sum of individual rates'
        : evidence?.tariff && Array.isArray(evidence.tariff.members) && evidence.tariff.members.length > 1 ? 'Combination MRP' : null,
      groupDilution: evidence?.components?.find((component) => component.kind === 'dilution')?.quantityMl ?? null,
    };
  });
  const authoritative = order.totalMinor == null ? null : BigInt(order.totalMinor);
  const allPriced = groups.length > 0 && groups.every((g) => g.base !== null);
  const baseSum = allPriced ? groups.reduce((n, g) => n + g.base, 0n) : null;
  const agrees = baseSum !== null && authoritative !== null && baseSum === authoritative;
  const allTaxed = allPriced && groups.every((g) => g.tax !== null);
  const taxSum = allTaxed ? groups.reduce((n, g) => n + g.tax, 0n) : null;
  return {
    basis, groups, authoritative, agrees, allPriced,
    taxSum: agrees ? taxSum : null,
    grandTotal: agrees && taxSum !== null ? authoritative + taxSum : null,
    mismatch: allPriced && authoritative !== null && !agrees,
  };
}
