import { useEffect, useState } from 'react';
import SearchableSelect from '../../../components/admin/SearchableSelect.jsx';

// Zone choices searched on the server; SearchableSelect keeps Escape inside an open modal.
export default function ZoneSelect({ id, label, loadChoices, selected, onSelect, multiple = false, placeholder, disabled, invalid }) {
  const [query, setQuery] = useState('');
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState({ loading: true, error: '', items: [] });
  useEffect(() => {
    const c = new AbortController();
    setState((s) => ({ ...s, loading: true, error: '' }));
    const timer = setTimeout(() => {
      loadChoices({ query: query.trim(), limit: 100, offset: 0 }, c.signal)
        .then((d) => { if (!c.signal.aborted) setState({ loading: false, error: '', items: d.items }); })
        .catch((e) => { if (!c.signal.aborted) setState({ loading: false, error: e.message || 'Zones could not be loaded.', items: [] }); });
    }, 220);
    return () => { clearTimeout(timer); c.abort(); };
  }, [query, nonce, loadChoices]);
  const known = [...state.items, ...selected.filter((z) => !state.items.some((i) => i.id === z.id))];
  const shown = query.trim() ? state.items : known;
  const options = shown.map((z) => ({ value: z.id, label: z.eligible === false ? `${z.name} (retired)` : z.name }));
  return (
    <div className="stg-zone-select">
      <SearchableSelect id={id} label={label} multiple={multiple} viewportMenu placeholder={placeholder} disabled={disabled} invalid={invalid}
        value={multiple ? '' : selected[0]?.id || ''} values={selected.map((z) => z.id)} options={options}
        searchOptions={() => options} onSearch={setQuery} loading={state.loading}
        emptyMessage={state.loading ? 'Loading zones…' : 'No zones found'} testId={`select-${id}`}
        onChange={(value) => {
          if (!value) { onSelect([]); return; }
          const zone = known.find((z) => z.id === value);
          if (!zone) return;
          if (!multiple) onSelect([zone]);
          else if (selected.some((z) => z.id === value)) onSelect(selected.filter((z) => z.id !== value));
          else if (zone.eligible !== false) onSelect([...selected, zone]);
        }} />
      {state.error && <span className="stg-err" role="alert">{state.error} <button type="button" className="admin-button admin-button--secondary" onClick={() => setNonce((n) => n + 1)}>Retry</button></span>}
    </div>
  );
}
