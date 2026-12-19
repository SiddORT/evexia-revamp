const MAX_MINOR = 10000000000n;

export const FINANCIAL_FIELDS = [
  ['taxableAmount', 'Taxable amount'],
  ['preDiscountAmount', 'Pre-discount'],
  ['gstAmount', 'GST'],
  ['discountAmount', 'Discount'],
  ['finalPayable', 'Final payable'],
];

export function parseMinorDecimal(text) {
  if (typeof text !== 'string' || !/^\d{1,10}(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

export function formatMinorDecimal(minor) {
  if (minor === null || minor === undefined || minor < 0n) return '';
  return `${minor / 100n}.${String(minor % 100n).padStart(2, '0')}`;
}

export function formatRatePercent(rateString) {
  if (typeof rateString !== 'string' || !/^(?:0|[1-9][0-9]?|100)(?:\.[0-9]{1,2})?$/.test(rateString)) return '';
  const [whole, fraction = ''] = rateString.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? `${whole}.${trimmed}%` : `${whole}%`;
}

export function computeGstMinor(subtotalMinor, rateString) {
  if (subtotalMinor === null || subtotalMinor === undefined || subtotalMinor < 0n) return null;
  if (typeof rateString !== 'string' || !/^(?:0|[1-9][0-9]?|100)(?:\.[0-9]{1,2})?$/.test(rateString)) return null;
  const [whole, fraction = ''] = rateString.split('.');
  const rateHundredths = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return (subtotalMinor * rateHundredths + 5000n) / 10000n;
}

export function prefillBreakdown(subtotalMinor, rateString) {
  if (subtotalMinor === null || subtotalMinor === undefined || subtotalMinor < 0n) return null;
  const gstMinor = computeGstMinor(subtotalMinor, rateString);
  if (gstMinor === null) return null;
  const finalMinor = subtotalMinor + gstMinor;
  if (subtotalMinor > MAX_MINOR || gstMinor > MAX_MINOR || finalMinor > MAX_MINOR) return null;
  const sub = formatMinorDecimal(subtotalMinor);
  return {
    version: 1,
    taxableAmount: sub,
    preDiscountAmount: sub,
    gstAmount: formatMinorDecimal(gstMinor),
    discountAmount: '0.00',
    finalPayable: formatMinorDecimal(finalMinor),
  };
}

export function recalculateBreakdownEdit(current, field, rawValue) {
  const next = {
    version: 1,
    ...Object.fromEntries(FINANCIAL_FIELDS.map(([key]) => [key, current?.[key] ?? ''])),
    [field]: rawValue,
  };
  if (field === 'preDiscountAmount' || field === 'gstAmount' || field === 'discountAmount') {
    const base = parseMinorDecimal(next.preDiscountAmount);
    const gst = parseMinorDecimal(next.gstAmount);
    const discount = parseMinorDecimal(next.discountAmount);
    if (base !== null && gst !== null && discount !== null) {
      const computed = base + gst - discount;
      if (computed >= 0n && computed <= MAX_MINOR) {
        next.finalPayable = formatMinorDecimal(computed);
      }
    }
  }
  return next;
}

export function breakdownError(value, total) {
  if (!value) return '';
  const amounts = FINANCIAL_FIELDS.map(([field]) => parseMinorDecimal(value[field]));
  if (amounts.some((amount) => amount === null || amount > MAX_MINOR)) {
    return 'Complete all five INR amounts, with up to two decimals and at most ₹10 crore each.';
  }
  if (total === null) {
    return 'Enter SUB MRPs before saving a financial breakdown.';
  }
  const [, base, gst, discount, final] = amounts;
  return base + gst - discount !== final
    ? 'Pre-discount amount + GST − discount must equal final payable.'
    : '';
}
