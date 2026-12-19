import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { listLanguageChoices } from '../../../services/stellergoTemplates.js';

const LIMIT = 25;

// One of three ordered language slots. Searchable, paged, abortable.
export default function LanguageSlotPicker({ index, value, takenIds, onChoose, invalid, disabled, label, chooseLabel, loadChoices = listLanguageChoices, filter = false, dragHandle = null }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [state, setState] = useState({ loading: false, items: [], total: 0, error: '' });
  const [nonce, setNonce] = useState(0);
  const boxRef = useRef(null);
  const triggerRef = useRef(null);
  const closeToTrigger = () => { setOpen(false); triggerRef.current?.focus(); };

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    // Mark loading immediately so the prior page cannot be chosen during the debounce.
    setState((s) => ({ ...s, loading: true, error: '' }));
    const timer = setTimeout(() => {
      loadChoices({ query: query.trim(), offset, limit: LIMIT }, controller.signal)
        .then((data) => { if (!controller.signal.aborted) setState({ loading: false, items: data.items, total: data.total, error: '' }); })
        .catch((e) => { if (!controller.signal.aborted) setState({ loading: false, items: [], total: 0, error: e.message || 'Languages could not be loaded.' }); });
    }, 220);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, query, offset, nonce, loadChoices]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!boxRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const listId = `stg-lang-list-${index}`;
  return (
    <div className={filter ? 'stg-language-filter stg-field' : 'stg-slot'} data-filled={!!value?.id} ref={boxRef} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); closeToTrigger(); } }}
      onBlur={filter ? (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); } : undefined}>
      {filter ? (
        <span id={`stg-lang-label-${index}`}>{label || `Column ${index + 1}`}</span>
      ) : (
        <div className="stg-slot__head">
          <span className="stg-slot__n" id={`stg-lang-label-${index}`}>{label || `Column ${index + 1}`}</span>
          {dragHandle}
        </div>
      )}
      {!filter && <span className="stg-slot__name" data-testid={`text-language-slot-${index}`}>{value?.name || <span className="stg-meta">Not chosen</span>}</span>}
      <button ref={triggerRef} type="button" className={filter ? 'stg-language-filter__trigger' : 'admin-button admin-button--secondary'} disabled={disabled} aria-expanded={open} aria-controls={open ? listId : undefined} aria-invalid={invalid || undefined}
        aria-labelledby={filter ? `stg-lang-label-${index} stg-lang-value-${index}` : undefined}
        onClick={() => setOpen((o) => !o)} data-testid={`button-choose-language-${index}`}>
        {filter ? <><span id={`stg-lang-value-${index}`} data-testid={`text-language-slot-${index}`}>{value?.name || 'All languages'}</span><ChevronDown size={16} aria-hidden="true" /></>
          : chooseLabel || (value?.id ? 'Change language' : 'Choose language')}
      </button>
      {open && (
        <div id={listId} className="stg-picker" role="group" aria-label={label ? `Choose language: ${label}` : `Choose language for column ${index + 1}`}>
          {filter && <button type="button" className="admin-button admin-button--secondary" onClick={() => { onChoose(null); closeToTrigger(); }}>All languages</button>}
          <input className="stg-search" type="search" autoFocus placeholder={filter ? 'Search saved languages' : 'Search active languages'} aria-label="Search languages" value={query} maxLength={200}
            onChange={(e) => { setQuery(e.target.value); setOffset(0); }} data-testid={`input-search-language-${index}`} />
          {state.error ? (
            <div className="stg-err" role="alert">{state.error} <button type="button" className="admin-button admin-button--secondary" onClick={() => setNonce((n) => n + 1)}>Retry</button></div>
          ) : state.loading && !state.items.length ? (
            <div aria-busy="true"><div className="stg-skel" /><div className="stg-skel" style={{ marginTop: 6 }} /></div>
          ) : !state.items.length ? (
            <p className="stg-meta" role="status">{filter ? 'No saved library languages match.' : 'No active languages match. Add or reactivate them in Language Master.'}</p>
          ) : (
            <ul style={state.loading ? { opacity: .55 } : undefined} aria-busy={state.loading || undefined}>
              {state.items.map((l) => {
                const taken = takenIds.includes(l.id) && l.id !== value?.id;
                const blocked = taken || state.loading;
                return <li key={l.id}><button type="button" disabled={blocked} onClick={() => { onChoose({ id: l.id, name: l.name }); closeToTrigger(); }} data-testid={`option-language-${index}-${l.id}`}>
                  {l.name}{taken ? ' (used in another column)' : l.id === value?.id ? ' (current)' : ''}
                </button></li>;
              })}
            </ul>
          )}
          <div className="stg-pager" style={{ padding: '6px 0 0' }}>
            <span className="stg-meta">{state.total ? `${offset + 1}–${Math.min(offset + LIMIT, state.total)} of ${state.total}` : ''}</span>
            <span className="stg-actions">
              <button type="button" className="admin-button admin-button--secondary" disabled={offset === 0 || state.loading} onClick={() => setOffset((o) => Math.max(0, o - LIMIT))}>Previous</button>
              <button type="button" className="admin-button admin-button--secondary" disabled={offset + LIMIT >= state.total || state.loading} onClick={() => setOffset((o) => o + LIMIT)}>Next</button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
