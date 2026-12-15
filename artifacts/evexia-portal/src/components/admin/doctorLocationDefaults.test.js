import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultLocationPatch, derivedLocationOf, resolveDoctorLocationState } from './doctorLocationDefaults.js';

const zoneOnlyMR = {
  defaultLocation: { zoneId: 'z1', zoneName: 'North', hqId: null, hqName: null, areaId: null, areaName: null },
  singleLocation: null,
};
const hqMR = {
  defaultLocation: { zoneId: 'z1', zoneName: 'North', hqId: 'h1', hqName: 'Delhi', areaId: null, areaName: null },
  singleLocation: null,
};
const singleAreaMR = {
  defaultLocation: { zoneId: 'z1', zoneName: 'North', hqId: 'h1', hqName: 'Delhi', areaId: 'a1', areaName: 'Central' },
  singleLocation: { zoneId: 'z1', zoneName: 'North', hqId: 'h1', hqName: 'Delhi', areaId: 'a1', areaName: 'Central' },
};
const legacyMR = { defaultLocation: null, singleLocation: null };
const singleFallbackMR = {
  singleLocation: { zoneId: 'z1', zoneName: 'North', hqId: 'h1', hqName: 'Delhi', areaId: 'a1', areaName: 'Central' },
};

test('initial load fills every unambiguous level from defaultLocation or singleLocation fallback', () => {
  assert.deepEqual(defaultLocationPatch(zoneOnlyMR), { zoneId: 'z1', hqId: '', areaId: '' });
  assert.deepEqual(defaultLocationPatch(hqMR), { zoneId: 'z1', hqId: 'h1', areaId: '' });
  assert.deepEqual(defaultLocationPatch(singleAreaMR), { zoneId: 'z1', hqId: 'h1', areaId: 'a1' });
  assert.deepEqual(defaultLocationPatch(singleFallbackMR), { zoneId: 'z1', hqId: 'h1', areaId: 'a1' });
  assert.equal(defaultLocationPatch(legacyMR), null);
  assert.equal(derivedLocationOf(singleFallbackMR)?.areaName, 'Central');
});

test('selecting a broader MR preserves already-chosen compatible lower levels', () => {
  const chosen = { zoneId: 'z1', hqId: 'h1', areaId: 'a1' };
  assert.deepEqual(defaultLocationPatch(zoneOnlyMR, chosen), { zoneId: 'z1', hqId: 'h1', areaId: 'a1' });
  assert.deepEqual(defaultLocationPatch(hqMR, chosen), { zoneId: 'z1', hqId: 'h1', areaId: 'a1' });
  assert.deepEqual(defaultLocationPatch(zoneOnlyMR, { zoneId: 'z1', hqId: 'h1', areaId: '' }), { zoneId: 'z1', hqId: 'h1', areaId: '' });
});

test('switching to an MR in a different Zone or HQ clears incompatible lower levels', () => {
  const chosen = { zoneId: 'z1', hqId: 'h1', areaId: 'a1' };
  const otherZoneMR = { defaultLocation: { zoneId: 'z2', zoneName: 'West', hqId: null, hqName: null, areaId: null, areaName: null } };
  const otherHqMR = { defaultLocation: { zoneId: 'z1', zoneName: 'North', hqId: 'h2', hqName: 'Noida', areaId: null, areaName: null } };

  assert.deepEqual(defaultLocationPatch(otherZoneMR, chosen), { zoneId: 'z2', hqId: '', areaId: '' });
  assert.deepEqual(defaultLocationPatch(otherHqMR, chosen), { zoneId: 'z1', hqId: 'h2', areaId: '' });
  assert.deepEqual(defaultLocationPatch(singleAreaMR, { zoneId: 'z2', hqId: 'h9', areaId: 'a9' }), { zoneId: 'z1', hqId: 'h1', areaId: 'a1' });
});

test('editing an existing blank-location Doctor with partial auto-fill still allows unrelated saves', () => {
  const legacyDoctor = { id: 'doc1', mrId: 'mr1', zoneId: null, hqId: null, areaId: null };
  const baseline = { mrId: 'mr1', zoneId: 'z1', hqId: 'h1', areaId: '' };

  // Unrelated field edit (location untouched) keeps locationRequired false and submits nulls
  const unrelated = resolveDoctorLocationState({
    doctor: legacyDoctor,
    values: { mrId: 'mr1', zoneId: 'z1', hqId: 'h1', areaId: '' },
    baseline,
  });
  assert.equal(unrelated.partialAutoFillUnchanged, true);
  assert.equal(unrelated.locationChanged, false);
  assert.equal(unrelated.locationRequired, false);
  assert.deepEqual(unrelated.submittedLocation, { zoneId: null, hqId: null, areaId: null });

  // Completing Area adopts the full 3-level location
  const completed = resolveDoctorLocationState({
    doctor: legacyDoctor,
    values: { mrId: 'mr1', zoneId: 'z1', hqId: 'h1', areaId: 'a1' },
    baseline,
  });
  assert.equal(completed.partialAutoFillUnchanged, false);
  assert.equal(completed.locationChanged, true);
  assert.equal(completed.locationRequired, true);
  assert.deepEqual(completed.submittedLocation, { zoneId: 'z1', hqId: 'h1', areaId: 'a1' });

  // Changing HQ without choosing Area requires completing location
  const changedHq = resolveDoctorLocationState({
    doctor: legacyDoctor,
    values: { mrId: 'mr1', zoneId: 'z1', hqId: 'h2', areaId: '' },
    baseline,
  });
  assert.equal(changedHq.locationRequired, true);

  // Changing MR requires completing location
  const changedMr = resolveDoctorLocationState({
    doctor: legacyDoctor,
    values: { mrId: 'mr2', zoneId: 'z1', hqId: 'h1', areaId: '' },
    baseline,
  });
  assert.equal(changedMr.locationRequired, true);
});
