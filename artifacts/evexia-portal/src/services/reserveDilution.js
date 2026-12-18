// Draft-only exact calculations. The protected server review remains authoritative.
import { normalizeQuantity, displayQuantity } from './quantities.js';
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const scaled = (v, digits) => {
  const [a, b = ''] = v.split('.');
  return BigInt(a + b.padEnd(digits, '0'));
};
const render = (n, digits) => {
  const s = n.toString().padStart(digits + 1, '0');
  return `${s.slice(0, -digits)}.${s.slice(-digits)}`.replace(/\.?0+$/, '');
};
function parseIsoDate(value) {
  const match = ISO_DATE.exec(String(value || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() + 1 !== month || probe.getUTCDate() !== day) return null;
  return { year, month, day };
}
export function kolkataToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function defaultDilutionExpiryDate(movementDate) {
  const parsed = parseIsoDate(movementDate);
  if (!parsed || parsed.year > 9997) return '';
  const year = parsed.year + 2;
  const maxDay = new Date(Date.UTC(year, parsed.month, 0)).getUTCDate();
  const day = Math.min(parsed.day, maxDay);
  return `${String(year).padStart(4, '0')}-${String(parsed.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
export function validateDilutionExpiryDate(value, today = kolkataToday()) {
  const text = String(value || '').trim();
  if (!text) return 'Enter a post-dilution expiry date.';
  if (!parseIsoDate(text)) return 'Enter a valid post-dilution expiry date.';
  if (text <= today) return 'Post-dilution expiry date must be after today (Asia/Kolkata).';
  return '';
}
export function reserveConfiguration(lot, { quantity = '', dilute, factor, resultingExpiryDate, movementDate = '', today } = {}) {
  const errors = {};
  let q;
  try { q = normalizeQuantity(String(quantity).trim(), { positive: true }); }
  catch { q = ''; }
  let input;
  if (!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(q) || (input = scaled(q, 3)) <= 0n)
    errors.quantity = 'Enter a positive source quantity; up to six source decimals round half-up to two places.';
  else if (input > 1000000000n) errors.quantity = 'Quantity cannot exceed 1000000 ml.';
  else if (input > scaled(String(lot.available), 3)) errors.quantity = `Quantity exceeds available ${lot.available}.`;
  if (dilute !== true && dilute !== false) errors.dilute = 'Choose Yes or No for dilution.';
  let output = null;
  if (dilute === false && !errors.quantity) {
    output = {
      quantity: q,
      concentration: lot.concentration,
      ...(lot.expiryDate ? { expiryDate: lot.expiryDate } : {}),
    };
  }
  if (dilute === true) {
    const hasExplicitExpiry = resultingExpiryDate !== undefined && resultingExpiryDate !== null;
    const candidateExpiry = hasExplicitExpiry
      ? String(resultingExpiryDate).trim()
      : (movementDate ? defaultDilutionExpiryDate(movementDate) : null);
    if (candidateExpiry !== null) {
      if (!hasExplicitExpiry && !candidateExpiry) {
        errors.resultingExpiryDate = 'Enter a valid movement date to calculate post-dilution expiry.';
      } else {
        const expiryError = validateDilutionExpiryDate(candidateExpiry, today);
        if (expiryError) errors.resultingExpiryDate = expiryError;
      }
    }
    const c = String(lot.concentration || '');
    if (![2, 5, 10].includes(Number(factor))) errors.dilute = 'Choose a 2-fold, 5-fold or 10-fold dilution.';
    else if (lot.unit && lot.unit !== 'ml') errors.dilute = `Dilution requires ml; this reserve uses "${lot.unit}". Choose No to transfer unchanged.`;
    else if (!/^(?:0|[1-9]\d{0,2})(?:\.\d{1,6})?%?$/.test(c))
      errors.dilute = `Concentration "${c || 'unavailable'}" is not a supported positive numeric concentration. Use up to three integer digits and six decimals, optionally %. Choose No to transfer unchanged.`;
    else {
      const percent = c.endsWith('%');
      const value = scaled(percent ? c.slice(0, -1) : c, 6);
      const f = BigInt(factor);
      if (value <= 0n || (percent && value > 100000000n)) errors.dilute = 'Concentration must be above zero; explicit percentages cannot exceed 100%.';
      else if (value % f) errors.dilute = 'Resulting concentration needs more than six decimals. Choose another approved factor or No.';
      else if (!errors.quantity && !errors.resultingExpiryDate) {
        if (input * f > 1000000000n) errors.quantity = 'Diluted output cannot exceed 1000000 ml. Reduce the source quantity.';
        else output = {
          quantity: displayQuantity(render(input * f, 3)),
          concentration: render(value / f, 6) + (percent ? '%' : ''),
          ...(candidateExpiry ? { expiryDate: candidateExpiry } : {}),
        };
      }
    }
  }
  return { errors, output };
}
