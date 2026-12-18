import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultDilutionExpiryDate, reserveConfiguration, validateDilutionExpiryDate } from './reserveDilution.js';
const lot = { available: '100.000', concentration: '5', unit: 'ml', expiryDate: '2027-06-30' };
test('exact unitless and explicit percent examples for every approved factor', () => {
  for (const [factor, concentration] of [[2, '2.5'], [5, '1'], [10, '0.5']]) {
    for (const suffix of ['', '%']) {
      const result = reserveConfiguration({ ...lot, concentration: '5' + suffix }, { quantity: '100', dilute: true, factor });
      assert.deepEqual(result, { errors: {}, output: { quantity: `${100 * factor}.00`, concentration: concentration + suffix } });
    }
  }
});
test('descriptive No transfers stay readable and unchanged', () => {
  const result = reserveConfiguration({ ...lot, concentration: 'Legacy concentrate', unit: 'legacy units' }, { quantity: '10', dilute: false });
  assert.deepEqual(result, { errors: {}, output: { quantity: '10.00', concentration: 'Legacy concentrate', expiryDate: '2027-06-30' } });
});
test('defaultDilutionExpiryDate adds two calendar years with leap-day clamping', () => {
  assert.equal(defaultDilutionExpiryDate('2026-10-30'), '2028-10-30');
  assert.equal(defaultDilutionExpiryDate('2024-02-29'), '2026-02-28');
  assert.equal(defaultDilutionExpiryDate('2028-02-29'), '2030-02-28');
  assert.equal(defaultDilutionExpiryDate('2026-02-31'), '');
  assert.equal(defaultDilutionExpiryDate('9998-01-01'), '');
  assert.equal(defaultDilutionExpiryDate(''), '');
});
test('post-dilution expiry defaults, overrides, and rejects invalid/expired/today dates', () => {
  const today = '2026-12-18';
  assert.equal(validateDilutionExpiryDate('2026-12-19', today), '');
  assert.ok(validateDilutionExpiryDate('2026-12-18', today));
  assert.ok(validateDilutionExpiryDate('2026-12-17', today));
  assert.ok(validateDilutionExpiryDate('2026-02-30', today));
  assert.ok(validateDilutionExpiryDate('', today));

  const defaulted = reserveConfiguration(lot, { quantity: '10', dilute: true, factor: 2, movementDate: '2026-12-18', today });
  assert.deepEqual(defaulted, { errors: {}, output: { quantity: '20.00', concentration: '2.5', expiryDate: '2028-12-18' } });

  const edited = reserveConfiguration(lot, { quantity: '10', dilute: true, factor: 2, movementDate: '2026-12-18', resultingExpiryDate: '2029-03-15', today });
  assert.deepEqual(edited, { errors: {}, output: { quantity: '20.00', concentration: '2.5', expiryDate: '2029-03-15' } });

  for (const bad of ['', '2026-12-18', '2026-01-01', '2026-02-31']) {
    const invalid = reserveConfiguration(lot, { quantity: '10', dilute: true, factor: 2, movementDate: '2026-12-18', resultingExpiryDate: bad, today });
    assert.ok(invalid.errors.resultingExpiryDate);
    assert.equal(invalid.output, null);
  }

  const undiluted = reserveConfiguration(lot, { quantity: '10', dilute: false, movementDate: '2026-12-18', resultingExpiryDate: '2020-01-01', today });
  assert.deepEqual(undiluted, { errors: {}, output: { quantity: '10.00', concentration: '5', expiryDate: '2027-06-30' } });
});
test('unsupported, excessive and inexact configurations cannot apply', () => {
  for (const concentration of ['Legacy', '0', '101%', '0.000001', '5.0000001', '1000']) {
    assert.ok(reserveConfiguration({ ...lot, concentration }, { quantity: '10', dilute: true, factor: 10 }).errors.dilute);
  }
  assert.ok(reserveConfiguration(lot, { quantity: '10', dilute: null }).errors.dilute);
  assert.ok(reserveConfiguration(lot, { quantity: '101', dilute: false }).errors.quantity);
  assert.ok(reserveConfiguration(lot, { quantity: '1.0000001', dilute: false }).errors.quantity);
  assert.ok(reserveConfiguration({ ...lot, available: '1000000' }, { quantity: '100001', dilute: true, factor: 10 }).errors.quantity);
  assert.ok(reserveConfiguration(lot, { quantity: '10', dilute: true, factor: 3 }).errors.dilute);
});
