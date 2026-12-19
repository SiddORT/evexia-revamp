const MAX_MINOR = 10000000000n;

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

function computeFinalPayableString(baseMinor, gstMinor, discountRaw) {
  if (baseMinor === null || gstMinor === null) return '';
  const discountMinor = discountRaw === '' ? 0n : parseMinorDecimal(discountRaw);
  if (discountMinor === null || discountMinor > MAX_MINOR) return '';
  const computed = baseMinor + gstMinor - discountMinor;
  if (computed < 0n || computed > MAX_MINOR) return '';
  return formatMinorDecimal(computed);
}

export function prefillBreakdown(subtotalMinor, rateString, discountRaw = '0.00') {
  if (subtotalMinor === null || subtotalMinor === undefined || subtotalMinor < 0n) return null;
  const gstMinor = computeGstMinor(subtotalMinor, rateString);
  if (gstMinor === null) return null;
  const grossMinor = subtotalMinor + gstMinor;
  if (subtotalMinor > MAX_MINOR || gstMinor > MAX_MINOR || grossMinor > MAX_MINOR) return null;
  const sub = formatMinorDecimal(subtotalMinor);
  const discount = discountRaw === undefined || discountRaw === null ? '0.00' : String(discountRaw);
  return {
    version: 1,
    taxableAmount: sub,
    preDiscountAmount: sub,
    gstAmount: formatMinorDecimal(gstMinor),
    discountAmount: discount,
    finalPayable: computeFinalPayableString(subtotalMinor, gstMinor, discount),
  };
}

export function recalculateDiscountEdit(current, rawDiscount) {
  const discount = rawDiscount === undefined || rawDiscount === null ? '' : String(rawDiscount);
  const taxableAmount = current?.taxableAmount ?? '';
  const preDiscountAmount = current?.preDiscountAmount ?? '';
  const gstAmount = current?.gstAmount ?? '';
  const baseMinor = parseMinorDecimal(preDiscountAmount);
  const gstMinor = parseMinorDecimal(gstAmount);
  return {
    version: 1,
    taxableAmount,
    preDiscountAmount,
    gstAmount,
    discountAmount: discount,
    finalPayable: computeFinalPayableString(baseMinor, gstMinor, discount),
  };
}

export function resolveCommercialBreakdown({
  total,
  gstRate = null,
  saved = null,
  draft = null,
  subtotalChanged = false,
}) {
  if (saved && !subtotalChanged) {
    if (!draft) return saved;
    return recalculateDiscountEdit(saved, draft.discountAmount);
  }

  const discountRaw = draft
    ? draft.discountAmount
    : saved
      ? saved.discountAmount
      : '0.00';

  if (total === null || total === undefined) {
    if (!draft && !saved) return null;
    return {
      version: 1,
      taxableAmount: '',
      preDiscountAmount: '',
      gstAmount: '',
      discountAmount: discountRaw ?? '',
      finalPayable: '',
    };
  }

  if (gstRate) {
    const derived = prefillBreakdown(total, gstRate, discountRaw);
    if (derived) return derived;
  }

  const sub = total <= MAX_MINOR ? formatMinorDecimal(total) : '';
  return {
    version: 1,
    taxableAmount: sub,
    preDiscountAmount: sub,
    gstAmount: '',
    discountAmount: discountRaw ?? '0.00',
    finalPayable: '',
  };
}

export function shouldPersistCommercialBreakdown({
  mrPortal = false,
  draft = null,
  saved = null,
  subtotalChanged = false,
  resolved = null,
}) {
  if (mrPortal) return false;
  if (draft || subtotalChanged) return Boolean(resolved);
  return Boolean(!saved && resolved?.gstAmount && resolved?.finalPayable);
}

export function normalizeBreakdownForSave(breakdown) {
  if (!breakdown) return undefined;
  const rawDiscount = breakdown.discountAmount === '' || breakdown.discountAmount === undefined || breakdown.discountAmount === null
    ? '0.00'
    : String(breakdown.discountAmount);
  const parsedDiscount = parseMinorDecimal(rawDiscount);
  const discountAmount = parsedDiscount !== null && parsedDiscount <= MAX_MINOR
    ? formatMinorDecimal(parsedDiscount)
    : rawDiscount;
  const baseMinor = parseMinorDecimal(breakdown.preDiscountAmount);
  const gstMinor = parseMinorDecimal(breakdown.gstAmount);
  const finalPayable = computeFinalPayableString(baseMinor, gstMinor, discountAmount);
  return {
    version: 1,
    taxableAmount: breakdown.taxableAmount ?? '',
    preDiscountAmount: breakdown.preDiscountAmount ?? '',
    gstAmount: breakdown.gstAmount ?? '',
    discountAmount,
    finalPayable,
  };
}

export function discountInputError(breakdown) {
  if (!breakdown) return '';
  const raw = breakdown.discountAmount;
  if (raw === '' || raw === undefined || raw === null) return '';
  const discount = parseMinorDecimal(String(raw));
  if (discount === null || discount > MAX_MINOR) {
    return 'Enter a valid non-negative Discount in INR, with up to two decimals and at most ₹10 crore.';
  }
  const base = parseMinorDecimal(breakdown.preDiscountAmount);
  const gst = parseMinorDecimal(breakdown.gstAmount);
  if (base !== null && gst !== null && discount > base + gst) {
    return 'Discount cannot exceed Subtotal + Applicable GST (Final payable cannot be negative).';
  }
  return '';
}

export function breakdownError(value, total) {
  if (!value) return '';
  if (total === null) {
    return 'Enter SUB MRPs before saving a financial breakdown.';
  }
  const discount = parseMinorDecimal(value.discountAmount);
  if (discount === null || discount > MAX_MINOR) {
    return 'Enter a valid non-negative Discount in INR, with up to two decimals and at most ₹10 crore.';
  }
  const taxable = parseMinorDecimal(value.taxableAmount);
  const base = parseMinorDecimal(value.preDiscountAmount);
  if (taxable === null || taxable > MAX_MINOR || base === null || base > MAX_MINOR) {
    return 'SUB MRP subtotal is incomplete or exceeds ₹10 crore.';
  }
  const gst = parseMinorDecimal(value.gstAmount);
  if (gst === null || gst > MAX_MINOR) {
    return 'Applicable GST could not be calculated from GST Settings. Confirm or retry GST Settings before saving.';
  }
  if (discount > base + gst) {
    return 'Discount cannot exceed Subtotal + Applicable GST (Final payable cannot be negative).';
  }
  const final = parseMinorDecimal(value.finalPayable);
  if (final === null || final > MAX_MINOR) {
    return 'Final payable could not be calculated. Review SUB MRPs, GST Settings, and Discount.';
  }
  return base + gst - discount !== final
    ? 'Subtotal + Applicable GST − Discount must equal Final payable.'
    : '';
}
