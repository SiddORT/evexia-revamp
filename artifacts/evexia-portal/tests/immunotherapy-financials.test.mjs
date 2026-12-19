import test from 'node:test';
import assert from 'node:assert/strict';

import {
  breakdownError,
  computeGstMinor,
  discountInputError,
  formatRatePercent,
  normalizeBreakdownForSave,
  prefillBreakdown,
  recalculateDiscountEdit,
  resolveCommercialBreakdown,
  shouldPersistCommercialBreakdown,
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

test('recalculateDiscountEdit updates only discountAmount and derives finalPayable live', () => {
  const initial = prefillBreakdown(100000n, '5.00');

  const withDiscount = recalculateDiscountEdit(initial, '50.00');
  assert.deepEqual(withDiscount, {
    version: 1,
    taxableAmount: '1000.00',
    preDiscountAmount: '1000.00',
    gstAmount: '50.00',
    discountAmount: '50.00',
    finalPayable: '1000.00',
  });
  assert.equal(discountInputError(withDiscount), '');
  assert.equal(breakdownError(withDiscount, 100000n), '');

  // Clearing discount shows full Subtotal + GST live and normalizes to 0.00 on save
  const cleared = recalculateDiscountEdit(withDiscount, '');
  assert.equal(cleared.discountAmount, '');
  assert.equal(cleared.finalPayable, '1050.00');
  assert.equal(discountInputError(cleared), '');
  assert.deepEqual(normalizeBreakdownForSave(cleared), {
    version: 1,
    taxableAmount: '1000.00',
    preDiscountAmount: '1000.00',
    gstAmount: '50.00',
    discountAmount: '0.00',
    finalPayable: '1050.00',
  });

  // Discount making final payable negative is rejected clearly
  const excessive = recalculateDiscountEdit(initial, '1050.01');
  assert.equal(excessive.finalPayable, '');
  assert.match(discountInputError(excessive), /Final payable cannot be negative/);
  assert.match(breakdownError(normalizeBreakdownForSave(excessive), 100000n), /Final payable cannot be negative/);

  // Non-numeric or negative discount is rejected
  const invalid = recalculateDiscountEdit(initial, '-10');
  assert.equal(invalid.finalPayable, '');
  assert.match(discountInputError(invalid), /valid non-negative Discount/);
});

test('resolveCommercialBreakdown recalculates subtotal, GST, and final payable when SUB MRPs change while keeping entered discount', () => {
  const draftWithDiscount = recalculateDiscountEdit(prefillBreakdown(100000n, '5.00'), '75');

  // SUB MRPs changed from 1000.00 to 2000.00 on a new order
  const recalculated = resolveCommercialBreakdown({
    total: 200000n,
    gstRate: '5.00',
    saved: null,
    draft: draftWithDiscount,
    subtotalChanged: false,
  });
  assert.deepEqual(recalculated, {
    version: 1,
    taxableAmount: '2000.00',
    preDiscountAmount: '2000.00',
    gstAmount: '100.00',
    discountAmount: '75',
    finalPayable: '2025.00',
  });

  const payload = normalizeBreakdownForSave(recalculated);
  assert.deepEqual(payload, {
    version: 1,
    taxableAmount: '2000.00',
    preDiscountAmount: '2000.00',
    gstAmount: '100.00',
    discountAmount: '75.00',
    finalPayable: '2025.00',
  });
  assert.equal(breakdownError(payload, 200000n), '');
});

test('resolveCommercialBreakdown preserves historical saved GST when unchanged and recalculates when SUB MRPs change', () => {
  const saved = {
    version: 1,
    taxableAmount: '1000.00',
    preDiscountAmount: '1000.00',
    gstAmount: '120.00',
    discountAmount: '20.00',
    finalPayable: '1100.00',
  };

  // Unchanged saved order retains historical 12% GST even when current setting is 5%
  assert.deepEqual(
    resolveCommercialBreakdown({
      total: 100000n,
      gstRate: '5.00',
      saved,
      draft: null,
      subtotalChanged: false,
    }),
    saved,
  );

  // Editing only Discount on an unchanged saved order keeps saved subtotal and GST
  const discountEdited = resolveCommercialBreakdown({
    total: 100000n,
    gstRate: '5.00',
    saved,
    draft: { discountAmount: '50.00' },
    subtotalChanged: false,
  });
  assert.deepEqual(discountEdited, {
    version: 1,
    taxableAmount: '1000.00',
    preDiscountAmount: '1000.00',
    gstAmount: '120.00',
    discountAmount: '50.00',
    finalPayable: '1070.00',
  });

  // Changing SUB MRPs recalculates subtotal, GST from GST Settings, and final payable while keeping saved discount
  const mrpChanged = resolveCommercialBreakdown({
    total: 200000n,
    gstRate: '5.00',
    saved,
    draft: null,
    subtotalChanged: true,
  });
  assert.deepEqual(mrpChanged, {
    version: 1,
    taxableAmount: '2000.00',
    preDiscountAmount: '2000.00',
    gstAmount: '100.00',
    discountAmount: '20.00',
    finalPayable: '2080.00',
  });
});

test('handles unavailable GST Settings without blocking unedited new orders and reports actionable errors when GST is required', () => {
  const withoutGst = resolveCommercialBreakdown({
    total: 100000n,
    gstRate: null,
    saved: null,
    draft: null,
    subtotalChanged: false,
  });
  assert.deepEqual(withoutGst, {
    version: 1,
    taxableAmount: '1000.00',
    preDiscountAmount: '1000.00',
    gstAmount: '',
    discountAmount: '0.00',
    finalPayable: '',
  });

  // New order without explicit discount edit omits financialBreakdown when GST is unavailable
  assert.equal(
    shouldPersistCommercialBreakdown({
      mrPortal: false,
      draft: null,
      saved: null,
      subtotalChanged: false,
      resolved: withoutGst,
    }),
    false,
  );

  // Explicit discount edit or changed subtotal on a saved order still validates and explains GST Settings issue
  assert.equal(
    shouldPersistCommercialBreakdown({
      mrPortal: false,
      draft: { discountAmount: '25.00' },
      saved: null,
      subtotalChanged: false,
      resolved: withoutGst,
    }),
    true,
  );
  assert.equal(
    shouldPersistCommercialBreakdown({
      mrPortal: false,
      draft: null,
      saved: prefillBreakdown(100000n, '5.00'),
      subtotalChanged: true,
      resolved: withoutGst,
    }),
    true,
  );
  assert.match(
    breakdownError(normalizeBreakdownForSave(withoutGst), 100000n),
    /Applicable GST could not be calculated from GST Settings/,
  );
});

test('breakdownError validates reconciliation, negative final payable, and missing amounts', () => {
  const valid = prefillBreakdown(150000n, '5.00');
  assert.equal(breakdownError(valid, 150000n), '');
  assert.equal(breakdownError(undefined, 150000n), '');
  assert.match(breakdownError(valid, null), /Enter SUB MRPs/);
  assert.match(
    breakdownError({ ...valid, gstAmount: '' }, 150000n),
    /Applicable GST could not be calculated from GST Settings/,
  );
  assert.match(
    breakdownError({ ...valid, finalPayable: '999.00' }, 150000n),
    /Subtotal \+ Applicable GST − Discount must equal Final payable/,
  );
});

test('formatRatePercent strips trailing decimal zeros cleanly', () => {
  assert.equal(formatRatePercent('5.00'), '5%');
  assert.equal(formatRatePercent('12.00'), '12%');
  assert.equal(formatRatePercent('12.50'), '12.5%');
  assert.equal(formatRatePercent('12.25'), '12.25%');
  assert.equal(formatRatePercent('invalid'), '');
});
