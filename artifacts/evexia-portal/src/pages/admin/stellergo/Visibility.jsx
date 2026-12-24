import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Save, X } from 'lucide-react';
import Dialog from '../../../components/admin/Dialog.jsx';
import { listZoneChoices, setTemplateVisibility } from '../../../services/stellergoTemplates.js';
import ZoneSelect from './ZoneSelect.jsx';

const MODES = [['all', 'All zones'], ['zones', 'Selected zones'], ['hidden', 'Hidden']];
export const visibilityComplete = (v) => !!v?.mode && (v.mode !== 'zones' || v.zones.length > 0);
export function visibilityLabel(v) {
  if (v?.mode !== 'zones') return MODES.find(([mode]) => mode === v?.mode)?.[1] || 'Not chosen';
  return v.zones.map((z) => (z.eligible === false ? `${z.name} (retired)` : z.name)).join(', ') || 'Selected zones';
}

export function VisibilityFields({ id, value, onChange, disabled, invalid }) {
  return (
    <fieldset className="stg-visibility" disabled={disabled}>
      <legend className="sr-only">Visible to Doctors and MRs in</legend>
      <div className="stg-visibility__modes">
        {MODES.map(([mode, label]) => (
          <label key={mode}>
            <input type="radio" name={`${id}-mode`} value={mode} checked={value.mode === mode} aria-invalid={(invalid && !value.mode) || undefined}
              onChange={() => onChange({ ...value, mode })} data-testid={`radio-${id}-${mode}`} /> {label}
          </label>
        ))}
      </div>
      {value.mode === 'zones' && <>
        <ZoneSelect id={`${id}-zones`} label="Zones" multiple placeholder="Choose zones" loadChoices={listZoneChoices} disabled={disabled}
          invalid={invalid && !value.zones.length} selected={value.zones} onSelect={(zones) => onChange({ ...value, zones: zones.slice(0, 100) })} />
        <ZoneChips value={value} onChange={onChange} />
      </>}
    </fieldset>
  );
}

function ZoneChips({ value, onChange, tooltips }) {
  if (!value.zones.length) return null;
  return (
    <ul className="stg-zone-chips">
      {value.zones.map((z) => <li key={z.id} className={`stg-chip${z.eligible === false ? ' stg-chip--warn' : ''}`}>
        <span>{z.name}{z.eligible === false ? ' (retired)' : ''}</span>
        <button type="button" className="stg-zone-remove" aria-label={`Remove zone ${z.name}`} title={tooltips ? `Remove zone ${z.name}` : undefined}
          onClick={() => onChange({ ...value, zones: value.zones.filter((x) => x.id !== z.id) })}><X size={12} aria-hidden="true" /></button>
      </li>)}
    </ul>
  );
}

const MODE_HELP = {
  all: 'Doctors and MRs can see it for every appointment, in any zone.',
  zones: 'Doctors and MRs see it only when the appointment’s Doctor is in a chosen zone.',
  hidden: 'Not offered to Doctors or MRs. Saved results that already use it keep it.',
};
const HINT_ID = 'template-visibility-hint';

// Dialog-only layout; the new-template form keeps the compact VisibilityFields.
function VisibilityOptions({ id, value, onChange, disabled }) {
  const count = value.zones.length;
  return (
    <fieldset className="stg-visibility stg-vis-options" disabled={disabled}>
      <legend className="sr-only">Visible to Doctors and MRs in</legend>
      {MODES.map(([mode, label]) => (
        <div key={mode} className="stg-vis-option" data-selected={value.mode === mode || undefined}>
          <label>
            <input type="radio" name={`${id}-mode`} value={mode} checked={value.mode === mode} aria-labelledby={`${id}-${mode}-label`} aria-describedby={`${id}-${mode}-help`}
              onChange={() => onChange({ ...value, mode })} data-testid={`radio-${id}-${mode}`} />
            <span>
              <strong id={`${id}-${mode}-label`}>{label}</strong>
              <span id={`${id}-${mode}-help`} className="stg-vis-option__help">{MODE_HELP[mode]}</span>
            </span>
          </label>
          {mode === 'zones' && value.mode === 'zones' && <div className="stg-vis-option__zones">
            <ZoneSelect id={`${id}-zones`} label="Zones" multiple placeholder="Choose zones" loadChoices={listZoneChoices} disabled={disabled}
              selected={value.zones} onSelect={(zones) => onChange({ ...value, zones: zones.slice(0, 100) })} />
            {count
              ? <span className="stg-vis-option__count">{count} {count === 1 ? 'zone' : 'zones'} chosen</span>
              : <span className="stg-vis-option__count" id={HINT_ID}>Choose at least one zone to save.</span>}
            <ZoneChips value={value} onChange={onChange} tooltips />
          </div>}
        </div>
      ))}
    </fieldset>
  );
}

// Applies to the whole saved template at once; no new version or PDF.
export function VisibilityDialog({ template, onSaved, onClose }) {
  const [value, setValue] = useState(template.visibility);
  const [state, setState] = useState({ saving: false, error: '' });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function save() {
    setState({ saving: true, error: '' });
    try {
      const saved = await setTemplateVisibility(template.id, value);
      if (alive.current) onSaved(saved);
    } catch (e) {
      if (alive.current) setState({ saving: false, error: e.message || 'Visibility was not saved.' });
    }
  }
  return (
    <Dialog title="Template visibility" eyebrow={template.name} className="admin-dialog--scroll stg-visibility-dialog" closeTitle="Close" onClose={onClose} dismissDisabled={state.saving} footer={<>
      <button type="button" className="admin-button admin-button--secondary stg-icon-btn" aria-label="Cancel" title="Cancel" disabled={state.saving} onClick={onClose}><X size={18} aria-hidden="true" /></button>
      <button type="button" className="admin-button stg-icon-btn" aria-label={state.saving ? 'Saving…' : 'Save visibility'} title={state.saving ? 'Saving…' : 'Save visibility'} aria-busy={state.saving || undefined}
        aria-describedby={value.mode === 'zones' && !value.zones.length ? HINT_ID : undefined} disabled={state.saving || !visibilityComplete(value)} onClick={save} data-testid="button-save-visibility">
        {state.saving ? <LoaderCircle size={18} className="stg-spin" aria-hidden="true" /> : <Save size={18} aria-hidden="true" />}
      </button>
    </>}>
      <div className="admin-dialog__body">
        <VisibilityOptions id="template-visibility" value={value} onChange={setValue} disabled={state.saving} />
        {state.error && <div className="admin-feedback admin-feedback--error" role="alert">{state.error}</div>}
      </div>
    </Dialog>
  );
}
