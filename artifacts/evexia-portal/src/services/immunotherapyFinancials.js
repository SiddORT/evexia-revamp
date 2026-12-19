const MAX_MINOR = 10000000000n;
const MAX_PERCENT_HUNDREDTHS = 10000n;

export function parseMinorDecimal(text) {
  if (typeof text !== 'string' || !/^\d{1,10}(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

export function parseSignedMinorDecimal(text) {
  if (typeof text !== 'string' || !/^-?\d{1,10}(?:\.\d{1,2})?$/.test(text)) return null;
  const negative = text.startsWith('-');
  const unsigned = negative ? text.slice(1) : text;
  const [whole, fraction = ''] = unsigned.split('.');
  const minor = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return negative && minor !== 0n ? -minor : minor;
}

export function formatMinorDecimal(minor) {
  if (minor === null || minor === undefined || minor < 0n) return '';
  return `${minor / 100n}.${String(minor % 100n).padStart(2, '0')}`;
}

export function formatSignedMinorDecimal(minor) {
  if (minor === null || minor === undefined) return '';
  if (minor === 0n) return '0.00';
  if (minor < 0n) return `-${formatMinorDecimal(-minor)}`;
  return formatMinorDecimal(minor);
}

export function parsePercentHundredths(text) {
  if (typeof text !== 'string' || !/^\d{1,3}(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  const hundredths = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return hundredths > MAX_PERCENT_HUNDREDTHS ? null : hundredths;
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

export function computeDiscountMinor(baseMinor, gstMinor, discountType = 'flat', discountValueRaw = '0.00') {
  const type = discountType === 'percent' ? 'percent' : 'flat';
  const raw = discountValueRaw === undefined || discountValueRaw === null ? '' : String(discountValueRaw);
  if (type === 'percent') {
    if (baseMinor === null || gstMinor === null) return null;
    if (raw === '') return 0n;
    const pct = parsePercentHundredths(raw);
    if (pct === null) return null;
    return ((baseMinor + gstMinor) * pct + 5000n) / 10000n;
  }
  if (raw === '') return 0n;
  const flat = parseMinorDecimal(raw);
  if (flat === null || flat > MAX_MINOR) return null;
  return flat;
}

export function computeRoundOff(finalMinor, roundOffEnabled = false) {
  if (finalMinor === null || finalMinor === undefined || finalMinor < 0n) {
    return { roundOffAmount: '', lastAmount: '' };
  }
  if (!roundOffEnabled) {
    return {
      roundOffAmount: '0.00',
      lastAmount: formatMinorDecimal(finalMinor),
    };
  }
  const remainder = finalMinor % 100n;
  const roundedMinor = remainder >= 50n
    ? finalMinor + (100n - remainder)
    : finalMinor - remainder;
  if (roundedMinor > MAX_MINOR) {
    return { roundOffAmount: '', lastAmount: '' };
  }
  return {
    roundOffAmount: formatSignedMinorDecimal(roundedMinor - finalMinor),
    lastAmount: formatMinorDecimal(roundedMinor),
  };
}

function buildBreakdown({
  taxableAmount = '',
  preDiscountAmount = '',
  gstAmount = '',
  discountType = 'flat',
  discountValue = '0.00',
  roundOffEnabled = false,
}) {
  const type = discountType === 'percent' ? 'percent' : 'flat';
  const rawValue = discountValue === undefined || discountValue === null ? '' : String(discountValue);
  const baseMinor = parseMinorDecimal(preDiscountAmount);
  const gstMinor = parseMinorDecimal(gstAmount);
  const discountMinor = computeDiscountMinor(baseMinor, gstMinor, type, rawValue);
  const discountAmount = discountMinor !== null ? formatMinorDecimal(discountMinor) : '';
  const finalMinor = (
    baseMinor !== null
    && gstMinor !== null
    && discountMinor !== null
    && discountMinor <= baseMinor + gstMinor
    && (baseMinor + gstMinor - discountMinor) <= MAX_MINOR
  )
    ? baseMinor + gstMinor - discountMinor
    : null;
  const finalPayable = finalMinor !== null ? formatMinorDecimal(finalMinor) : '';
  const { roundOffAmount, lastAmount } = computeRoundOff(finalMinor, Boolean(roundOffEnabled));
  return {
    version: 1,
    taxableAmount,
    preDiscountAmount,
    gstAmount,
    discountType: type,
    discountValue: rawValue,
    discountAmount,
    finalPayable,
    roundOffEnabled: Boolean(roundOffEnabled),
    roundOffAmount,
    lastAmount,
  };
}

export function prefillBreakdown(subtotalMinor, rateString, options = '0.00') {
  if (subtotalMinor === null || subtotalMinor === undefined || subtotalMinor < 0n) return null;
  const gstMinor = computeGstMinor(subtotalMinor, rateString);
  if (gstMinor === null) return null;
  const grossMinor = subtotalMinor + gstMinor;
  if (subtotalMinor > MAX_MINOR || gstMinor > MAX_MINOR || grossMinor > MAX_MINOR) return null;
  const sub = formatMinorDecimal(subtotalMinor);
  const config = typeof options === 'object' && options !== null
    ? options
    : { discountType: 'flat', discountValue: options ?? '0.00', roundOffEnabled: false };
  return buildBreakdown({
    taxableAmount: sub,
    preDiscountAmount: sub,
    gstAmount: formatMinorDecimal(gstMinor),
    discountType: config.discountType ?? 'flat',
    discountValue: config.discountValue ?? '0.00',
    roundOffEnabled: Boolean(config.roundOffEnabled),
  });
}

export function recalculateBreakdownEdit(current, patch = {}) {
  const discountType = patch.discountType !== undefined
    ? patch.discountType
    : (current?.discountType === 'percent' ? 'percent' : 'flat');
  const discountValue = patch.discountValue !== undefined
    ? patch.discountValue
    : (current?.discountValue !== undefined ? current.discountValue : (current?.discountAmount ?? '0.00'));
  const roundOffEnabled = patch.roundOffEnabled !== undefined
    ? Boolean(patch.roundOffEnabled)
    : Boolean(current?.roundOffEnabled);
  return buildBreakdown({
    taxableAmount: current?.taxableAmount ?? '',
    preDiscountAmount: current?.preDiscountAmount ?? '',
    gstAmount: current?.gstAmount ?? '',
    discountType,
    discountValue,
    roundOffEnabled,
  });
}

export function recalculateDiscountEdit(current, rawDiscount) {
  return recalculateBreakdownEdit(current, { discountValue: rawDiscount });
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
    return recalculateBreakdownEdit(saved, {
      discountType: draft.discountType,
      discountValue: draft.discountValue !== undefined ? draft.discountValue : draft.discountAmount,
      roundOffEnabled: draft.roundOffEnabled,
    });
  }

  const discountType = draft?.discountType
    ?? saved?.discountType
    ?? 'flat';
  const discountValue = draft
    ? (draft.discountValue !== undefined ? draft.discountValue : draft.discountAmount)
    : saved
      ? (saved.discountValue !== undefined ? saved.discountValue : saved.discountAmount)
      : '0.00';
  const roundOffEnabled = draft
    ? Boolean(draft.roundOffEnabled)
    : Boolean(saved?.roundOffEnabled);

  if (total === null || total === undefined) {
    if (!draft && !saved) return null;
    return buildBreakdown({
      taxableAmount: '',
      preDiscountAmount: '',
      gstAmount: '',
      discountType,
      discountValue: discountValue ?? '',
      roundOffEnabled,
    });
  }

  if (gstRate) {
    const derived = prefillBreakdown(total, gstRate, {
      discountType,
      discountValue: discountValue ?? '0.00',
      roundOffEnabled,
    });
    if (derived) return derived;
  }

  const sub = total <= MAX_MINOR ? formatMinorDecimal(total) : '';
  return buildBreakdown({
    taxableAmount: sub,
    preDiscountAmount: sub,
    gstAmount: '',
    discountType,
    discountValue: discountValue ?? '0.00',
    roundOffEnabled,
  });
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
  const discountType = breakdown.discountType === 'percent' ? 'percent' : 'flat';
  const rawInput = breakdown.discountValue !== undefined ? breakdown.discountValue : breakdown.discountAmount;
  const rawValue = rawInput === '' || rawInput === undefined || rawInput === null
    ? '0.00'
    : String(rawInput);

  let normalizedValue = rawValue;
  if (discountType === 'percent') {
    const parsedPct = parsePercentHundredths(rawValue);
    if (parsedPct !== null) normalizedValue = formatMinorDecimal(parsedPct);
  } else {
    const parsedFlat = parseMinorDecimal(rawValue);
    if (parsedFlat !== null && parsedFlat <= MAX_MINOR) {
      normalizedValue = formatMinorDecimal(parsedFlat);
    }
  }

  return buildBreakdown({
    taxableAmount: breakdown.taxableAmount ?? '',
    preDiscountAmount: breakdown.preDiscountAmount ?? '',
    gstAmount: breakdown.gstAmount ?? '',
    discountType,
    discountValue: normalizedValue,
    roundOffEnabled: Boolean(breakdown.roundOffEnabled),
  });
}

export function discountInputError(breakdown) {
  if (!breakdown) return '';
  const discountType = breakdown.discountType === 'percent' ? 'percent' : 'flat';
  const raw = breakdown.discountValue !== undefined ? breakdown.discountValue : breakdown.discountAmount;
  if (raw === '' || raw === undefined || raw === null) return '';

  if (discountType === 'percent') {
    const pct = parsePercentHundredths(String(raw));
    if (pct === null) {
      return 'Enter a valid Discount percentage between 0 and 100, with up to two decimals.';
    }
    return '';
  }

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
  const discountType = value.discountType ?? 'flat';
  if (discountType !== 'flat' && discountType !== 'percent') {
    return 'Choose either flat (INR) or percentage (%) for Discount.';
  }
  const rawDiscountValue = value.discountValue !== undefined ? value.discountValue : value.discountAmount;
  if (discountType === 'percent') {
    const pct = parsePercentHundredths(String(rawDiscountValue ?? ''));
    if (pct === null) {
      return 'Enter a valid Discount percentage between 0 and 100, with up to two decimals.';
    }
  } else {
    const flat = parseMinorDecimal(String(rawDiscountValue ?? ''));
    if (flat === null || flat > MAX_MINOR) {
      return 'Enter a valid non-negative Discount in INR, with up to two decimals and at most ₹10 crore.';
    }
  }

  const discount = parseMinorDecimal(value.discountAmount);
  if (discount === null || discount > MAX_MINOR) {
    return 'Discount amount could not be calculated. Review SUB MRPs, GST Settings, and Discount.';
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
  const expectedDiscount = computeDiscountMinor(base, gst, discountType, rawDiscountValue);
  if (expectedDiscount === null || expectedDiscount !== discount) {
    return 'Discount amount does not match the selected Discount mode and value.';
  }
  const final = parseMinorDecimal(value.finalPayable);
  if (final === null || final > MAX_MINOR) {
    return 'Final payable could not be calculated. Review SUB MRPs, GST Settings, and Discount.';
  }
  if (base + gst - discount !== final) {
    return 'Subtotal + Applicable GST − Discount amount must equal Final payable.';
  }

  const hasRoundOffFields = (
    value.roundOffEnabled !== undefined
    || value.roundOffAmount !== undefined
    || value.lastAmount !== undefined
  );
  if (hasRoundOffFields) {
    const expectedRound = computeRoundOff(final, Boolean(value.roundOffEnabled));
    const roundOff = parseSignedMinorDecimal(value.roundOffAmount);
    const last = parseMinorDecimal(value.lastAmount);
    if (
      roundOff === null
      || last === null
      || last > MAX_MINOR
      || value.roundOffAmount !== expectedRound.roundOffAmount
      || value.lastAmount !== expectedRound.lastAmount
      || final + roundOff !== last
    ) {
      return 'Round off and Last amount do not reconcile with Final payable.';
    }
  }

  return '';
}
