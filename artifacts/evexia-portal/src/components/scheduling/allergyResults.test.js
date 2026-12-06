import test from 'node:test';
import assert from 'node:assert/strict';
import { applyProposals, blankRow, buildPayload, emptyDraft, measureError, normMeasure, sameDraft, uploadError, validateDraft, isAmbiguous, resultAdoption } from './allergyResults.js';

test('blank measurement is missing, never zero', () => {
  assert.equal(normMeasure(''), null);
  assert.equal(normMeasure('  '), null);
  assert.equal(normMeasure('0'), '0');
});

test('decimal strings preserved without rounding', () => {
  const d = emptyDraft();
  d.histamine.wheal = '10'; d.rows = [{ ...blankRow(), name: 'Synthetic A', wheal: '8.500001', erythema: '' }];
  const p = buildPayload(d, { expectedRevision: 0, requestId: 'x' });
  assert.equal(p.rows[0].wheal, '8.500001');
  assert.equal(p.rows[0].erythema, null);
  assert.equal(p.reviewed, true);
  assert.deepEqual(p.saline, { wheal: null, erythema: null });
});

test('measurement bounds', () => {
  assert.equal(measureError('1000'), '');
  assert.notEqual(measureError('1000.1'), '');
  assert.notEqual(measureError('-1'), '');
  assert.notEqual(measureError('1.1234567'), '');
  assert.notEqual(measureError('1e2'), '');
});

test('validation flags names', () => {
  const d = emptyDraft();
  const a = { ...blankRow(), name: 'Synthetic A' }; const b = { ...blankRow(), name: 'synthetic a' }; const c = blankRow();
  d.rows = [a, b, c];
  const e = validateDraft(d);
  assert.ok(e[`${b.key}.name`]); assert.ok(e[`${c.key}.name`]); assert.ok(!e[`${a.key}.name`]);
});

test('proposals report replacements and keep provenance', () => {
  const d = emptyDraft(); d.rows = [{ ...blankRow(), name: 'Synthetic A', wheal: '3' }];
  const rid = '00000000-0000-4000-8000-000000000001';
  const { draft, replaced } = applyProposals(d, [
    { name: 'Synthetic A', wheal: '4', erythema: null, source_page: 1, source_row: 2 },
    { name: 'Histamine', wheal: '10', erythema: '12', source_page: 1, source_row: 1 },
    { name: 'Synthetic B', wheal: null, erythema: '2', source_page: 2, source_row: 5 },
  ], rid);
  assert.deepEqual(replaced, ['Synthetic A']);
  assert.equal(d.rows[0].wheal, '3');
  assert.equal(draft.histamine.wheal, '10');
  assert.equal(draft.rows[1].source_row, 5);
  assert.equal(draft.rows[1].source_report_id, rid);
});

test('draft equality ignores whitespace-only blanks', () => {
  const a = emptyDraft(); const b = emptyDraft(); b.histamine.wheal = ' ';
  assert.ok(sameDraft(a, b));
});

test('upload checks', () => {
  assert.equal(uploadError({ name: 'r.pdf', type: 'application/pdf', size: 10 }), '');
  assert.ok(uploadError({ name: 'r.png', type: 'image/png', size: 10 }));
  assert.ok(uploadError({ name: 'r.pdf', type: 'application/pdf', size: 10 * 1024 * 1024 + 1 }));
  assert.ok(isAmbiguous(new Error('net')));
  assert.ok(!isAmbiguous({ status: 409 }));
});

test('renewal and metadata reads cannot overwrite or silently rebase a manual draft', () => {
  const baseline = emptyDraft(), draft = emptyDraft();
  draft.histamine.wheal = '10';
  draft.rows.push({ ...blankRow(), name: 'Synthetic unsaved', wheal: '9.500001' });
  assert.equal(resultAdoption(draft, baseline, 1, 1), 'unchanged');
  assert.equal(resultAdoption(draft, baseline, 1, 2), 'conflict');
  assert.equal(resultAdoption(baseline, baseline, 1, 2), 'replace');
  assert.equal(resultAdoption(draft, baseline, 1, 2, true), 'replace');
  assert.equal(draft.rows[0].wheal, '9.500001');
});

test('invalid Histamine can be saved unresolved without becoming a numeric control', () => {
  const draft = emptyDraft();
  draft.histamine.wheal = 'unreadable';
  draft.rows.push({ ...blankRow(), name: 'Synthetic measured', wheal: '9' });
  assert.deepEqual(validateDraft(draft), {});
  const payload = buildPayload(draft, { expectedRevision: 0, requestId: 'synthetic' });
  assert.equal(payload.histamine.wheal, null);
  assert.equal(payload.histamine.raw_wheal, 'unreadable');
});
