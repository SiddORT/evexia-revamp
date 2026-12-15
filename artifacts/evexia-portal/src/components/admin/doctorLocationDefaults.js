export const LOCATION_KEYS = ['zoneId', 'hqId', 'areaId'];

export function derivedLocationOf(mr) {
  return mr?.defaultLocation || mr?.singleLocation || null;
}

export function defaultLocationPatch(mr, current = null) {
  const loc = derivedLocationOf(mr);
  if (!loc?.zoneId) return null;
  const zoneId = String(loc.zoneId);
  const hqId = loc.hqId ? String(loc.hqId) : '';
  const areaId = loc.areaId ? String(loc.areaId) : '';
  if (!current) return { zoneId, hqId, areaId };

  const curZone = String(current.zoneId || '');
  const curHq = String(current.hqId || '');
  const curArea = String(current.areaId || '');

  if (areaId) return { zoneId, hqId, areaId };
  if (hqId) {
    return curZone === zoneId && curHq === hqId
      ? { zoneId, hqId, areaId: curArea }
      : { zoneId, hqId, areaId: '' };
  }
  return curZone === zoneId
    ? { zoneId, hqId: curHq, areaId: curHq ? curArea : '' }
    : { zoneId, hqId: '', areaId: '' };
}

export function resolveDoctorLocationState({ doctor, fixedMR = null, values, baseline }) {
  const savedLocation = LOCATION_KEYS.map((key) => String(doctor?.[key] ?? ''));
  const hasSavedLocation = savedLocation.some(Boolean);
  const locationComplete = LOCATION_KEYS.every((key) => Boolean(String(values[key] ?? '').trim()));
  const sameMR = String(values.mrId ?? '') === String(doctor?.mrId ?? '');
  const partialAutoFillUnchanged = Boolean(doctor) && !hasSavedLocation && !locationComplete
    && sameMR && LOCATION_KEYS.every((key) => String(values[key] ?? '') === String(baseline[key] ?? ''));
  const locationChanged = !partialAutoFillUnchanged
    && LOCATION_KEYS.some((key, index) => String(values[key] ?? '') !== savedLocation[index]);
  const locationRequired = !doctor || locationChanged || (!fixedMR && !sameMR);
  const submittedLocation = partialAutoFillUnchanged
    ? { zoneId: null, hqId: null, areaId: null }
    : {
      zoneId: String(values.zoneId ?? '').trim() || null,
      hqId: String(values.hqId ?? '').trim() || null,
      areaId: String(values.areaId ?? '').trim() || null,
    };
  return { hasSavedLocation, locationComplete, partialAutoFillUnchanged, locationChanged, locationRequired, submittedLocation };
}
