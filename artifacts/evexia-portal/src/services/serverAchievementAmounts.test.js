import assert from 'node:assert/strict';
import { test } from 'node:test';
import { achievementComponentsValid, ratio, salesMoney } from './serverMRSales.js';

const components = {
  portalSales: '1000.00', historicalSales: '500.00', historicalReturns: '100.00',
  historicalNet: '400.00', knownSales: '1400.00', hasHistory: true,
};

test('achievement components confirm exact additive arithmetic without fabricating portal sales', () => {
  assert.equal(achievementComponentsValid(components), true);
  assert.equal(achievementComponentsValid({ ...components, knownSales: '1800.00' }), false);
  assert.equal(achievementComponentsValid({ ...components, hasHistory: false }), false);
  assert.equal(achievementComponentsValid({ ...components, historicalReturns: '-100.00' }), false);
  assert.equal(achievementComponentsValid({ ...components, historicalSales: '500.001' }), false);
  assert.equal(achievementComponentsValid({
    portalSales: '0.00', historicalSales: '0.00', historicalReturns: '100.01',
    historicalNet: '-100.01', knownSales: '-100.01', hasHistory: true,
  }), true);
  assert.equal(achievementComponentsValid({
    portalSales: '25.00', historicalSales: '0.00', historicalReturns: '0.00',
    historicalNet: '0.00', knownSales: '25.00', hasHistory: false,
  }), true);
});

test('signed amounts and percentages retain half-up rounding and above-target achievement', () => {
  assert.equal(ratio('-100.05', '1000.00'), '-10.01');
  assert.equal(ratio('-0.01', '1000.00'), '-0.00');
  assert.equal(ratio('1400.00', '1000.00'), '140.00');
  assert.equal(ratio('-100.01', '0.00'), null);
  assert.equal(salesMoney('-100.01'), '-₹100.01');
  assert.equal(salesMoney('-123456.78'), '-₹1,23,456.78');
});
