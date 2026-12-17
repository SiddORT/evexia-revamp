import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCalendarDate, formatTimestampDate } from './datePresentation.js';
import {
  batchRecordedDateInfo,
  batchSourceInfo,
  groupStockLots,
  lotRecordedDate,
  remainingBatchExpiries,
  sortStockLotsByRecordedDate,
} from './stockLotPresentation.js';

test('formatTimestampDate honors active date format and time zone', () => {
  const instant = '2026-04-10T20:30:00Z';
  assert.equal(formatTimestampDate(instant, { dateFormat: 'dd-mmm-yyyy', timeZone: 'UTC', clock: '12' }), '10 Apr 2026');
  assert.equal(formatTimestampDate(instant, { dateFormat: 'dd-mmm-yyyy', timeZone: 'Asia/Kolkata', clock: '12' }), '11 Apr 2026');
  assert.equal(formatTimestampDate(instant, { dateFormat: 'yyyy-mm-dd', timeZone: 'Asia/Kolkata', clock: '24' }), '2026-04-11');
  assert.equal(formatTimestampDate(instant, { dateFormat: 'mm-dd-yyyy', timeZone: 'America/New_York', clock: '12' }), '04/10/2026');
  assert.equal(formatTimestampDate('2026-04-10', { dateFormat: 'dd-mmm-yyyy', timeZone: 'UTC', clock: '12' }), '—');
  assert.equal(formatTimestampDate('2026-04-10T10:00:00', { dateFormat: 'dd-mmm-yyyy', timeZone: 'UTC', clock: '12' }), '—');
});

test('batchSourceInfo labels PR, Opening stock, Manual adjustment, In-house dilution, Assembled combo, and unavailable lots', () => {
  assert.deepEqual(
    batchSourceInfo({ receiptId: 'r-1', receiptNumber: 'PR-2026-0007', receivedDate: '2026-03-01' }),
    { kind: 'pr', label: 'PR (PR-2026-0007)', available: true },
  );
  assert.deepEqual(
    batchSourceInfo({ receiptId: 'r-2', receiptNumber: null }),
    { kind: 'pr', label: 'PR', available: true },
  );
  assert.deepEqual(
    batchSourceInfo({ source: 'opening', openingId: 'o-1', itemKind: 'combo' }),
    { kind: 'opening', label: 'Opening stock', available: true },
  );
  assert.deepEqual(
    batchSourceInfo({ source: 'adjustment', adjustmentId: 'a-1' }),
    { kind: 'adjustment', label: 'Manual adjustment', available: true },
  );
  assert.deepEqual(
    batchSourceInfo({ source: 'in_house_dilution', reserveId: 'res-1' }),
    { kind: 'dilution', label: 'In-house dilution', available: true },
  );
  assert.deepEqual(
    batchSourceInfo({ itemKind: 'combo', assemblyId: 'asm-1' }),
    { kind: 'combo', label: 'Assembled combo', available: true },
  );
  assert.deepEqual(
    batchSourceInfo({ itemKind: 'allergen', lotId: 'lot-1' }),
    { kind: 'unavailable', label: 'Source unavailable', available: false },
  );
});

