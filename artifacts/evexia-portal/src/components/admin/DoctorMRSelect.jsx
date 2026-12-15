import { useRef, useState } from 'react';
import MRReferenceSelect from './MRReferenceSelect.jsx';
import { doctorMRChoices } from '../../services/serverDoctors.js';

// `location` (Doctor form only) requests assignment_only=true once a valid
// top-down location (Zone, Zone+HQ, or Zone+HQ+Area) is chosen so search,
// paging and saved hydration are strictly limited to MRs covering that
// location. Before Zone is chosen, unscoped choices allow picking an MR to
// fill unambiguous location levels automatically.
export default function DoctorMRSelect({ id = 'doctor-mrId', value, savedName, onChange, onHydrate, error, testId = 'select-doctor-mrId', labelClassName = 'mr-form__label', label = 'MR Name', required = true, location, suppressIncompatible = false, disabled = false }) {
  const scoped = location !== undefined;
  const hasLocation = scoped && Boolean(location.zoneId) && !(location.areaId && !location.hqId);
  const [incompatible, setIncompatible] = useState(false);
  const seen = useRef(new Set());
  const valueRef = useRef(value);
  valueRef.current = value;
  const scopeKey = hasLocation ? `${location.zoneId}|${location.hqId || ''}|${location.areaId || ''}` : 'all';
  const request = (_, params, signal) => doctorMRChoices({
    ...params, include_saved: params.includeSaved, includeSaved: undefined,
    ...(hasLocation ? {
      assignment_only: true,
      zone_id: location.zoneId,
      ...(location.hqId ? { hq_id: location.hqId } : {}),
      ...(location.areaId ? { area_id: location.areaId } : {}),
    } : {}),
  }, signal);
  const showIncompatible = incompatible && !suppressIncompatible;
  return <><label className={labelClassName} htmlFor={id}>{label}</label><MRReferenceSelect key={scopeKey}
    id={id} name={scoped ? 'mrId' : undefined} kind="managers" label={label} value={value}
    savedName={savedName} onChange={(next, item) => { setIncompatible(false); onChange(next, item); }}
    onHydrate={(items) => { items.forEach((item) => seen.current.add(item.id)); onHydrate?.(items); }}
    onStateChange={(state) => {
      if (state === 'loading') seen.current = new Set();
      if (hasLocation && state === 'ready') setIncompatible(Boolean(valueRef.current) && !seen.current.has(valueRef.current));
      if (!hasLocation) setIncompatible(false);
    }}
    requestChoices={request} disabled={disabled}
    invalid={Boolean(error) || showIncompatible} required={required} placeholder="Select an MR" testId={testId}
    emptyGuidance={hasLocation ? 'No active MR covers this location. Update MR coverage in MR Master, or choose a different location.' : 'Search for an active shared MR. New assignments require an active Zone.'} />
    {showIncompatible && <p className="doctor-form__notice" role="status" data-testid="notice-doctor-mr-incompatible">The saved MR{savedName ? ` (${savedName})` : ''} does not cover this location. It has not been removed; choose an eligible MR or the server will reject the save.</p>}</>;
}
