import test from 'node:test';
import assert from 'node:assert/strict';

import {
  breakdownError,
  computeGstMinor,
  formatRatePercent,
  prefillBreakdown,
  recalculateBreakdownEdit,
} from '../src/services/immunotherapyFinancials.js';

test('prefillBreakdown computes rule-derived defaults from SUB MRP total and applicable GST rate', () => {
  assert.deepEqual(prefillBreakdown(100000n, '5.00'), {
    version: 1,
    taxableAmount: '1000.00',
    preDiscountAmount: '1000.00',
    gstAmount: '50.00',
    discountAmount: '0.00',
    finalPayable: '1050.00',
  });

  assert.deepEqual(prefillBreakdown(100000n, '12.00'), {
    version: 1,
    taxableAmount: '1000.00',
    preDiscountAmount: '1000.00',
    gstAmount: '120.00',
    discountAmount: '0.00',
    finalPayable: '1120.00',
  });

  // Half-up rounding on 1.10 * 5% = 0.055 -> 0.06
  assert.equal(computeGstMinor(110n, '5.00'), 6n);
  assert.equal(prefillBreakdown(null, '5.00'), null);
  assert.equal(prefillBreakdown(100000n, null), null);
});

test('recalculateBreakdownEdit smoothly updates finalPayable when preDiscount, GST, or discount changes', () => {
  const initial = prefillBreakdown(100000n, '5.00');

  const withDiscount = recalculateBreakdownEdit(initial, 'discountAmount', '50.00');
  assert.equal(withDiscount.finalPayable, '1000.00');
  assert.equal(breakdownError(withDiscount, 100000n), '');

  const withHigherGst = recalculateBreakdownEdit(withDiscount, 'gstAmount', '120.00');
  assert.equal(withHigherGst.finalPayable, '1070.00');
  assert.equal(breakdownError(withHigherGst, 100000n), '');

  // Editing taxableAmount does not overwrite finalPayable
  const withTaxable = recalculateBreakdownEdit(withHigherGst, 'taxableAmount', '950.00');
  assert.equal(withTaxable.finalPayable, '1070.00');
  assert.equal(breakdownError(withTaxable, 100000n), '');

  // Directly editing finalPayable to an unreconciled value triggers validation error
  const mismatched = recalculateBreakdownEdit(withTaxable, 'finalPayable', '999.00');
  assert.match(breakdownError(mismatched, 100000n), /Pre-discount amount \+ GST − discount must equal final payable/);
});

test('breakdownError accepts GST added on top of SUB MRP and rejects missing MRP or invalid amounts', () => {
  const valid = prefillBreakdown(150000n, '5.00');
  assert.equal(breakdownError(valid, 150000n), '');
  assert.equal(breakdownError(undefined, 150000n), '');
  assert.match(breakdownError(valid, null), /Enter SUB MRPs/);
  assert.match(breakdownError({ ...valid, gstAmount: '' }, 150000n), /Complete all five INR amounts/);
});

test('formatRatePercent strips trailing decimal zeros cleanly', () => {
  assert.equal(formatRatePercent('5.00'), '5%');
  assert.equal(formatRatePercent('12.00'), '12%');
  assert.equal(formatRatePercent('12.50'), '12.5%');
  assert.equal(formatRatePercent('12.25'), '12.25%');
  assert.equal(formatRatePercent('invalid'), '');
});