test('batchRecordedDateInfo formats saved dates by source without inferring missing values', () => {
  const preferences = { dateFormat: 'dd-mmm-yyyy', timeZone: 'Asia/Kolkata', clock: '12' };
  const formatters = {
    date: (value) => formatCalendarDate(value, preferences),
    timestampDate: (value) => formatTimestampDate(value, preferences),
  };

  assert.deepEqual(
    batchRecordedDateInfo(
      { receiptId: 'r-1', receiptNumber: 'PR-0001', receivedDate: '2026-02-14', originalCreatedAt: '2026-02-16T09:00:00Z' },
      formatters,
    ),
    { label: '14 Feb 2026', available: true },
  );
  assert.deepEqual(
    batchRecordedDateInfo(
      { receiptId: 'r-2', receiptNumber: 'PR-0002', receivedDate: null, originalCreatedAt: '2026-02-16T09:00:00Z' },
      formatters,
    ),
    { label: 'Date unavailable', available: false },
  );
  assert.deepEqual(
    batchRecordedDateInfo(
      { source: 'opening', openingId: 'o-1', recordedDate: '2026-01-05', originalCreatedAt: '2026-01-10T09:00:00Z' },
      formatters,
    ),
    { label: '05 Jan 2026', available: true },
  );
  assert.deepEqual(
    batchRecordedDateInfo(
      { source: 'opening', openingId: 'o-2', recordedDate: null, originalCreatedAt: '2026-01-10T09:00:00Z' },
      formatters,
    ),
    { label: 'Date unavailable', available: false },
  );
  assert.deepEqual(
    batchRecordedDateInfo(
      { source: 'adjustment', adjustmentId: 'a-1', originalCreatedAt: '2026-04-10T20:30:00Z' },
      formatters,
    ),
    { label: '11 Apr 2026', available: true },
  );
  assert.deepEqual(
    batchRecordedDateInfo(
      { source: 'in_house_dilution', reserveId: 'res-1', originalCreatedAt: '2026-04-10T10:00:00Z' },
      formatters,
    ),
    { label: '10 Apr 2026', available: true },
  );
  assert.deepEqual(
    batchRecordedDateInfo(
      { itemKind: 'combo', assemblyId: 'asm-1', originalCreatedAt: '2026-05-01T00:15:00Z' },
      formatters,
    ),
    { label: '01 May 2026', available: true },
  );
  assert.deepEqual(
    batchRecordedDateInfo({ source: 'adjustment', adjustmentId: 'a-2' }, formatters),
    { label: 'Date unavailable', available: false },
  );
});

test('remainingBatchExpiries preserves lot grouping and earliest-expiry order', () => {
  const groups = remainingBatchExpiries([
    { lotId: 'lot-pr', batchNo: 'B-PR', receiptNumber: 'PR-10', receivedDate: '2026-03-01', expiryDate: '2026-09-01', quantity: '3.00' },
    { lotId: 'lot-pr', batchNo: 'B-PR', receiptNumber: 'PR-10', receivedDate: '2026-03-01', expiryDate: '2026-09-01', quantity: '2.50' },
    { lotId: 'lot-op', batchNo: 'B-OP', source: 'opening', recordedDate: '2026-01-01', expiryDate: '2026-06-01', quantity: '4.00' },
    { lotId: 'lot-zero', batchNo: 'B-ZERO', source: 'adjustment', expiryDate: '2026-05-01', quantity: '0.00' },
  ]);
  assert.deepEqual(
    groups.map((g) => ({ key: g.key, quantity: g.quantity })),
    [
      { key: 'lot-op', quantity: '4.00' },
      { key: 'lot-pr', quantity: '5.50' },
    ],
  );
});

test('lotRecordedDate enforces source-specific provenance and active timezone day', () => {
  const ist = { dateFormat: 'dd-mmm-yyyy', timeZone: 'Asia/Kolkata', clock: '12' };
  const utc = { dateFormat: 'dd-mmm-yyyy', timeZone: 'UTC', clock: '12' };

  assert.equal(
    lotRecordedDate({ receiptId: 'r-1', receivedDate: '2026-02-14', originalCreatedAt: '2026-02-16T09:00:00Z' }, ist),
    '2026-02-14',
  );
  assert.equal(
    lotRecordedDate({ receiptId: 'r-2', receivedDate: null, originalCreatedAt: '2026-02-16T09:00:00Z' }, ist),
    null,
  );
  assert.equal(
    lotRecordedDate({ source: 'opening', openingId: 'o-1', recordedDate: '2026-01-05', originalCreatedAt: '2026-01-10T09:00:00Z' }, ist),
    '2026-01-05',
  );
  assert.equal(
    lotRecordedDate({ source: 'opening', openingId: 'o-2', recordedDate: null, originalCreatedAt: '2026-01-10T09:00:00Z' }, ist),
    null,
  );
  assert.equal(
    lotRecordedDate({ source: 'adjustment', adjustmentId: 'a-1', originalCreatedAt: '2026-04-10T20:30:00Z' }, utc),
    '2026-04-10',
  );
  assert.equal(
    lotRecordedDate({ source: 'adjustment', adjustmentId: 'a-1', originalCreatedAt: '2026-04-10T20:30:00Z' }, ist),
    '2026-04-11',
  );
  assert.equal(
    lotRecordedDate({ source: 'in_house_dilution', reserveId: 'res-1', originalCreatedAt: '2026-04-10T20:30:00Z' }, ist),
    '2026-04-11',
  );
  assert.equal(
    lotRecordedDate({ itemKind: 'combo', assemblyId: 'asm-1', originalCreatedAt: '2026-04-10T20:30:00Z' }, ist),
    '2026-04-11',
  );
  assert.equal(lotRecordedDate({ source: 'opening', recordedDate: '2026-02-30' }, ist), null);
  assert.equal(lotRecordedDate({}, ist), null);
});

