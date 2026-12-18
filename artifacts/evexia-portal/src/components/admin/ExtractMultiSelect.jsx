import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import useSelectViewportMenu from './useSelectViewportMenu.js';
import './searchableSelect.css';

// Extract-only finite membership. Select all intentionally ignores search.
export default function ExtractMultiSelect({ id, label, values, fetchPage, onChange, disabled, onBusyChange, scope }) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState('');
  const [page, setPage] = useState(null), [loading, setLoading] = useState(false);
  const [allBusy, setAllBusy] = useState(false), [error, setError] = useState('');
  const [active, setActive] = useState(-1), [revision, setRevision] = useState(0);
  const root = useRef(null), input = useRef(null), anchor = useRef(null), menu = useRef(null);
  const generation = useRef(0), controller = useRef(null), allController = useRef(null), pending = useRef(false);
  const latest = useRef({});
  latest.current = { values, onChange, disabled, onBusyChange };
  const style = useSelectViewportMenu(open && !disabled, anchor, menu);
  function cancelAll() {
    allController.current?.abort(); allController.current = null;
    setAllBusy(false); latest.current.onBusyChange?.(false);
  }
  function invalidate() { generation.current++; controller.current?.abort(); pending.current = false; cancelAll(); }
  function close(focus = false) {
    invalidate(); setOpen(false); setQuery(''); setActive(-1);
    if (focus) input.current?.focus();
  }
  useEffect(() => {
    invalidate(); setPage(null); setActive(-1); setError('');
    if (!open || disabled) { setLoading(false); return undefined; }
    setLoading(true);
    const timer = setTimeout(() => load(0), query ? 200 : 0);
    return () => { clearTimeout(timer); generation.current++; controller.current?.abort(); };
  }, [open, query, disabled, revision, fetchPage]);
  useEffect(() => () => {
    generation.current++; controller.current?.abort(); allController.current?.abort();
    latest.current.onBusyChange?.(false);
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => { if (!root.current?.contains(event.target)) close(); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  useEffect(() => {
    if (active >= 0) document.getElementById(`${id}-option-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [id, active]);
  async function load(offset) {
    if (pending.current || latest.current.disabled) return;
    const seq = generation.current, ctl = new AbortController();
    controller.current = ctl; pending.current = true; setLoading(true); setError('');
    try {
      const result = await fetchPage(query, offset, ctl.signal);
      if (ctl.signal.aborted || seq !== generation.current) return;
      if (offset && (result.catalogueVersion !== page.catalogueVersion || result.total !== page.total
        || result.items.some((item) => page.items.some((old) => old.id === item.id)))) {
        throw new Error('The directory changed. Retry choices; selections are retained.');
      }
      if (offset) input.current?.focus();
      setPage({ ...result, items: offset ? [...page.items, ...result.items] : result.items });
    } catch (cause) { if (!ctl.signal.aborted && seq === generation.current) setError(cause.message); }
    finally { if (seq === generation.current) { pending.current = false; setLoading(false); } }
  }
  async function selectAll() {
    if (allController.current || latest.current.disabled) return;
    input.current?.focus();
    const seq = generation.current, ctl = new AbortController();
    allController.current = ctl; setAllBusy(true); latest.current.onBusyChange?.(true); setError('');
    try {
      const collected = new Map();
      let offset = 0, total = null, version = null;
      do {
        const result = await fetchPage('', offset, ctl.signal);
        if (ctl.signal.aborted || seq !== generation.current || latest.current.disabled) return;
        if (total !== null && (total !== result.total || version !== result.catalogueVersion)) throw new Error('The directory changed. Retry Select all.');
        total = result.total; version = result.catalogueVersion;
        if (total > 1000) throw new Error('The directory exceeds the safe 1000-category limit. Select a smaller explicit set.');
        result.items.forEach((item) => {
          if (collected.has(item.id)) throw new Error('Duplicate directory results. Retry Select all.');
          collected.set(item.id, item);
        });
        offset += result.items.length;
        if (offset < total && (!result.items.length || result.nextOffset !== offset)) throw new Error('The complete directory could not be loaded.');
      } while (offset < total);
      if (collected.size !== total) throw new Error('The complete directory could not be loaded.');
      // Recheck membership after the last page, even for a single-page directory.
      const final = await fetchPage('', 0, ctl.signal);
      if (final.catalogueVersion !== version || final.total !== total) throw new Error('The directory changed. Retry Select all.');
      if (ctl.signal.aborted || seq !== generation.current || latest.current.disabled) return;
      await latest.current.onChange([...collected.values()]);
    } catch (cause) {
      if (!ctl.signal.aborted && seq === generation.current) setError(`${cause.message} No partial selection was applied.`);
    } finally {
      if (allController.current === ctl) { allController.current = null; setAllBusy(false); latest.current.onBusyChange?.(false); }
    }
  }
  function toggle(item) {
    if (disabled || allBusy || loading || error) return;
    onChange(values.some((old) => old.id === item.id) ? values.filter((old) => old.id !== item.id) : [...values, item]);
  }
  function replace(values) {
    // Chips and clear/paging buttons can disappear after the change.
    input.current?.focus();
    onChange(values);
  }
  const items = page?.items || [];
  return <div className="extract-multi" ref={root} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}
    onKeyDown={(event) => {
      if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(true); }
    }}>
    <div ref={anchor} className={`searchable-select searchable-select--viewport${open && !disabled ? ' searchable-select--open' : ''}`}>
      <div className="searchable-select__control">
        <input ref={input} id={id} role="combobox" aria-label={label} aria-expanded={open && !disabled} aria-haspopup="listbox"
          aria-controls={`${id}-options`} aria-autocomplete="list" aria-describedby={`${id}-summary`}
          aria-activedescendant={open && items[active] ? `${id}-option-${active}` : undefined}
          disabled={disabled} autoComplete="off" maxLength={200} value={open ? query : ''} placeholder={`Search ${label.toLowerCase()}…`}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
          onChange={(event) => { invalidate(); setPage(null); setLoading(true); setQuery(event.target.value); setActive(-1); }}
          onKeyDown={(event) => {
            if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
              event.preventDefault(); setOpen(true); setActive((n) => event.key === 'ArrowDown' ? Math.min(n + 1, items.length - 1) : Math.max(0, n - 1));
            } else if (event.key === 'Enter' || (event.key === ' ' && !query && active >= 0)) {
              event.preventDefault(); if (items[Math.max(0, active)]) toggle(items[Math.max(0, active)]);
            }
          }} />
        <ChevronDown size={16} className="searchable-select__chevron" aria-hidden="true" />
      </div>
      {open && !disabled && <div ref={menu} className="searchable-select__menu extract-multi__menu" style={style}>
        <div className="extract-multi__scope">{scope && <small>{scope}</small>}<div className="extract-multi__actions">
          <button type="button" className="admin-button admin-button--secondary" disabled={allBusy} onClick={selectAll}>Select all</button>
          {allBusy && <button type="button" className="admin-button admin-button--secondary" onClick={cancelAll}>Cancel</button>}
          <button type="button" className="admin-button admin-button--secondary" disabled={allBusy || !values.length} aria-label={`Clear ${label.toLowerCase()} selection`} onClick={() => replace([])}>Clear</button>
        </div></div>
        <div id={`${id}-options`} role="listbox" aria-label={label} aria-multiselectable="true" aria-busy={loading || allBusy}>
          {items.map((item, index) => <div key={item.id} id={`${id}-option-${index}`} role="option"
            aria-selected={values.some((old) => old.id === item.id)} aria-disabled={allBusy || loading || Boolean(error)}
            className={`searchable-select__option${active === index ? ' searchable-select__option--active' : ''}`}
            onMouseDown={(event) => event.preventDefault()} onClick={() => toggle(item)}>
            <span>{item.name}{item.status === 'inactive' ? ' (inactive)' : ''}</span>
            {values.some((old) => old.id === item.id) && <Check size={15} aria-hidden="true" />}
          </div>)}
        </div>
        <div className="searchable-select__empty" role="status">{allBusy ? 'Collecting all pages; selection unchanged until complete.'
          : loading ? 'Loading choices…' : `${items.length} of ${page?.total ?? 0} choices`}</div>
        {error && <p role="alert">{error}<button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((n) => n + 1)}>Retry choices</button></p>}
        {!loading && !error && page?.nextOffset != null && <button type="button" className="admin-button admin-button--secondary" disabled={allBusy} onClick={() => load(page.nextOffset)}>Load more</button>}
      </div>}
    </div>
    <small id={`${id}-summary`} aria-live="polite">{values.length} selected</small>
    {!!values.length && <div className="extract-multi__selected"><ul aria-label={`Selected ${label.toLowerCase()}`}>
      {values.map((item) => <li key={item.id}><span>{item.name}{item.status === 'inactive' ? ' (inactive)' : ''}</span>
        <button type="button" disabled={disabled || allBusy} aria-label={`Remove ${item.name}`} onClick={() => replace(values.filter((old) => old.id !== item.id))}><X size={12} aria-hidden="true" /></button></li>)}
    </ul><button type="button" disabled={disabled || allBusy} aria-label={`Clear ${label.toLowerCase()} selection`} onClick={() => replace([])}>Clear</button></div>}
  </div>;
}
