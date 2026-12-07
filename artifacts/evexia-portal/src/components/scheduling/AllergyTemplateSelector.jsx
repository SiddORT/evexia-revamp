import { useEffect, useState } from 'react';
import { allergyScheduleRequest } from '../../auth/adminSession.js';

const uuid = (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const validEntryTemplate = (v) => v && uuid(v.id) && Number.isSafeInteger(v.version) && v.version > 0
  && typeof v.name === 'string' && typeof v.heading === 'string'
  && Array.isArray(v.languages) && v.languages.length === 3 && new Set(v.languages.map((l) => l.id)).size === 3
  && v.languages.every((l) => uuid(l.id) && typeof l.name === 'string')
  && Array.isArray(v.items) && v.items.length > 0 && v.items.length <= 200
  && new Set(v.items.map((i) => i.id)).size === v.items.length
  && v.items.every((i) => uuid(i.id) && v.languages.every((l) => typeof i.texts?.[l.id] === 'string'));

export default function AllergyTemplateSelector({ appointmentId, live, disabled, selected, onChoose }) {
  const [offset, setOffset] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState({ loading: true, error: '', items: [], total: 0 });
  useEffect(() => {
    if (!live) return undefined;
    const c = new AbortController();
    setState((s) => ({ ...s, loading: true, error: '' }));
    allergyScheduleRequest(`/${appointmentId}/templates`, { params: { limit: 25, offset }, signal: c.signal })
      .then((page) => {
        if (c.signal.aborted) return;
        if (!Array.isArray(page?.items) || page.items.length > 25 || !Number.isSafeInteger(page.total) || page.total < 0
            || page.limit !== 25 || page.offset !== offset
            || !page.items.every((i) => uuid(i.id) && Number.isSafeInteger(i.version) && i.version > 0 && typeof i.name === 'string')) {
          throw new Error('Saved template choices could not be confirmed. Retry; your draft is unchanged.');
        }
        setState({ loading: false, error: '', items: page.items, total: page.total });
      }).catch((e) => {
        if (!c.signal.aborted) setState((s) => ({ ...s, loading: false,
          error: e?.status === 403 || e?.status === 404 ? 'Templates are unavailable for this appointment.' : (e.message || 'Saved templates are unavailable. Retry.') }));
      });
    return () => c.abort();
  }, [appointmentId, live, offset, nonce]);
  const pages = state.total > 25;
  return <div className="atr-template-picker">
    <label className="sch-field">Saved Stellergo Kit Test template (optional)
      <select value="" disabled={disabled || state.loading} onChange={(e) => {
        const choice = state.items.find((i) => `${i.id}:${i.version}` === e.target.value);
        if (e.target.value === 'manual') onChoose(null);
        else if (choice) onChoose(choice);
      }} data-testid="select-allergy-template">
        <option value="">{selected ? `${selected.name} · version ${selected.version}` : 'Choose a template, or keep template-less entry'}</option>
        <option value="manual">Template-less manual entry</option>
        {!state.error && state.items.map((i) => <option key={`${i.id}:${i.version}`} value={`${i.id}:${i.version}`}>{i.name} · version {i.version}</option>)}
      </select>
    </label>
    {state.loading ? <p role="status" className="sch-meta">Loading saved templates…</p>
      : state.error ? <p className="sch-error" role="alert">{state.error} Continue with template-less entry{selected ? ' or the retained template' : ''}, or retry.</p>
        : !state.total ? <p className="sch-note">No saved templates. Continue with template-less entry.</p>
          : <p className="sch-meta">{pages ? `Showing ${Math.min(offset + 1, state.total)}–${Math.min(offset + 25, state.total)} of ${state.total}. ` : ''}Choosing changes only your unsaved draft.</p>}
    <div className="sch-actions atr-template-actions">
      {state.error && <button type="button" className="admin-button admin-button--secondary sch-small" disabled={disabled || state.loading} onClick={() => setNonce((n) => n + 1)} data-testid="button-retry-templates">Retry templates</button>}
      {pages && !state.error && <>
        <button type="button" className="admin-button admin-button--secondary sch-small" disabled={disabled || state.loading || !offset} onClick={() => setOffset((n) => Math.max(0, n - 25))} data-testid="button-templates-previous">Previous</button>
        <button type="button" className="admin-button admin-button--secondary sch-small" disabled={disabled || state.loading || offset + 25 >= state.total} onClick={() => setOffset((n) => n + 25)} data-testid="button-templates-more">More</button>
      </>}
      {selected && <button type="button" className="admin-button admin-button--secondary sch-small" disabled={disabled} onClick={() => onChoose(null)} data-testid="button-template-less">Use template-less entry</button>}
    </div>
  </div>;
}

export function TemplateLabels({ template, itemId }) {
  const item = template.items.find((i) => i.id === itemId);
  if (!item) return null;
  return <div className="atr-template-labels">
    {template.languages.map((l) => <div key={l.id}><strong>{l.name}: </strong>
      <span>{item.texts[l.id]}</span>{!item.texts[l.id] && <small>Blank saved label</small>}</div>)}
    <small>Saved item {item.id}. Labels are retained separately from the clinical name below.</small>
  </div>;
}