test('sortStockLotsByRecordedDate orders newest local recorded day first with deterministic tie-breakers and undated lots last', () => {
  const ist = { dateFormat: 'dd-mmm-yyyy', timeZone: 'Asia/Kolkata', clock: '12' };
  const utc = { dateFormat: 'dd-mmm-yyyy', timeZone: 'UTC', clock: '12' };

  const grouped = groupStockLots([
    { lotId: 'lot-undated-pr', batchNo: 'B-99', receiptId: 'r-missing', receivedDate: null, originalCreatedAt: '2026-04-20T09:00:00Z', quantity: '1.00' },
    { lotId: 'lot-undated-op', batchNo: 'B-98', source: 'opening', openingId: 'o-missing', recordedDate: null, originalCreatedAt: '2026-04-19T09:00:00Z', quantity: '1.00' },
    { lotId: 'lot-old', batchNo: 'B-1', source: 'opening', openingId: 'o-1', recordedDate: '2026-03-01', originalCreatedAt: '2026-03-01T08:00:00Z', quantity: '10.00' },
    { lotId: 'lot-pr-11-early', batchNo: 'B-10', receiptId: 'r-1', receivedDate: '2026-04-11', originalCreatedAt: '2026-04-10T19:00:00Z', quantity: '5.00' },
    { lotId: 'lot-adj-boundary', batchNo: 'B-5', source: 'adjustment', adjustmentId: 'a-1', originalCreatedAt: '2026-04-10T20:30:00Z', quantity: '2.00' },
    { lotId: 'lot-pr-11-same-ts-b', batchNo: 'B-12', receiptId: 'r-2', receivedDate: '2026-04-11', originalCreatedAt: '2026-04-10T19:00:00Z', quantity: '3.00' },
    { lotId: 'lot-pr-11-same-ts-a', batchNo: 'B-2', receiptId: 'r-3', receivedDate: '2026-04-11', originalCreatedAt: '2026-04-10T19:00:00Z', quantity: '4.00' },
  ]);

  // In Asia/Kolkata, lot-adj-boundary (2026-04-10T20:30:00Z) is 2026-04-11, newer timestamp than 19:00Z
  assert.deepEqual(
    sortStockLotsByRecordedDate(grouped, ist).map((g) => g.key),
    [
      'lot-adj-boundary',
      'lot-pr-11-same-ts-a',
      'lot-pr-11-early',
      'lot-pr-11-same-ts-b',
      'lot-old',
      'lot-undated-pr',
      'lot-undated-op',
    ],
  );

  // In UTC, lot-adj-boundary is 2026-04-10, so it sorts after the 2026-04-11 PR lots
  assert.deepEqual(
    sortStockLotsByRecordedDate(grouped, utc).map((g) => g.key),
    [
      'lot-pr-11-same-ts-a',
      'lot-pr-11-early',
      'lot-pr-11-same-ts-b',
      'lot-adj-boundary',
      'lot-old',
      'lot-undated-pr',
      'lot-undated-op',
    ],
  );
});
