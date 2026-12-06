import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import InfoDisclosure from './InfoDisclosure.jsx';
import { patientDoctorChoices } from '../../services/serverPatients.js';
import './searchableSelect.css';
import useDirectoryContinuation from '../../hooks/useDirectoryContinuation.js';

const PAGE_SIZE = 50;

export default function PatientDoctorSelect({ value, original, savedName, blocked, error, onChange, id = 'patient-doctorId', label: fieldLabel = 'Assigned doctor', required = true, filter = false, placeholder, help, compactHelp = false, testId = 'select-patient-doctorId', onSelectItem, onResolve, refreshKey = 0 }) {
  // Reports fresh selected metadata; pending/failed resolution invalidates it.
  const onResolveRef = useRef(onResolve);
  onResolveRef.current = onResolve;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const continuation = useDirectoryContinuation({ query, offset, value });
  const cursor = continuation.params.cursor;
  const [state, setState] = useState({ items: [], total: 0, loading: true, error: '' });
  const [revision, setRevision] = useState(0);
  const [selection, setSelection] = useState(null);
  const [active, setActive] = useState(-1);
  const root = useRef(null);
  const input = useRef(null);
  const request = useRef(0);
  const controllerRef = useRef(null);

  function invalidate() {
    request.current++;
    controllerRef.current?.abort();
    setSelection(null);
    onResolveRef.current?.(null);
    setActive(-1);
    setState((old) => ({ ...old, items: [], loading: true, error: '' }));
  }

  useEffect(() => {
    const current = ++request.current;
    const controller = new AbortController();
    controllerRef.current = controller;
    setSelection(null);
    onResolveRef.current?.(null);
    setState((old) => ({ ...old, items: [], loading: true, error: '' }));
    const timer = setTimeout(async () => {
      try {
        const data = await patientDoctorChoices({ query, offset, cursor, limit: PAGE_SIZE, include_saved: value || undefined }, controller.signal);
        if (controller.signal.aborted || current !== request.current) return;
        const saved = data.savedChoice?.id === value ? data.savedChoice : data.items.find((item) => item.id === value);
        setSelection(saved || null);
        if (value) onResolveRef.current?.(saved || null);
        setState({ ...data, loading: false, error: '' });
      } catch (cause) {
        if (!controller.signal.aborted && current === request.current) {
          setState({ items: [], total: 0, loading: false, error: cause.message || 'Doctors could not be loaded.' });
        }
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, offset, value, revision, cursor, refreshKey]);

  function close() { setOpen(false); setActive(-1); }
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => { if (!root.current?.contains(event.target)) close(); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  useEffect(() => { if (blocked) close(); }, [blocked]);

  const selected = selection?.id === value ? selection : null;
  const retained = value && value === original;
  const label = !value ? '' : selected
    ? `${selected.name} · Doctor number: ${selected.doctorNumber}${!selected.usable ? (retained ? ' (unavailable; unchanged reference retained)' : ' (unavailable; choose another)') : ''}`
    : state.loading ? `${retained ? savedName || 'Saved Doctor' : 'Selected Doctor'} — checking current eligibility`
      : retained ? `${savedName || 'Saved Doctor'} — unavailable; unchanged reference retained`
        : 'Doctor unavailable — choose another';
  const guidance = help || (selected
    ? `MR: ${selected.mrName || 'Missing'} · Zone: ${selected.zoneName || 'Missing'}`
    : retained ? 'The saved assignment is retained unchanged. Search to choose an eligible replacement.'
      : 'Search server Doctors and select an active Doctor, MR and Zone relationship.');
  const unavailableReason = !help && selected?.unavailableReason;
  const selectionNeedsAttention = state.loading || state.error || !selected?.usable;
  const disclosureText = [value && `Doctor: ${label}`, guidance].filter(Boolean).join(' ');
  const fieldHeading = <label className="mr-form__label" htmlFor={id}>{fieldLabel} {required && <span className="mr-form__required" aria-hidden="true">*</span>}</label>;
  // Saved references are readable metadata, never eligible destinations.
  const choices = state.items.filter((item) => item.usable);
  const pickable = (item) => Boolean(item?.usable);
  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${id}-option-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  function choose(item) {
    if (blocked || state.loading || !pickable(item)) return;
    setSelection(item);
    onChange(item.id);
    onSelectItem?.(item);
    close();
    input.current?.focus();
  }
  function pageTo(next) {
    if (state.loading) return;
    invalidate();
    setOffset(next);
    input.current?.focus();
  }
  function openChoices() {
    if (blocked) return;
    invalidate(); setQuery(''); setOffset(0); continuation.restart();
    setRevision((n) => n + 1); setOpen(true);
  }
  function keyDown(event) {
    if (event.key === 'Escape' && open) {
      event.preventDefault(); event.stopPropagation(); close(); input.current?.focus();
    } else if (event.target === input.current) {
      const eligible = choices.map((item, index) => pickable(item) ? index : -1).filter((index) => index >= 0);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!open) { openChoices(); return; }
        const position = eligible.indexOf(active);
        setActive(eligible[event.key === 'ArrowDown' ? Math.min(position + 1, eligible.length - 1) : Math.max(position - 1, 0)] ?? -1);
      } else if (open && (event.key === 'Home' || event.key === 'End')) {
        event.preventDefault(); setActive(eligible[event.key === 'Home' ? 0 : eligible.length - 1] ?? -1);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (!open) openChoices();
        else if (active >= 0) choose(choices[active]);
      }
    }
  }

  return <div className="mr-form__field patient-doctor" ref={root} onKeyDown={keyDown}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}>
    {compactHelp ? <InfoDisclosure id={`${id}-tooltip`} title={fieldLabel} text={disclosureText}>{fieldHeading}</InfoDisclosure> : fieldHeading}
    <div className={`searchable-select${open ? ' searchable-select--open' : ''}`}>
      <div className="searchable-select__control">
        <input ref={input} id={id} name="doctorId" type="text" role="combobox"
          required={required} aria-required={required} aria-invalid={Boolean(error)} disabled={blocked}
          aria-describedby={`${id}-help${value ? ` ${id}-selection` : ''}${compactHelp && unavailableReason ? ` ${id}-unavailable` : ''}${error ? ` ${id}-error` : ''}`}
          aria-autocomplete="list" aria-haspopup="listbox" aria-expanded={open}
          aria-controls={open ? `${id}-options` : undefined}
          aria-activedescendant={open && choices[active] ? `${id}-option-${active}` : undefined}
          autoComplete="off" value={open ? query : label} title={label}
          placeholder={open ? 'Search Doctors…' : placeholder || 'Select a Doctor'}
          onClick={() => { if (!open) openChoices(); }}
          onChange={(event) => { invalidate(); setQuery(event.target.value); setOffset(0); setOpen(true); }}
          data-testid={testId} />
        <ChevronDown size={16} className="searchable-select__chevron" aria-hidden="true"
          onClick={() => { if (!blocked) { input.current?.focus(); if (open) close(); else openChoices(); } }} />
      </div>
      {open && <div className="searchable-select__menu patient-doctor__menu">
        <div id={`${id}-options`} role="listbox" aria-label={fieldLabel} aria-busy={state.loading}>
          {!state.loading && !state.error && choices.map((item, index) => <div key={item.id} id={`${id}-option-${index}`}
            role="option" aria-selected={item.id === value} aria-disabled={!pickable(item)}
            className={`searchable-select__option${active === index ? ' searchable-select__option--active' : ''}`}
            onMouseDown={(event) => event.preventDefault()} onClick={() => choose(item)}>
            <span>{item.name} · Doctor number: {item.doctorNumber}
              <small>MR: {item.mrName || 'Missing'} · Zone: {item.zoneName || 'Missing'}</small></span>
          </div>)}
        </div>
        <p className="searchable-select__empty" role="status">
          {state.loading ? 'Loading Doctors…' : state.error || (state.partial
            ? `${choices.length} choices in this section; totals are unavailable. ${state.nextCursor ? 'More records remain to be checked.' : 'No further records remain.'}`
            : !choices.length
            ? 'No matching eligible Doctors. Clear the search, or check active Doctor, MR and Zone records.'
            : `${state.total} matching Doctors`)}
        </p>
        {state.error && <button type="button" className="admin-button admin-button--secondary"
          onClick={() => { invalidate(); setRevision((n) => n + 1); input.current?.focus(); }}>Retry Doctors</button>}
        {!state.error && <div className="patient-doctor__paging">
          <button type="button" className="admin-button admin-button--secondary" aria-disabled={!offset || state.loading}
            onClick={() => { if (offset) pageTo(Math.max(0, offset - PAGE_SIZE)); }}>Previous Doctors</button>
          <button type="button" className="admin-button admin-button--secondary" aria-disabled={(state.partial ? !state.nextCursor : offset + PAGE_SIZE >= state.total) || state.loading}
            onClick={() => { if (state.loading) return; if (state.partial && state.nextCursor) { invalidate(); continuation.next(state); input.current?.focus(); } else if (!state.partial && offset + PAGE_SIZE < state.total) pageTo(offset + PAGE_SIZE); }}>{state.partial ? 'Continue search' : 'Next Doctors'}</button>
        </div>}
      </div>}
    </div>
    {value && <p className="mr-form__hint" id={`${id}-selection`} hidden={compactHelp && !selectionNeedsAttention}>Doctor: {label}</p>}
    {filter && value && !blocked && <button type="button" className="doctor-master__text-button" onClick={() => { setSelection(null); onChange(''); }} data-testid={`${testId}-clear`}>Clear Doctor filter</button>}
    <p className="mr-form__hint" id={`${id}-help`} hidden={compactHelp}>{!compactHelp && unavailableReason ? `${unavailableReason} ` : ''}{guidance}</p>
    {compactHelp && unavailableReason && <p className="mr-form__hint" id={`${id}-unavailable`}>{unavailableReason}</p>}
    {error && <p className="mr-form__error" id={`${id}-error`} role="alert" data-testid="error-patient-doctorId">{error}</p>}
  </div>;
}
