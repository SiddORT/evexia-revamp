import SearchableSelect from './SearchableSelect.jsx';
import useReferences from '../../hooks/useImmunotherapyReferences.js';
import { request } from '../../services/serverKits.js';

export default function KitsReferenceSelect({ kind, value, onChange, label, id, onPerson, disabled, requester = request, fieldClass = 'kits-field', showClearAction = true, historicalPerson, labelActions, placeholder, required = false, invalid = false, describedBy }) {
  const source = useReferences(kind, [], value, requester);
  // A reference fetch must not replace the selected saved person's label or
  // historical address. Only the explicit onChange callback changes identity.
  const selected = historicalPerson?.id === value ? historicalPerson : null;
  const items = selected ? [selected, ...source.items.filter((p) => p.id !== selected.id)] : source.items;
  const caption = <label htmlFor={id}>{label}{required && <> <span aria-hidden="true">*</span></>}</label>;
  return <div className={fieldClass}>{labelActions ? <div className="kits-entry__doctor-label">{caption}{labelActions}</div> : caption}
    <SearchableSelect viewportMenu id={id} label={label} value={value || ''} disabled={disabled}
      invalid={invalid} describedBy={describedBy}
      options={items.map((p) => ({ value: p.id, label: p.name }))}
      searchOptions={() => items.map((p) => ({ value: p.id, label: p.name }))}
      onSearch={source.onSearch} onChange={(next) => {
        const person = items.find((p) => p.id === next) || null;
        onChange(next, person);
        onPerson?.(person);
      }}
      placeholder={placeholder || `Select ${label.toLowerCase()}`} />
    {source.state === 'loading' && <span className="kits-hint" role="status">Loading choices…</span>}
    {source.error && <span role="alert">{source.error} <button type="button" className="kits-link" onClick={source.retry}>Retry</button></span>}
    {source.nextCursor && <button type="button" className="kits-link" disabled={source.state === 'loading'} onClick={source.more}>Load next section</button>}
    {showClearAction && value && !disabled && <button type="button" className="kits-link" onClick={() => { onChange(''); onPerson?.(null); }}>Clear selection</button>}
  </div>;
}
