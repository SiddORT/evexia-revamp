import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { savedPricingCategories } from '../../services/serverCombinationPricing.js';
import useSelectViewportMenu from './useSelectViewportMenu.js';
import './searchableSelect.css';

// A single saved identity, never an Add-form membership or current-master claim.
export default function PricingSavedCategoryFilter({ value, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [response, setResponse] = useState(null);
  const [active, setActive] = useState(-1);
  const root = useRef(null), anchor = useRef(null), menu = useRef(null), input = useRef(null);
  const key = JSON.stringify([query, offset, retry]);
  const current = response?.key === key ? response : null;
  const items = current?.value?.items || [];
  const style = useSelectViewportMenu(open && !disabled, anchor, menu, true);
  const close = () => { setOpen(false); setQuery(''); setOffset(0); setActive(-1); };
  useEffect(() => {
    if (!open || disabled) return undefined;
    const ctl = new AbortController();
    const timer = setTimeout(() => savedPricingCategories(query.trim(), offset, ctl.signal)
      .then((page) => { if (!ctl.signal.aborted) setResponse({ key, value: page }); })
      .catch((cause) => { if (!ctl.signal.aborted) setResponse({ key, error: cause.message }); }), query ? 250 : 0);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [open, disabled, key, query, offset]);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => { if (!root.current?.contains(event.target)) close(); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  useEffect(() => { if (disabled) close(); }, [disabled]);
  function choose(item) {
    if (disabled) return;
    onChange(item); close(); input.current?.focus({ preventScroll: true });
  }
  const options = [{ id: '', name: 'All categories' }, ...items];
  function keyboard(event) {
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); setOpen(true);
      setActive((n) => Math.max(0, Math.min(options.length - 1, n + (event.key === 'ArrowDown' ? 1 : -1))));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault(); if (options[Math.max(0, active)]) choose(options[Math.max(0, active)]);
    }
  }
  useEffect(() => {
    const option = menu.current?.querySelector('[data-active="true"]');
    if (option && menu.current) {
      const bounds = option.getBoundingClientRect(), parent = menu.current.getBoundingClientRect();
      if (bounds.top < parent.top) menu.current.scrollTop -= parent.top - bounds.top;
      else if (bounds.bottom > parent.bottom) menu.current.scrollTop += bounds.bottom - parent.bottom;
    }
  }, [active]);
  return <div ref={root} className="pricing-saved-category" onBlur={(e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) close();
  }}>
    <label className="pricing-sr-only" htmlFor="pricing-category-filter">Allergen Category</label>
    <div ref={anchor} className="searchable-select searchable-select--viewport">
      <div className="searchable-select__control">
        <input id="pricing-category-filter" ref={input} role="combobox" aria-expanded={open && !disabled}
          aria-controls="pricing-saved-category-options" aria-autocomplete="list" aria-haspopup="listbox"
          aria-activedescendant={open && active >= 0 ? `pricing-saved-category-${active}` : undefined}
          autoComplete="off" maxLength={100} disabled={disabled}
          value={open ? query : value?.name || ''} placeholder={open ? 'Search saved categories…' : 'All categories'}
          onClick={() => setOpen(true)} onKeyDown={keyboard}
          onChange={(e) => { setQuery(e.target.value); setOffset(0); setActive(-1); setOpen(true); }} />
        <ChevronDown className="searchable-select__chevron" size={16} aria-hidden="true"
          onClick={() => { if (!disabled) { input.current?.focus({ preventScroll: true }); setOpen(true); } }} />
      </div>
      {open && !disabled && <div ref={menu} className="searchable-select__menu" style={style}>
        <div id="pricing-saved-category-options" role="listbox" aria-label="Saved Allergen Categories" aria-busy={!current}>
          {options.map((item, index) => <div key={item.id} id={`pricing-saved-category-${index}`}
            role="option" aria-selected={(value?.id || '') === item.id} data-active={index === active}
            className={`searchable-select__option${index === active ? ' searchable-select__option--active' : ''}`}
            onMouseDown={(e) => e.preventDefault()} onClick={() => choose(item.id ? item : null)}>{item.name}</div>)}
        </div>
        <small className="searchable-select__empty">Saved snapshot labels; current master names/status may differ.</small>
        <div role={current?.error ? 'alert' : 'status'} className="searchable-select__empty">
          {!current ? 'Loading saved categories…' : current.error || `${items.length} shown · ${current.value.total} matching saved categories`}
        </div>
        {current?.error && <button type="button" className="admin-button admin-button--secondary"
          onClick={() => setRetry((n) => n + 1)}>Retry categories</button>}
        <div className="pricing-multi__scope-actions">
          <button type="button" className="admin-button admin-button--secondary" disabled={!current || !offset}
            onClick={() => { input.current?.focus({ preventScroll: true }); setOffset((n) => Math.max(0, n - 50)); setActive(-1); }}>Previous categories</button>
          <button type="button" className="admin-button admin-button--secondary" disabled={!current?.value || current.value.nextOffset === null}
            onClick={() => { input.current?.focus({ preventScroll: true }); setOffset(current.value.nextOffset); setActive(-1); }}>Next categories</button>
        </div>
      </div>}
    </div>
  </div>;
}
