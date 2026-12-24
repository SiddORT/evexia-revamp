import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Plus, Search } from 'lucide-react';
import Dialog from '../../../components/admin/Dialog.jsx';
import { allergenEligible, allergenGaps, collectAllergens, listAllergens, listLibraryZones } from '../../../services/stellergoTemplates.js';
import ZoneSelect from './ZoneSelect.jsx';

const LIMIT = 10;
const CAPACITY = 200;

export default function AllergenPicker({ selectedIds, languages, onAddSelected, disabled, full }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="admin-button admin-button--secondary" disabled={disabled || full} aria-haspopup="dialog"
        onClick={() => setOpen(true)} data-testid="button-open-allergen-picker">
        <Plus size={15} aria-hidden="true" /> Add from library
      </button>
      {open && <PickerDialog selectedIds={selectedIds} languages={languages} onAddSelected={onAddSelected} disabled={disabled} onClose={() => setOpen(false)} />}
    </>
  );
}

// Selection survives paging, search and zone changes; nothing reaches the draft until "Add selected".
function PickerDialog({ selectedIds, languages, onAddSelected, disabled, onClose }) {
  const [query, setQuery] = useState('');
  const [zone, setZone] = useState(null);
  const [offset, setOffset] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState({ loading: true, items: [], total: 0, error: '' });
  const [selection, setSelection] = useState(() => new Set());
  const [matching, setMatching] = useState(null); // eligible IDs from Select all, for the current filters
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState({ error: '', message: '' });
  const collection = useRef(null);
  const allRef = useRef(null);
  const tableRef = useRef(null);
  const taken = new Set(selectedIds);

  useEffect(() => { if (tableRef.current) tableRef.current.scrollTop = 0; }, [query, zone?.id, offset]);

  useEffect(() => () => collection.current?.abort(), []);
  useEffect(() => {
    const c = new AbortController();
    setState((s) => ({ ...s, loading: true, error: '' }));
    const timer = setTimeout(() => {
      listAllergens({ query: query.trim(), zoneId: zone?.id, offset, limit: LIMIT, status: 'active' }, c.signal)
        .then((d) => { if (!c.signal.aborted) setState({ loading: false, items: d.items, total: d.total, error: '' }); })
        .catch((e) => { if (!c.signal.aborted) setState({ loading: false, items: [], total: 0, error: e.message || 'Library could not be loaded.' }); });
    }, 220);
    return () => { clearTimeout(timer); c.abort(); };
  }, [query, zone?.id, offset, nonce]);

  const allChecked = !!matching?.length && matching.every((id) => selection.has(id) || taken.has(id));
  const mixed = !allChecked && selection.size > 0;
  useEffect(() => { if (allRef.current) allRef.current.indeterminate = mixed; }, [mixed]);
  const locked = disabled || !!busy;

  function changeFilter(apply) {
    apply(); setOffset(0); setMatching(null); setFeedback({ error: '', message: '' });
    setState((s) => ({ ...s, loading: true }));
  }
  function toggle(id, checked) {
    setSelection((previous) => { const next = new Set(previous); if (checked) next.add(id); else next.delete(id); return next; });
    setFeedback({ error: '', message: '' });
  }
  async function collect(mode, filters, run) {
    if (collection.current) return;
    const c = new AbortController();
    collection.current = c;
    setBusy(mode); setFeedback({ error: '', message: '' });
    try {
      const entries = await collectAllergens(filters, c.signal);
      if (!c.signal.aborted) run(entries);
    } catch (e) {
      if (!c.signal.aborted) setFeedback({ error: e.message || 'Library could not be read. Nothing was added.', message: '' });
    } finally {
      if (collection.current === c) { collection.current = null; if (!c.signal.aborted) setBusy(''); }
    }
  }
  function toggleAll() {
    if (allChecked) { setSelection((previous) => new Set([...previous].filter((id) => !matching.includes(id)))); return; }
    collect('select', { query, zoneId: zone?.id }, (entries) => {
      const ids = entries.filter((a) => !taken.has(a.id) && allergenEligible(a)).map((a) => a.id);
      setMatching(ids);
      setSelection((previous) => new Set([...previous, ...ids]));
      setFeedback({ error: '', message: `${ids.length} eligible results selected across all pages.` });
    });
  }
  // Re-read the active library so only current, still-eligible revisions are added.
  function addSelected() {
    collect('add', {}, (entries) => {
      const chosen = entries.filter((a) => selection.has(a.id));
      if (chosen.length !== selection.size || chosen.some((a) => !allergenEligible(a))) {
        setSelection(new Set()); setMatching(null); setNonce((n) => n + 1);
        setFeedback({ error: 'Some selected entries are no longer available. Nothing was added. Select again.', message: '' });
        return;
      }
      const result = onAddSelected(chosen);
      if (result.error) setFeedback({ error: result.error, message: '' });
      else onClose();
    });
  }

  const names = languages.filter((l) => l?.id);
  const places = Math.max(0, CAPACITY - selectedIds.length);
  const over = selection.size - places;
  // After Select all, the selection bar carries the "across all pages" result.
  const summary = !feedback.message ? `${selection.size} selected`
    : matching?.length === selection.size ? feedback.message : `${selection.size} selected · ${feedback.message}`;
  const spinner = <LoaderCircle className="stg-picker-dialog__spinner" size={14} aria-hidden="true" />;
  return (
    <Dialog className="admin-dialog--wide stg-picker-dialog" title="Add from library" onClose={onClose} footer={<>
      <div className="stg-picker-dialog__capacity" role="status">
        <span><strong>{selection.size} selected</strong> · {places} of {CAPACITY} places available</span>
        {over > 0 && <span className="stg-picker-dialog__warning">Selection will not fit. Deselect {over} to add.</span>}
      </div>
      <button type="button" className="admin-button admin-button--secondary" onClick={onClose}>Cancel</button>
      <button type="button" className="admin-button" disabled={locked || !selection.size} onClick={addSelected} data-testid="button-add-selected-allergens">
        {busy === 'add' ? <>{spinner} Adding…</> : selection.size ? `Add ${selection.size}` : 'Add selected'}
      </button>
    </>}>
      <div className="stg-picker-dialog__body">
        <div className="stg-picker-dialog__filters">
          <div className="stg-picker-dialog__search">
            <Search size={15} aria-hidden="true" />
            <input className="stg-search" type="search" placeholder="Search by name" aria-label="Search allergen library" value={query} maxLength={200}
              disabled={locked} onChange={(e) => changeFilter(() => setQuery(e.target.value))} data-testid="input-search-allergen" />
          </div>
          <ZoneSelect id="picker-zone" label="Zone" placeholder="All zones" loadChoices={listLibraryZones} disabled={locked}
            selected={zone ? [zone] : []} onSelect={([next]) => changeFilter(() => setZone(next || null))} />
        </div>
        {feedback.error && <div className="stg-err" role="alert">{feedback.error}</div>}
        <span className="sr-only" role="status">{feedback.message}</span>
        <div className="stg-picker-dialog__panel">
          <div className="stg-picker-dialog__bar">
            <label className="stg-lib-check">
              <input ref={allRef} type="checkbox" checked={allChecked} disabled={locked || state.loading || !!state.error || !state.total}
                onChange={toggleAll} data-testid="checkbox-all-allergens" />
              <span>{busy === 'select' ? 'Selecting…' : 'Select all'}</span>
              {busy === 'select' && spinner}
            </label>
            <span className="stg-picker-dialog__summary">{summary}</span>
            <button type="button" className="admin-button admin-button--secondary stg-picker-dialog__clear" disabled={locked || !selection.size}
              onClick={() => { setSelection(new Set()); setMatching(null); setFeedback({ error: '', message: '' }); }} data-testid="button-clear-allergen-selection">Clear</button>
          </div>
          {state.error ? (
            <div className="stg-picker-dialog__failure">
              <div className="stg-err" role="alert">{state.error} <button type="button" className="admin-button admin-button--secondary" onClick={() => setNonce((n) => n + 1)} data-testid="button-retry-allergen-search">Retry</button></div>
            </div>
          ) : (
            <div className="stg-picker-dialog__table" ref={tableRef} tabIndex={0} aria-label="Library entries">
              <table className="admin-table" aria-busy={state.loading || undefined} data-empty={!state.items.length || undefined}>
                <thead><tr><th scope="col"><span className="sr-only">Select</span></th><th scope="col">Entry</th><th scope="col">Zones</th></tr></thead>
                <tbody>
                  {state.items.map((a) => {
                    const added = taken.has(a.id);
                    const complete = allergenEligible(a);
                    const missing = names.filter((l) => !a.texts[l.id]?.trim()).map((l) => l.name);
                    const note = added ? 'Already added' : !complete ? `Incomplete: ${allergenGaps(a).join(', ')}` : missing.length ? `Blank: ${missing.join(', ')}` : '';
                    const checked = !added && selection.has(a.id);
                    const unavailable = added || !complete;
                    const inactive = unavailable || locked || state.loading;
                    return (
                      <tr key={a.id} data-testid={`option-allergen-${a.id}`} data-selected={checked || undefined}
                        data-unavailable={unavailable || undefined} data-selectable={!inactive || undefined}
                        onClick={(e) => { if (!inactive && !e.target.closest('input')) toggle(a.id, !checked); }}>
                        <td><input type="checkbox" aria-label={`Select ${a.name}`} checked={checked} disabled={inactive}
                          onChange={(e) => toggle(a.id, e.target.checked)} data-testid={`checkbox-allergen-${a.id}`} /></td>
                        <td>
                          <div className="stg-picker-dialog__entry">
                            <span className="stg-picker-dialog__name">{a.name}</span>
                            {note && <span className="stg-picker-dialog__note" data-tone={added ? 'added' : !complete ? 'incomplete' : 'blank'}>{note}</span>}
                          </div>
                        </td>
                        <td>
                          <div className="stg-picker-dialog__zones">
                            {a.zones.length ? a.zones.map((z) => <span key={z.id} className="stg-picker-dialog__zone">{z.name}</span>)
                              : <span className="stg-picker-dialog__unassigned">Unassigned</span>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {!state.items.length && <tr><td className="stg-picker-dialog__empty" colSpan={3} role="status">{state.loading ? <>{spinner} Loading…</> : 'No matching active entries.'}</td></tr>}
                </tbody>
              </table>
            </div>
          )}
          <div className="stg-pager">
            <span className="stg-meta">{state.total ? `${offset + 1}–${Math.min(offset + LIMIT, state.total)} of ${state.total}` : ''}</span>
            <span className="stg-actions">
              <button type="button" className="admin-button admin-button--secondary" disabled={locked || state.loading || offset === 0} onClick={() => setOffset((o) => Math.max(0, o - LIMIT))} data-testid="button-allergen-prev">Previous</button>
              <button type="button" className="admin-button admin-button--secondary" disabled={locked || state.loading || offset + LIMIT >= state.total} onClick={() => setOffset((o) => o + LIMIT)} data-testid="button-allergen-next">Next</button>
            </span>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
