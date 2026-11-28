import { roundRate } from './rates.js';

// Display-only calculation. Never update the saved rule or invoice snapshot.
export function pricingRuleDisplay(mrp, gstRate) {
  const base = BigInt(roundRate(mrp).replace('.', ''));
  const rate = BigInt(roundRate(gstRate, { originalMax: '100' }).replace('.', ''));
  const tax = (base * rate + 5000n) / 10000n;
  const money = (cents) => `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
  return { mrp: money(base), gst: money(tax), total: money(base + tax) };
}
