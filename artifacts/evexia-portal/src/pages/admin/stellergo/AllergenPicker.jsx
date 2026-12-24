import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import Dialog from '../../../components/admin/Dialog.jsx';
import { allergenEligible, allergenGaps, collectAllergens, listAllergens, listLibraryZones } from '../../../services/stellergoTemplates.js';
import ZoneSelect from './ZoneSelect.jsx';

const LIMIT = 10;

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
  const taken = new Set(selectedIds);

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
  return (
    <Dialog className="admin-dialog--wide stg-picker-dialog" title="Add from library" onClose={onClose} footer={<>
      <span className="stg-meta stg-picker-dialog__count" role="status">{selection.size} selected · {Math.max(0, 200 - selectedIds.length)} spaces left</span>
      <button type="button" className="admin-button admin-button--secondary" onClick={onClose}>Cancel</button>
      <button type="button" className="admin-button" disabled={locked || !selection.size} onClick={addSelected} data-testid="button-add-selected-allergens">{busy === 'add' ? 'Adding…' : 'Add selected'}</button>
    </>}>
      <div className="stg-picker-dialog__filters">
        <input className="stg-search" type="search" placeholder="Search by name" aria-label="Search allergen library" value={query} maxLength={200}
          disabled={locked} onChange={(e) => changeFilter(() => setQuery(e.target.value))} data-testid="input-search-allergen" />
        <ZoneSelect id="picker-zone" label="Zone" placeholder="All zones" loadChoices={listLibraryZones} disabled={locked}
          selected={zone ? [zone] : []} onSelect={([next]) => changeFilter(() => setZone(next || null))} />
      </div>
      <div className="stg-picker-dialog__bar">
        <label className="stg-lib-check">
          <input ref={allRef} type="checkbox" checked={allChecked} disabled={locked || state.loading || !!state.error || !state.total}
            onChange={toggleAll} data-testid="checkbox-all-allergens" />
          <span>{busy === 'select' ? 'Selecting…' : 'Select all'}</span>
        </label>
        <button type="button" className="admin-button admin-button--secondary" disabled={locked || !selection.size}
          onClick={() => { setSelection(new Set()); setMatching(null); setFeedback({ error: '', message: '' }); }} data-testid="button-clear-allergen-selection">Clear</button>
      </div>
      {feedback.message && <span className="stg-meta" role="status">{feedback.message}</span>}
      {feedback.error && <div className="stg-err" role="alert">{feedback.error}</div>}
      {state.error ? (
        <div className="stg-err" role="alert">{state.error} <button type="button" className="admin-button admin-button--secondary" onClick={() => setNonce((n) => n + 1)} data-testid="button-retry-allergen-search">Retry</button></div>
      ) : (
        <div className="stg-picker-dialog__table" tabIndex={0} aria-label="Library entries">
          <table className="admin-table" aria-busy={state.loading || undefined}>
            <thead><tr><th scope="col"><span className="sr-only">Select</span></th><th scope="col">Entry</th><th scope="col">Zones</th><th scope="col">Notes</th></tr></thead>
            <tbody>
              {state.items.map((a) => {
                const added = taken.has(a.id);
                const complete = allergenEligible(a);
                const missing = names.filter((l) => !a.texts[l.id]?.trim()).map((l) => l.name);
                const note = added ? 'Already added' : !complete ? `Incomplete: ${allergenGaps(a).join(', ')}` : missing.length ? `Blank: ${missing.join(', ')}` : '';
                return (
                  <tr key={a.id} data-testid={`option-allergen-${a.id}`}>
                    <td><input type="checkbox" aria-label={`Select ${a.name}`} checked={!added && selection.has(a.id)} disabled={added || !complete || locked || state.loading}
                      onChange={(e) => toggle(a.id, e.target.checked)} data-testid={`checkbox-allergen-${a.id}`} /></td>
                    <td>{a.name}</td>
                    <td>{a.zones.length ? a.zones.map((z) => z.name).join(', ') : 'Unassigned'}</td>
                    <td className="stg-meta">{note}</td>
                  </tr>
                );
              })}
              {!state.items.length && <tr><td colSpan={4} role="status">{state.loading ? 'Loading…' : 'No matching active entries.'}</td></tr>}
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
    </Dialog>
  );
}
