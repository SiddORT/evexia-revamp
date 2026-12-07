import { useEffect, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { listZoneChoices } from '../../../services/stellergoTemplates.js';

const LIMIT = 25;

// Page-scoped Zone Master picker, following LanguageSlotPicker behaviour (searchable,
// paged, abortable). `filter` = single optional choice; otherwise multi-select chips.
// Retired saved references stay visible and removable; only eligible zones can be newly added.
export default function ZonePicker({ index, value, onChange, label = 'Zones', disabled, invalid, max = 100, filter = false, loadChoices = listZoneChoices }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [state, setState] = useState({ loading: false, items: [], total: 0, error: '' });
  const [nonce, setNonce] = useState(0);
  const boxRef = useRef(null);
  const triggerRef = useRef(null);
  const closeToTrigger = () => { setOpen(false); triggerRef.current?.focus(); };
  const selected = filter ? (value ? [value] : []) : (value || []);
  const ids = selected.map((z) => z.id);
  const full = !filter && selected.length >= max;

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: '' }));
    const timer = setTimeout(() => {
      loadChoices({ query: query.trim(), offset, limit: LIMIT }, controller.signal)
        .then((data) => { if (!controller.signal.aborted) setState({ loading: false, items: data.items, total: data.total, error: '' }); })
        .catch((e) => { if (!controller.signal.aborted) setState({ loading: false, items: [], total: 0, error: e.message || 'Zones could not be loaded.' }); });
    }, 220);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, query, offset, nonce, loadChoices]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!boxRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const listId = `stg-zone-list-${index}`;
  return (
    <div className={filter ? 'stg-language-filter stg-field' : 'stg-zone-picker'} ref={boxRef}
      onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); closeToTrigger(); } }}
      onBlur={filter ? (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); } : undefined}>
      <span className={filter ? undefined : 'stg-slot__n'} id={`stg-zone-label-${index}`}>{label}</span>
      {!filter && (selected.length ? (
        <ul className="stg-zone-chips" data-testid={`list-zones-${index}`}>
          {selected.map((z) => (
            <li key={z.id} className={`stg-chip${z.eligible === false ? ' stg-chip--warn' : ''}`} data-testid={`chip-zone-${z.id}`}>
              <span>{z.name || 'Zone label unavailable'}{z.eligible === false ? ' (retired, kept as saved)' : ''}</span>
              <button type="button" className="stg-zone-remove" disabled={disabled} aria-label={`Remove zone ${z.name || z.id}`}
                onClick={() => onChange(selected.filter((x) => x.id !== z.id))} data-testid={`button-remove-zone-${z.id}`}><X size={12} aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      ) : <span className="stg-meta">No zones assigned (optional).</span>)}
      <button ref={triggerRef} type="button" className={filter ? 'stg-language-filter__trigger' : 'admin-button admin-button--secondary'}
        disabled={disabled} aria-expanded={open} aria-controls={open ? listId : undefined} aria-invalid={invalid || undefined}
        aria-labelledby={filter ? `stg-zone-label-${index} stg-zone-value-${index}` : undefined}
        onClick={() => setOpen((o) => !o)} data-testid={`button-choose-zone-${index}`}>
        {filter ? <><span id={`stg-zone-value-${index}`} data-testid={`text-zone-filter-${index}`}>{value?.name || 'All zones'}</span><ChevronDown size={16} aria-hidden="true" /></>
          : full ? `Maximum ${max} zones` : 'Add zone'}
      </button>
      {open && (
        <div id={listId} className="stg-picker" role="group" aria-label={`Choose zone: ${label}`}>
          {filter && <button type="button" className="admin-button admin-button--secondary" onClick={() => { onChange(null); closeToTrigger(); }} data-testid={`button-all-zones-${index}`}>All zones (including unassigned)</button>}
          <input className="stg-search" type="search" autoFocus placeholder={filter ? 'Search assigned zones' : 'Search active zones'} aria-label="Search zones" value={query} maxLength={200}
            onChange={(e) => { setQuery(e.target.value); setOffset(0); }} data-testid={`input-search-zone-${index}`} />
          {state.error ? (
            <div className="stg-err" role="alert">{state.error} <button type="button" className="admin-button admin-button--secondary" onClick={() => setNonce((n) => n + 1)}>Retry</button></div>
          ) : state.loading && !state.items.length ? (
            <div aria-busy="true"><div className="stg-skel" /><div className="stg-skel" style={{ marginTop: 6 }} /></div>
          ) : !state.items.length ? (
            <p className="stg-meta" role="status">{filter ? 'No zones are assigned to library entries.' : 'No active zones match. Add or reactivate them in Zone Master.'}</p>
          ) : (
            <ul style={state.loading ? { opacity: .55 } : undefined} aria-busy={state.loading || undefined}>
              {state.items.map((z) => {
                const taken = !filter && ids.includes(z.id);
                const retired = !filter && z.eligible === false;
                const blocked = disabled || taken || retired || state.loading || full;
                return <li key={z.id}><button type="button" disabled={blocked}
                  onClick={() => { if (filter) { onChange({ id: z.id, name: z.name, eligible: z.eligible }); closeToTrigger(); } else onChange([...selected, { id: z.id, name: z.name, eligible: true }]); }}
                  data-testid={`option-zone-${index}-${z.id}`}>
                  {z.name}{taken ? ' (added)' : retired ? ' (retired, not selectable)' : filter && z.id === value?.id ? ' (current)' : filter && z.eligible === false ? ' (retired)' : ''}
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
