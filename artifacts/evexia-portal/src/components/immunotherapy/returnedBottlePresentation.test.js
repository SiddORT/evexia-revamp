import test from 'node:test';
import assert from 'node:assert/strict';
import {
  daysUntilExpiry,
  describeExpiryRemaining,
  shortBottleRef,
  suborderLabel,
  summarizeFinishedMatches,
} from './returnedBottlePresentation.js';

test('daysUntilExpiry computes exact calendar differences without client clock', () => {
  assert.equal(daysUntilExpiry('2026-12-20', '2026-12-19'), 1);
  assert.equal(daysUntilExpiry('2027-01-18', '2026-12-19'), 30);
  assert.equal(daysUntilExpiry('2026-12-19', '2026-12-19'), 0);
  assert.equal(daysUntilExpiry('2026-12-18', '2026-12-19'), -1);
  assert.equal(daysUntilExpiry('2026-02-30', '2026-02-01'), null);
  assert.equal(daysUntilExpiry('2026-12-20', ''), null);
});

test('describeExpiryRemaining assigns clear labels and urgency tiers', () => {
  assert.deepEqual(describeExpiryRemaining('2026-12-18', '2026-12-19'), {
    days: -1,
    label: 'Expired',
    urgency: 'critical',
  });
  assert.deepEqual(describeExpiryRemaining('2026-12-19', '2026-12-19'), {
    days: 0,
    label: 'Expires today',
    urgency: 'critical',
  });
  assert.deepEqual(describeExpiryRemaining('2026-12-20', '2026-12-19'), {
    days: 1,
    label: '1 day left',
    urgency: 'critical',
  });
  assert.deepEqual(describeExpiryRemaining('2027-01-18', '2026-12-19'), {
    days: 30,
    label: '30 days left',
    urgency: 'critical',
  });
  assert.deepEqual(describeExpiryRemaining('2027-02-17', '2026-12-19'), {
    days: 60,
    label: '60 days left',
    urgency: 'soon',
  });
  assert.deepEqual(describeExpiryRemaining('2027-06-19', '2026-12-19'), {
    days: 182,
    label: '182 days (~6 mo) left',
    urgency: 'healthy',
  });
  assert.deepEqual(describeExpiryRemaining('', '2026-12-19'), {
    days: null,
    label: '',
    urgency: 'neutral',
  });
});

test('shortBottleRef formats readable uppercase prefix', () => {
  assert.equal(shortBottleRef('a1b2c3d4-5678-90ab-cdef-1234567890ab'), 'A1B2C3D4');
  assert.equal(shortBottleRef(''), 'Unknown');
});

test('suborderLabel prefers saved order group id and falls back to 1-based SUB label', () => {
  assert.equal(suborderLabel({ groups: [{ id: 'SUB-01' }] }, 0), 'SUB-01');
  assert.equal(suborderLabel({ groups: [] }, 1), 'SUB 2');
  assert.equal(suborderLabel(null, 0), 'SUB 1');
});

test('summarizeFinishedMatches detects pure empty state and hides unused pagination', () => {
  const emptyData = {
    businessDate: '2026-12-19',
    groups: [
      { groupIndex: 0, state: 'available', items: [], filtered: 0, offset: 0, limit: 10 },
      { groupIndex: 1, state: 'available', items: [], filtered: 0, offset: 0, limit: 10 },
    ],
  };
  const summary = summarizeFinishedMatches(emptyData, [], 0);
  assert.equal(summary.isPureEmptyState, true);
  assert.equal(summary.hasAnyMatches, false);
  assert.equal(summary.showPagination, false);
  assert.equal(summary.matchingSuborders, 0);
  assert.equal(summary.totalBottles, 0);
});

test('summarizeFinishedMatches preserves stale selections and unavailable groups out of pure empty state', () => {
  const withUnavailable = {
    businessDate: '2026-12-19',
    groups: [
      { groupIndex: 0, state: 'unavailable', items: [], filtered: 0, reason: 'Missing formulation' },
    ],
  };
  assert.equal(summarizeFinishedMatches(withUnavailable, [], 0).isPureEmptyState, false);

  const withStaleSelection = {
    businessDate: '2026-12-19',
    groups: [
      { groupIndex: 0, state: 'available', items: [], filtered: 0 },
    ],
  };
  assert.equal(
    summarizeFinishedMatches(withStaleSelection, [{ groupIndex: 0, unitId: 'u-1', recipeToken: 'r-1' }], 0).isPureEmptyState,
    false
  );
});

test('summarizeFinishedMatches counts mixed matches and shows pagination only when needed', () => {
  const mixed = {
    businessDate: '2026-12-19',
    groups: [
      { groupIndex: 0, state: 'available', items: [{ unitId: 'u-1' }, { unitId: 'u-2' }], filtered: 2, limit: 10 },
      { groupIndex: 1, state: 'available', items: [], filtered: 0, limit: 10 },
      { groupIndex: 2, state: 'available', items: [{ unitId: 'u-3' }], filtered: 12, limit: 10 },
    ],
  };
  const page0 = summarizeFinishedMatches(mixed, [], 0);
  assert.equal(page0.isPureEmptyState, false);
  assert.equal(page0.hasAnyMatches, true);
  assert.equal(page0.totalSuborders, 3);
  assert.equal(page0.matchingSuborders, 2);
  assert.equal(page0.totalBottles, 14);
  assert.equal(page0.hasPrev, false);
  assert.equal(page0.hasMore, true);
  assert.equal(page0.showPagination, true);

  const singlePage = {
    businessDate: '2026-12-19',
    groups: [
      { groupIndex: 0, state: 'available', items: [{ unitId: 'u-1' }], filtered: 1, limit: 10 },
    ],
  };
  assert.equal(summarizeFinishedMatches(singlePage, [], 0).showPagination, false);
  assert.equal(summarizeFinishedMatches(singlePage, [], 10).showPagination, true);
});
