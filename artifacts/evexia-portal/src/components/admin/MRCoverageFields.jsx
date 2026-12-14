import { useEffect, useRef, useState } from 'react';
import MRReferenceSelect from './MRReferenceSelect.jsx';
import TerritoryMultiSelect from './TerritoryMultiSelect.jsx';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import { mrTerritoryChoices } from '../../services/serverMRs.js';
import './territory.css';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const choiceDisabled = (item, saved) => item.deleted || (item.status !== 'active' && item.id !== saved);

// New territory choices: one Zone, optional single HQ, optional multiple Areas.
// Historical multiple-HQ assignments remain facts, not an editor selection.
export default function MRCoverageFields({ mr, values, patch, errors, disabled, onBusyChange }) {
  const confirm = usePlatformConfirm();
  const multipleHQs = values.hqIds.length > 1;
  const selectedHQ = values.hqIds.length === 1 ? values.hqIds[0] : '';
  const [hqNames, setHQNames] = useState({});
  const [confirming, setConfirming] = useState(false);
  const confirmationBusy = useRef(false);
  const latest = useRef({ values, disabled });
  latest.current = { values, disabled };
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function confirmChange(message, options) {
    if (confirmationBusy.current || disabled) return false;
    confirmationBusy.current = true;
    setConfirming(true);
    try {
      const accepted = await confirm(message, options);
      return accepted && mounted.current && latest.current.values === values && !latest.current.disabled;
    } finally {
      confirmationBusy.current = false;
      if (mounted.current) setConfirming(false);
    }
  }
  const locked = disabled || confirming;
  const hqKey = `hq-${values.zoneId}`;
  const areaKey = `area-${values.zoneId}-${values.hqIds.join(',')}`;
  const [hqLoad, setHqLoad] = useState(null);
  const [areaLoad, setAreaLoad] = useState(null);
  const hqState = hqLoad?.key === hqKey ? hqLoad.state : 'loading';
  const areaState = areaLoad?.key === areaKey ? areaLoad.state : 'loading';
  const explicitMode = values.coverageScope !== null;
  const unsettled = confirming || (explicitMode && Boolean(values.zoneId) && (hqState !== 'ready' || (Boolean(selectedHQ) && areaState !== 'ready')));
  const busyRef = useRef(onBusyChange);
  busyRef.current = onBusyChange;
  useEffect(() => { busyRef.current?.(unsettled); }, [unsettled]);
  useEffect(() => () => busyRef.current?.(false), []);
  const savedZones = mr?.assignedZones?.length ? mr.assignedZones : (mr?.zoneIds || []).map((id) => ({ id, name: id === mr?.zoneId ? mr.zoneName : '' }));
  const savedHQs = mr?.assignedHeadquarters?.length ? mr.assignedHeadquarters
    : mr?.hq ? [{ id: mr.hq, name: mr.hqName }] : [];
  const zoneReq = (kind, params, signal) => mrTerritoryChoices('zones', params, signal);
  const hqReq = (kind, params, signal) => mrTerritoryChoices('headquarters', { ...params, zoneId: values.zoneId }, signal);
  const areaReq = (kind, params, signal) => mrTerritoryChoices('areas', { ...params, zoneId: values.zoneId, hqIds: values.hqIds }, signal);

  async function changeZone(next) {
    if (locked || confirmationBusy.current || next === values.zoneId) return;
    const lost = values.hqIds.length + values.areaIds.length;
    const multiple = savedZones.length > 1 && !values.zoneId;
    if ((lost || multiple) && !await confirmChange(`${multiple ? 'Choosing one Zone replaces all saved Zone assignments when you save. ' : ''}Changing the Zone clears ${plural(values.hqIds.length, 'selected HQ')} and ${plural(values.areaIds.length, 'selected Area')}. Coverage becomes Entire Zone until you choose again.`, { actionLabel: 'Change Zone and clear' })) return;
    setHqLoad(null);
    setAreaLoad(null);
    setHQNames({});
    patch({ zoneId: next, zoneIds: next ? [next] : [], hqIds: [], areaIds: [] });
  }
  async function changeHQ(next) {
    if (locked || confirmationBusy.current || (!multipleHQs && next === selectedHQ)) return;
    if (multipleHQs || values.areaIds.length || !next) {
      const message = `${multipleHQs ? 'This replaces all saved HQ assignments when you save. ' : ''}${values.areaIds.length ? `Changing HQ clears all ${plural(values.areaIds.length, 'selected Area')}. ` : ''}${next ? 'Coverage becomes the Entire selected HQ until you choose Areas.' : 'Clearing HQ broadens responsibility to the Entire Zone.'}`;
      if (!await confirmChange(message, { actionLabel: next ? 'Replace HQ and clear Areas' : 'Clear HQ and broaden' })) return;
    }
    setAreaLoad(null);
    patch({ hqIds: next ? [next] : [], areaIds: [] });
  }
  async function removeArea(id) {
    if (locked || confirmationBusy.current || multipleHQs) return;
    const rest = values.areaIds.filter((value) => value !== id);
    if (!rest.length && !await confirmChange('Removing the last Area broadens this MR\u2019s responsibility to the Entire selected HQ.', { actionLabel: 'Broaden to selected HQ' })) return;
    patch({ areaIds: rest });
  }
  async function clearAreas() {
    if (locked || confirmationBusy.current || multipleHQs) return;
    const n = values.areaIds.length;
    if (!n) return;
    if (!await confirmChange(`Clear all ${plural(n, 'Area')}? Coverage broadens to Entire selected HQ.`, { actionLabel: 'Clear and broaden' })) return;
    patch({ areaIds: [] });
  }

  return <div className="mr-form__field mr-form__field--wide territory-panel" data-testid="mr-coverage">
    <div className="territory-panel__grid">
      <div className="territory-panel__level">
        <label className="mr-form__label" htmlFor="mr-zoneId">Zone <span className="mr-form__required" aria-hidden="true">*</span></label>
        <MRReferenceSelect id="mr-zoneId" kind="zones" label="Zone" value={values.zoneId} savedName={savedZones.find((zone) => zone.id === values.zoneId)?.name || (values.zoneId === mr?.zoneId ? mr?.zoneName : undefined)}
          onChange={changeZone} requestChoices={zoneReq} placeholder="Select one Zone" required disabled={locked}
          isDisabled={choiceDisabled} invalid={Boolean(errors.zoneId)} describedBy={errors.zoneId ? 'mr-zoneId-error' : undefined}
          emptyGuidance="No Zones available. Add one in Zone Master first." testId="select-mr-zone" />
        {errors.zoneId && <p id="mr-zoneId-error" className="mr-form__error" role="alert">{errors.zoneId}</p>}
      </div>
      <div className="territory-panel__level">
        <label className="mr-form__label" htmlFor="mr-hqIds">HQ <span className="territory-panel__opt">optional</span></label>
        <MRReferenceSelect key={hqKey} id="mr-hqIds" kind="headquarters" label="HQ" value={selectedHQ}
          savedName={hqNames[selectedHQ] || savedHQs.find((hq) => hq.id === selectedHQ)?.name} requestChoices={hqReq}
          onHydrate={(rows) => setHQNames((known) => ({ ...known, ...Object.fromEntries(rows.map((hq) => [hq.id, hq.name])) }))}
          disabled={locked || !values.zoneId} onChange={changeHQ}
          placeholder={multipleHQs ? 'Choose one HQ or clear saved assignments' : 'No HQ — Entire Zone'}
          isDisabled={choiceDisabled} onStateChange={(state) => setHqLoad({ key: hqKey, state })}
          invalid={Boolean(errors.hqIds || errors.hq)} describedBy="mr-hq-help"
          emptyGuidance="No HQs in this Zone." testId="select-mr-hq" />
        {(errors.hqIds || errors.hq) && <p className="mr-form__error" role="alert">{errors.hqIds || errors.hq}</p>}
      </div>
      <div className="territory-panel__level">
        <div className="territory-panel__level-head"><label className="mr-form__label" htmlFor="mr-areaIds">Areas <span className="territory-panel__opt">optional</span></label>
          {values.areaIds.length > 0 && !multipleHQs && <button type="button" className="territory-panel__clear" disabled={locked || !values.zoneId} onClick={clearAreas}>Clear all</button>}</div>
        {multipleHQs ? <input id="mr-areaIds" className="mr-form__control" disabled readOnly value="Saved Areas retained" aria-describedby="mr-territory-legacy" />
          : <TerritoryMultiSelect scopeKey={areaKey} id="mr-areaIds" kind="areas" label="Areas" noun="Area" values={values.areaIds}
          savedChoices={mr?.assignedAreas || []} requestChoices={areaReq} disabled={locked || !values.zoneId || !selectedHQ}
          disabledReason={!values.zoneId ? 'Choose a Zone first.' : selectedHQ ? '' : 'Choose one HQ first.'} onAdd={(id) => patch({ areaIds: [...values.areaIds, id] })} onRemove={removeArea} onStateChange={(state) => setAreaLoad({ key: areaKey, state })}
          invalid={Boolean(errors.areaIds)} emptyGuidance="No Areas in the selected HQ." />}
        {errors.areaIds && <p className="mr-form__error" role="alert">{errors.areaIds}</p>}
      </div>
    </div>
    <div className="mr-form__territory-help">
      <p id="mr-hq-help" className="mr-form__hint">{multipleHQs
        ? `Saved HQ assignments: ${values.hqIds.map((id) => savedHQs.find((hq) => hq.id === id)?.name || id).join(', ')}. Unrelated edits keep these assignments. Choose one HQ or deliberately clear them before changing Areas.`
        : !values.zoneId ? 'Choose a Zone first.'
          : values.areaIds.length ? `MR is responsible for the ${values.areaIds.length === 1 ? 'selected Area' : `${values.areaIds.length} selected Areas`} only.`
            : selectedHQ ? 'MR is responsible for the entire selected HQ. Add Areas to narrow responsibility.'
              : 'MR is responsible for the entire Zone. Select an HQ to narrow responsibility.'}</p>
      {savedZones.length > 1 && !values.zoneId && <p className="mr-form__hint">Saved Zones: {savedZones.map((zone) => zone.name || 'Unavailable Zone').join(', ')}. Choose one Zone before changing territory. Unrelated edits keep all saved assignments.</p>}
      {multipleHQs && <p id="mr-territory-legacy" className="mr-form__hint">Saved Areas: {values.areaIds.map((id) => mr?.assignedAreas?.find((area) => area.id === id)?.name || id).join(', ') || 'None'}. Unchanged until you deliberately change territory.</p>}
    </div>
  </div>;
}
