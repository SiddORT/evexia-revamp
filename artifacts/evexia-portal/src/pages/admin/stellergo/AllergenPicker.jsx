import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { allergenEligible, allergenGaps, collectAllergens, listAllergens } from '../../../services/stellergoTemplates.js';

const LIMIT = 25;

// Searchable, paged, abortable library picker. Adds the current revision of an entry.
export default function AllergenPicker({ selectedIds, languages, onAdd, onAddSelected, disabled, full }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [state, setState] = useState({ loading: false, items: [], total: 0, error: '' });
  const [nonce, setNonce] = useState(0);
  const triggerRef = useRef(null);
  const allRef = useRef(null);
  const pageRequest = useRef(null);
  const collection = useRef(null);
  const latest = useRef({});
  latest.current = { disabled, selectedIds };
  const [selection, setSelection] = useState(() => new Set());
  const [known, setKnown] = useState(() => new Map());
  const [collecting, setCollecting] = useState('');
  const [feedback, setFeedback] = useState({ error: '', message: '' });

  function cancelCollection() {
    collection.current?.abort();
    collection.current = null;
    setCollecting('');
  }
  function resetPicker() {
    cancelCollection();
    pageRequest.current?.abort();
    setSelection(new Set());
    setKnown(new Map());
    setFeedback({ error: '', message: '' });
  }
  function closePicker() {
    resetPicker();
    setOpen(false);
  }
  useEffect(() => () => {
    collection.current?.abort();
    pageRequest.current?.abort();
  }, []);
  useEffect(() => {
    if (disabled) {
      const wasCollecting = !!collection.current;
      cancelCollection();
      setKnown(new Map());
      if (wasCollecting) setFeedback({ error: '', message: 'Collection cancelled because the editor is locked. Nothing was added.' });
    }
  }, [disabled]);
  useEffect(() => {
    // A single-entry Add also consumes its pending checkbox selection permanently.
    setSelection((previous) => {
      if (![...previous].some((id) => selectedIds.includes(id))) return previous;
      return new Set([...previous].filter((id) => !selectedIds.includes(id)));
    });
  }, [selectedIds]);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    pageRequest.current = controller;
    setState((s) => ({ ...s, loading: true, error: '' }));
    const timer = setTimeout(() => {
      listAllergens({ query: query.trim(), offset, limit: LIMIT, status: 'active' }, controller.signal)
        .then((d) => {
          if (controller.signal.aborted) return;
          setState({ loading: false, items: d.items, total: d.total, error: '' });
          setKnown((previous) => {
            const next = new Map(previous);
            d.items.forEach((a) => next.set(a.id, a));
            return next;
          });
        })
        .catch((e) => { if (!controller.signal.aborted) setState({ loading: false, items: [], total: 0, error: e.message || 'Library could not be loaded.' }); });
    }, 220);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, query, offset, nonce]);

  const taken = new Set(selectedIds);
  const eligible = [...known.values()].filter((a) => !taken.has(a.id) && allergenEligible(a));
  const selected = new Set([...selection].filter((id) => !taken.has(id) && (!known.has(id) || allergenEligible(known.get(id)))));
  const allChecked = !collecting && !state.loading && !state.error && known.size === state.total && eligible.length > 0 && eligible.every((a) => selected.has(a.id));
  const mixed = !allChecked && selected.size > 0;
  useEffect(() => { if (allRef.current) allRef.current.indeterminate = mixed; }, [mixed, open]);
  const locked = disabled || !!collecting;

  async function collect(mode) {
    if (latest.current.disabled || collection.current || state.loading || state.error) return;
    const controller = new AbortController();
    collection.current = controller;
    setCollecting(mode);
    setFeedback({ error: '', message: 'Collecting matching results across all pages…' });
    // Capture the explicit selection; no checkbox or paging changes while collecting.
    const requested = new Set(selected);
    const valid = () => collection.current === controller && !controller.signal.aborted && !latest.current.disabled;
    try {
      const entries = await collectAllergens(query, controller.signal, (count, total) => {
        if (valid()) setFeedback({ error: '', message: `Collected ${count} of ${total} matching results across all pages…` });
      });
      if (!valid()) return;
      // Keep the visible page and its eligibility notices consistent with this completed read.
      const pageOffset = offset < entries.length ? offset : 0;
      setState({ loading: false, items: entries.slice(pageOffset, pageOffset + LIMIT), total: entries.length, error: '' });
      if (pageOffset !== offset) setOffset(pageOffset);
      const available = entries.filter((a) => !latest.current.selectedIds.includes(a.id) && allergenEligible(a));
      if (mode === 'select') {
        setKnown(new Map(entries.map((a) => [a.id, a])));
        setSelection(new Set(available.map((a) => a.id)));
        setFeedback({ error: '', message: `${available.length} eligible results selected across all pages.` });
      } else {
        const matching = entries.filter((a) => requested.has(a.id));
        if (matching.length !== requested.size || matching.some((a) => !allergenEligible(a))) {
          throw new Error('Some selected entries changed or are no longer available. Nothing was added. Review the results and select again.');
        }
        const result = onAddSelected(matching);
        if (result.error) throw new Error(result.error);
        setKnown(new Map(entries.map((a) => [a.id, a])));
        setSelection(new Set());
        setFeedback({ error: '', message: `${result.added} entries added to the unsaved draft.` });
      }
    } catch (e) {
      if (valid()) {
        setKnown(new Map());
        setFeedback({ error: e.message || 'Matching results could not be collected. Nothing was added. Retry.', message: '' });
      }
    } finally {
      if (collection.current === controller) {
        collection.current = null;
        setCollecting('');
      }
    }
  }

  const chosen = languages.filter((l) => l?.id);
  return (
    <div onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); closePicker(); triggerRef.current?.focus(); } }}>
      <button ref={triggerRef} type="button" className="admin-button admin-button--secondary" disabled={!open && (disabled || full)} aria-expanded={open} aria-controls="stg-allergen-picker"
        onClick={() => { if (open) closePicker(); else { setState({ loading: true, items: [], total: 0, error: '' }); setOpen(true); } }} data-testid="button-open-allergen-picker">
        <Plus size={15} aria-hidden="true" /> {open ? 'Close library' : 'Add from library'}
      </button>
      {open && (
        <div id="stg-allergen-picker" className="stg-section" role="group" aria-label="Choose allergens from the library" style={{ marginTop: 8 }}>
          <div className="stg-section__body">
            <input className="stg-search" type="search" autoFocus placeholder="Search library entries" aria-label="Search allergen library" value={query} maxLength={200}
              disabled={disabled}
              onChange={(e) => { resetPicker(); setState({ loading: true, items: [], total: 0, error: '' }); setQuery(e.target.value); setOffset(0); }} data-testid="input-search-allergen" />
            <div className="stg-lib-selection" aria-busy={!!collecting}>
              <label className="stg-lib-check">
                <input ref={allRef} type="checkbox" checked={allChecked} aria-checked={mixed ? 'mixed' : allChecked}
                  disabled={locked || state.loading || !!state.error || !state.total}
                  onChange={() => { if (allChecked) { setSelection(new Set()); setFeedback({ error: '', message: '' }); } else collect('select'); }}
                  data-testid="checkbox-all-allergens" />
                <span>Select all eligible matching results across all pages</span>
              </label>
               <span className="stg-meta">An empty search includes the active library across all pages. Already-added, inactive and incomplete entries are excluded.</span>
              <div className="stg-actions">
                <span role="status">{selected.size} selected across all pages</span>
                <button type="button" className="admin-button admin-button--secondary" disabled={disabled || (!selection.size && !collecting)}
                  onClick={() => { cancelCollection(); setSelection(new Set()); setFeedback({ error: '', message: 'Selection cleared. Nothing was added.' }); }}
                  data-testid="button-clear-allergen-selection">Clear selection</button>
                <button type="button" className="admin-button" disabled={locked || state.loading || !!state.error || !selected.size}
                  onClick={() => collect('add')} data-testid="button-add-selected-allergens">Add selected</button>
                {collecting && <button type="button" className="admin-button admin-button--secondary"
                  onClick={() => { cancelCollection(); setKnown(new Map()); setFeedback({ error: '', message: 'Collection cancelled. Previous individual selections are kept; nothing was added.' }); }}>Cancel collection</button>}
              </div>
              {collecting && <span role="status">Loading all matching results…</span>}
              {feedback.message && <span className="stg-meta" role="status">{feedback.message}</span>}
              {feedback.error && <span className="stg-err" role="alert">{feedback.error}</span>}
            </div>
            {state.error ? (
              <div className="stg-err" role="alert">{state.error} <button type="button" className="admin-button admin-button--secondary" disabled={locked} onClick={() => setNonce((n) => n + 1)} data-testid="button-retry-allergen-search">Retry</button></div>
            ) : state.loading && !state.items.length ? (
              <div aria-busy="true"><div className="stg-skel" /><div className="stg-skel" style={{ marginTop: 6 }} /></div>
            ) : !state.items.length ? (
               <p className="stg-meta" role="status">No active library entries match. Try another name, or review entries in the allergen library.</p>
            ) : (
              <ul className="stg-lib-list" aria-busy={state.loading || undefined} style={state.loading ? { opacity: .55 } : undefined}>
                {state.items.map((a) => {
                  const taken = selectedIds.includes(a.id);
                   const complete = allergenEligible(a);
                  const missing = chosen.filter((l) => !a.texts[l.id]?.trim()).map((l) => l.name);
                  return (
                    <li key={a.id} data-testid={`option-allergen-${a.id}`}>
                      <label className="stg-lib-check">
                        <input type="checkbox" aria-label={`Select ${a.name}`} aria-describedby={`allergen-eligibility-${a.id}`}
                          checked={!taken && complete && selected.has(a.id)} disabled={taken || !complete || state.loading || locked}
                          onChange={(e) => { const checked = e.target.checked; setSelection((previous) => { const next = new Set(previous); if (checked) next.add(a.id); else next.delete(a.id); return next; }); setFeedback({ error: '', message: '' }); }}
                          data-testid={`checkbox-allergen-${a.id}`} />
                        <span>
                        <strong>{a.name}</strong> <span className="stg-chip stg-chip--ver">r{a.revision}</span>
                        <span className="stg-meta stg-lib-explanation" id={`allergen-eligibility-${a.id}`}>
                          {taken ? 'Already added. ' : ''}
                          {a.status !== 'active' ? 'Inactive — unavailable for new selection' : !complete ? `Incomplete: ${allergenGaps(a).join(', ')}` : missing.length ? `Missing ${missing.join(', ')} names will save and print as blank cells.` : 'Ready for the chosen languages'}
                        </span>
                        </span>
                      </label>
                      <button type="button" className="admin-button admin-button--secondary" disabled={taken || !complete || state.loading || locked || full}
                        onClick={() => onAdd(a)} data-testid={`button-add-allergen-${a.id}`}>{taken ? 'Already added' : 'Add'}</button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="stg-pager" style={{ padding: '6px 0 0' }}>
              <span className="stg-meta">{state.total ? `${offset + 1}–${Math.min(offset + LIMIT, state.total)} of ${state.total}` : ''}</span>
              <span className="stg-actions">
                <button type="button" className="admin-button admin-button--secondary" disabled={locked || offset === 0 || state.loading} onClick={() => { pageRequest.current?.abort(); setState((s) => ({ ...s, loading: true })); setOffset((o) => Math.max(0, o - LIMIT)); }} data-testid="button-allergen-prev">Previous</button>
                <button type="button" className="admin-button admin-button--secondary" disabled={locked || offset + LIMIT >= state.total || state.loading} onClick={() => { pageRequest.current?.abort(); setState((s) => ({ ...s, loading: true })); setOffset((o) => o + LIMIT); }} data-testid="button-allergen-next">Next</button>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
