import { useEffect, useMemo, useRef, useState } from 'react';
import SearchableSelect from './SearchableSelect.jsx';
import { X } from 'lucide-react';
import '../../inventoryServer.css';

const PAGE = 50;

/** Server-searched, server-paged choices. "Load more" keeps later choices reachable. */
export default function ReferenceSelect({ id, label, kind, extra, value, selected, onChange, exclude, pinned = [], placeholder, invalid, describedBy, fetchPage, disabled = false, showResultHint = true, showSelectionSummary = true, multiple = false, selections = [], maxSelections = 100, refreshKey = 0, conciseItemLabels = false, explicitLoadState = false }) {
  const [query, setQuery] = useState('');
  const [state, setState] = useState({ items: [], filtered: 0, loading: true, error: '' });
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  const extraKey = JSON.stringify(extra || {});

  function run(offset, replace) {
    const mine = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: '', items: replace ? [] : s.items }));
    fetchPage(kind, { ...(extra || {}), query, offset, limit: PAGE }).then((d) => {
      if (mine !== seq.current) return;
      setState((s) => ({ items: replace ? d.items : [...s.items, ...d.items], filtered: d.filtered, loading: false, error: '' }));
    }).catch((e) => { if (mine === seq.current) setState((s) => ({ ...s, loading: false, error: e.message || 'Choices could not be loaded.' })); });
  }
  useEffect(() => { const t = setTimeout(() => run(0, true), query ? 250 : 0); return () => { clearTimeout(t); seq.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, extraKey, tick, kind, refreshKey]);

  const options = useMemo(() => {
    const map = new Map();
    pinned.forEach((o) => map.set(o.value, o));
    if (selected) map.set(selected.value, { ...selected });
    if (multiple) selections.forEach((o) => map.set(o.value, o));
    state.items.forEach((i) => { const typedItem = kind === 'items' && i.itemKind; const k = typedItem ? `${i.itemKind}:${i.id}` : i.id; if (!map.has(k)) map.set(k, typedItem ? { value: k, itemId: i.id, label: conciseItemLabels ? i.name : `${i.name} (${i.itemKind === 'combo' ? 'Product' : 'Allergen'}, ${i.unit}; ${i.id})`, itemKind: i.itemKind, unit: i.unit, concentration: i.concentration ?? null } : { value: i.id, label: i.name }); });
    if (exclude) map.delete(exclude);
    return [...map.values()];
  }, [state.items, selected, exclude, pinned, kind, multiple, selections, conciseItemLabels]);
  const searchResults = useMemo(() => {
    if (!explicitLoadState || !query.trim()) return options;
    // Keep the saved selection for the closed control, not as a false search hit.
    const returned = new Set(state.items.map((item) => kind === 'items' && item.itemKind ? `${item.itemKind}:${item.id}` : item.id));
    const term = query.trim().toLocaleLowerCase();
    return options.filter((option) => returned.has(option.value)
      || pinned.some((item) => item.value === option.value && item.label.toLocaleLowerCase().includes(term)));
  }, [explicitLoadState, query, options, state.items, kind, pinned]);
  const hasMore = state.items.length < state.filtered;
  const statusId = `${id}-reference-status`;
  const search = (nextQuery) => {
    if (explicitLoadState && nextQuery !== query) {
      // Invalidate the old request before the debounce, without touching selections.
      seq.current++;
      setState({ items: [], filtered: 0, loading: true, error: '' });
    }
    setQuery(nextQuery);
  };
  return <div>
    <SearchableSelect id={id} label={label} value={value} options={options} searchOptions={() => searchResults} onSearch={explicitLoadState ? search : setQuery}
      loading={explicitLoadState && state.loading}
      emptyMessage={explicitLoadState && state.loading ? 'Loading choices…' : explicitLoadState && state.error ? 'Choices could not be loaded. Use Retry below.' : 'No matches found'}
      multiple={multiple} values={selections.map((o) => o.value)} onChange={(v) => {
      if (disabled) return;
      const option = options.find((o) => o.value === v);
      if (!multiple) onChange(v, option);
      else if (selections.some((o) => o.value === v)) onChange(selections.filter((o) => o.value !== v));
      else if (selections.length < maxSelections && option) onChange([...selections, option]);
    }} placeholder={placeholder} invalid={invalid} describedBy={explicitLoadState ? [describedBy, statusId].filter(Boolean).join(' ') : describedBy} disabled={disabled} />
    {multiple && (showSelectionSummary || selections.length > 0) && <div className="product-filter-selections">
      {showSelectionSummary && <span className="searchable-select__selection" aria-live="polite">{selections.length ? `${selections.length} selected (maximum ${maxSelections}). Match any selected allergen.` : 'All allergens'}</span>}
      {selections.map((o) => <button type="button" disabled={disabled} className="admin-button admin-button--secondary" key={o.value} aria-label={`Remove ${o.label} from allergen filters`} onClick={() => onChange(selections.filter((s) => s.value !== o.value))}><span>{o.label}</span><X size={14} aria-hidden="true" /></button>)}
      {selections.length > 0 && <button type="button" disabled={disabled} className="admin-button admin-button--secondary" onClick={() => onChange([])}>Clear all allergens</button>}
    </div>}
    {(explicitLoadState || state.loading || state.error || (showResultHint && state.filtered > 0) || hasMore) && <div id={explicitLoadState ? statusId : undefined} className="inv-more" aria-live="polite">
      {state.loading && <span>Loading choices…</span>}
      {state.error && <><span role="alert">{explicitLoadState ? `Choices could not be loaded. ${state.error}` : state.error}</span><button type="button" className="admin-button admin-button--secondary" onClick={() => (state.items.length ? run(state.items.length, false) : setTick((t) => t + 1))}>Retry</button></>}
      {showResultHint && !state.loading && !state.error && state.filtered > 0 && <span>Showing {state.items.length} of {state.filtered}. Search to narrow.</span>}
      {hasMore && !state.loading && !(explicitLoadState && state.error) && <button type="button" className="admin-button admin-button--secondary" onClick={() => run(state.items.length, false)}>Load more</button>}
    </div>}
  </div>;
}
