import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { allergenComplete, allergenGaps, listAllergens } from '../../../services/stellergoTemplates.js';

const LIMIT = 25;

// Searchable, paged, abortable library picker. Adds the current revision of an entry.
export default function AllergenPicker({ selectedIds, languages, onAdd, disabled, full }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [state, setState] = useState({ loading: false, items: [], total: 0, error: '' });
  const [nonce, setNonce] = useState(0);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: '' }));
    const timer = setTimeout(() => {
      listAllergens({ query: query.trim(), offset, limit: LIMIT }, controller.signal)
        .then((d) => { if (!controller.signal.aborted) setState({ loading: false, items: d.items, total: d.total, error: '' }); })
        .catch((e) => { if (!controller.signal.aborted) setState({ loading: false, items: [], total: 0, error: e.message || 'Library could not be loaded.' }); });
    }, 220);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, query, offset, nonce]);

  const chosen = languages.filter((l) => l?.id);
  return (
    <div onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); triggerRef.current?.focus(); } }}>
      <button ref={triggerRef} type="button" className="admin-button admin-button--secondary" disabled={disabled || full} aria-expanded={open} aria-controls="stg-allergen-picker"
        onClick={() => setOpen((o) => !o)} data-testid="button-open-allergen-picker">
        <Plus size={15} aria-hidden="true" /> {open ? 'Close library' : 'Add from library'}
      </button>
      {open && (
        <div id="stg-allergen-picker" className="stg-section" role="group" aria-label="Choose allergens from the library" style={{ marginTop: 8 }}>
          <div className="stg-section__body">
            <input className="stg-search" type="search" autoFocus placeholder="Search library entries" aria-label="Search allergen library" value={query} maxLength={200}
              onChange={(e) => { setQuery(e.target.value); setOffset(0); }} data-testid="input-search-allergen" />
            {state.error ? (
              <div className="stg-err" role="alert">{state.error} <button type="button" className="admin-button admin-button--secondary" onClick={() => setNonce((n) => n + 1)} data-testid="button-retry-allergen-search">Retry</button></div>
            ) : state.loading && !state.items.length ? (
              <div aria-busy="true"><div className="stg-skel" /><div className="stg-skel" style={{ marginTop: 6 }} /></div>
            ) : !state.items.length ? (
              <p className="stg-meta" role="status">No library entries match. Create entries in the allergen library first.</p>
            ) : (
              <ul className="stg-lib-list" aria-busy={state.loading || undefined} style={state.loading ? { opacity: .55 } : undefined}>
                {state.items.map((a) => {
                  const taken = selectedIds.includes(a.id);
                  const complete = allergenComplete(a);
                  const missing = chosen.filter((l) => !a.texts[l.id]?.trim()).map((l) => l.name);
                  return (
                    <li key={a.id} data-testid={`option-allergen-${a.id}`}>
                      <div>
                        <strong>{a.name}</strong> <span className="stg-chip stg-chip--ver">r{a.revision}</span>
                        <div className="stg-meta">
                          {!complete ? `Incomplete: ${allergenGaps(a).join(', ')}` : missing.length ? `No name yet for ${missing.join(', ')}` : 'Ready for the chosen languages'}
                        </div>
                      </div>
                      <button type="button" className="admin-button admin-button--secondary" disabled={taken || !complete || state.loading || disabled}
                        onClick={() => onAdd(a)} data-testid={`button-add-allergen-${a.id}`}>{taken ? 'Already added' : 'Add'}</button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="stg-pager" style={{ padding: '6px 0 0' }}>
              <span className="stg-meta">{state.total ? `${offset + 1}–${Math.min(offset + LIMIT, state.total)} of ${state.total}` : ''}</span>
              <span className="stg-actions">
                <button type="button" className="admin-button admin-button--secondary" disabled={offset === 0 || state.loading} onClick={() => setOffset((o) => Math.max(0, o - LIMIT))} data-testid="button-allergen-prev">Previous</button>
                <button type="button" className="admin-button admin-button--secondary" disabled={offset + LIMIT >= state.total || state.loading} onClick={() => setOffset((o) => o + LIMIT)} data-testid="button-allergen-next">Next</button>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
