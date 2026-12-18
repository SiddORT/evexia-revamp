import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import './searchableSelect.css';
import useSelectViewportMenu from './useSelectViewportMenu.js';

export default function SearchableSelect({ id, label, value, options, onChange, placeholder, invalid, describedBy, searchOptions, onSearch, preserveSearch = false, disabled = false, viewportMenu = false, multiple = false, values = [], emptyMessage = 'No matches found', loading = false, testId, clearable = true }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const menuRef = useRef(null);
  const menuStyle = useSelectViewportMenu(viewportMenu && open, rootRef, menuRef);
  const selected = options.find((option) => option.value === value);
  const matches = searchOptions ? searchOptions(query) : options.filter((option) => option.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const searchRef = useRef(onSearch);
  searchRef.current = onSearch;
  useEffect(() => { searchRef.current?.(query); }, [query]);

  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) {
        setOpen(false);
        if (!preserveSearch) setQuery('');
        setActive(-1);
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open, preserveSearch]);

  useEffect(() => {
    if (open && active >= 0) {
      document.getElementById(`${id}-option-${active}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [active, id, open]);

  function choose(option) {
    if (disabled || !option) return;
    onChange(option.value);
    setOpen(multiple);
    if (!multiple) setQuery('');
    setActive(-1);
    inputRef.current?.focus();
  }

  function openMenu() {
    if (disabled) return;
    setOpen(true);
    if (!preserveSearch) setQuery('');
    setActive(-1);
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      if (!preserveSearch) setQuery('');
      setActive(-1);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { setOpen(true); if (!preserveSearch) setQuery(''); setActive(-1); return; }
      setActive((index) => event.key === 'ArrowDown'
        ? Math.min(index + 1, matches.length - 1)
        : Math.max(index - 1, 0));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (matches.length) choose(matches[Math.max(active, 0)]);
    } else if (event.key === 'Tab') {
      setOpen(false);
      if (!preserveSearch) setQuery('');
      setActive(-1);
    }
  }

  return <div className={`searchable-select${open ? ' searchable-select--open' : ''}${viewportMenu ? ' searchable-select--viewport' : ''}`} ref={rootRef} onKeyDown={(event) => {
    if (event.key === 'Escape' && open && !event.defaultPrevented) {
      event.preventDefault(); event.stopPropagation(); inputRef.current?.focus();
      setOpen(false); setQuery(''); setActive(-1);
    }
  }}>
    <div className="searchable-select__control">
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-options`}
        aria-activedescendant={open && active >= 0 && matches[active] ? `${id}-option-${active}` : undefined}
        aria-invalid={Boolean(invalid)}
        aria-busy={loading || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        disabled={disabled}
        value={open ? query : multiple ? (values.length ? `${values.length} selected` : '') : selected?.label || ''}
        placeholder={open ? `Search ${label.toLowerCase()}…` : placeholder}
        onFocus={openMenu}
        onClick={() => { if (!open) openMenu(); }}
        onChange={(event) => { setOpen(true); setQuery(event.target.value); setActive(-1); }}
        onKeyDown={handleKeyDown}
        data-testid={testId || `select-${id}`}
      />
      {!multiple && clearable && value && <button type="button" disabled={disabled} className="searchable-select__clear" aria-label={`Clear ${label.toLowerCase()}`} onClick={() => { onChange(''); setQuery(''); setActive(-1); inputRef.current?.focus(); }}><X size={14} aria-hidden="true" /></button>}
      <ChevronDown size={16} className="searchable-select__chevron" aria-hidden="true" onClick={() => { inputRef.current?.focus(); openMenu(); }} />
    </div>
    {open && <div ref={menuRef} style={viewportMenu ? menuStyle : undefined} id={`${id}-options`} role="listbox" aria-label={label} aria-multiselectable={multiple || undefined} className="searchable-select__menu">
      {matches.length ? matches.map((option, index) => <div
        key={option.value}
        id={`${id}-option-${index}`}
        role="option"
        aria-selected={multiple ? values.includes(option.value) : option.value === value}
        className={`searchable-select__option${index === active ? ' searchable-select__option--active' : ''}`}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => choose(option)}
      >{option.label}{(multiple ? values.includes(option.value) : option.value === value) && <Check size={15} aria-hidden="true" />}</div>) : <div className="searchable-select__empty" role="status">{emptyMessage}</div>}
    </div>}
  </div>;
}