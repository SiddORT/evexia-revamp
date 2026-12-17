import test from 'node:test';
import assert from 'node:assert/strict';
import { ALLERGEN_CONCENTRATIONS } from './allergenConcentrations.js';
import {
  DEFAULT_PO_CONCENTRATION,
  PO_CONCENTRATION_CHOICES,
  PO_CONCENTRATION_ERROR,
  purchaseOrderConcentrationOptions,
  purchaseOrderConcentrationPlaceholder,
} from './purchaseOrderConcentration.js';
import { validConcentration } from './serverPurchaseOrders.js';

test('lists the shared Allergen Master concentration choices with mg/mL labels and bare values', () => {
  assert.equal(DEFAULT_PO_CONCENTRATION, '1');
  assert.deepEqual(
    PO_CONCENTRATION_CHOICES.map((option) => option.value),
    ['0.2', '0.5', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
  );
  assert.deepEqual(
    PO_CONCENTRATION_CHOICES.map((option) => option.label),
    ALLERGEN_CONCENTRATIONS.map((value) => `${value} mg/mL`),
  );
});

test('preserves historical lines without captured concentration as optional with Not captured placeholder', () => {
  const historicalLine = { product: { id: 'p-1', name: 'Sample' }, quantity: '1', unitPrice: '100', gst: '12' };
  assert.equal(historicalLine.concentration, undefined);
  assert.equal(purchaseOrderConcentrationPlaceholder(historicalLine), 'Not captured');
  assert.deepEqual(purchaseOrderConcentrationOptions(historicalLine), PO_CONCENTRATION_CHOICES);
});

test('prepends non-standard saved concentration with (saved) label and retains it after temporary change or clear', () => {
  const legacySaved = { concentration: '1:100 w/v', savedConcentration: '1:100 w/v' };
  const initialOptions = purchaseOrderConcentrationOptions(legacySaved);
  assert.deepEqual(initialOptions[0], { value: '1:100 w/v', label: '1:100 w/v (saved)' });
  assert.equal(initialOptions.length, ALLERGEN_CONCENTRATIONS.length + 1);
  assert.equal(validConcentration(initialOptions[0].value), true);

  const switchedOptions = purchaseOrderConcentrationOptions({ concentration: '2', savedConcentration: '1:100 w/v' });
  assert.deepEqual(switchedOptions[0], { value: '1:100 w/v', label: '1:100 w/v (saved)' });

  const clearedOptions = purchaseOrderConcentrationOptions({ concentration: '', savedConcentration: '1:100 w/v' });
  assert.deepEqual(clearedOptions[0], { value: '1:100 w/v', label: '1:100 w/v (saved)' });
  assert.equal(purchaseOrderConcentrationPlaceholder({ concentration: '' }), 'Select concentration');
  assert.equal(validConcentration(''), false);
  assert.equal(PO_CONCENTRATION_ERROR, 'Select a concentration.');
});

test('does not duplicate standard saved concentrations', () => {
  const standardSaved = { concentration: '5', savedConcentration: '5' };
  const options = purchaseOrderConcentrationOptions(standardSaved);
  assert.deepEqual(options, PO_CONCENTRATION_CHOICES);
  assert.equal(options.filter((option) => option.value === '5').length, 1);
});
