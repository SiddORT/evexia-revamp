import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import InfoDisclosure from './InfoDisclosure.jsx';
import { reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import { suggestProductCategoryTags } from '../../services/serverProductCategories.js';
import { categoryTagError, normalizeCategoryTag } from '../../services/productCategoryValidation.js';
import './searchableControl.css';

// Category-only control: drafts never write to the shared vocabulary.
export default function CategoryTagsInput({ value, onChange, query, onQueryChange, error, disabled }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [lookup, setLookup] = useState({ state: 'idle', items: [] });
  const [retry, setRetry] = useState(0);
  const input = useRef(null);
  const controller = useRef(null);
  const sequence = useRef(0);
  const selectedKey = JSON.stringify(value);
  const normalized = normalizeCategoryTag(query);
  const localKey = (tag) => normalizeCategoryTag(tag).toLowerCase();
  const items = lookup.state === 'ready' ? lookup.items.filter((tag) => !value.some((saved) => localKey(saved) === localKey(tag))) : [];
  const exact = items.find((tag) => localKey(tag) === localKey(normalized));
  const addError = categoryTagError(query);
  const canAdd = !disabled && value.length < 20 && !addError && !value.some((tag) => localKey(tag) === localKey(normalized));
  const showListbox = open && !disabled && items.length > 0;
  const showSuggestions = showListbox || (open && !disabled && lookup.state === 'error');

  function invalidate() { sequence.current += 1; controller.current?.abort(); }
  useEffect(() => {
    let guard = reportingIdentityGuard();
    return subscribeSession(() => {
      try { guard(); } catch {
        invalidate(); setOpen(false); setActive(-1); setLookup({ state: 'idle', items: [] });
        guard = reportingIdentityGuard();
      }
    });
  }, []);
  useEffect(() => {
    invalidate();
    if (!open || disabled) return undefined;
    const request = new AbortController();
    controller.current = request;
    const seq = sequence.current;
    const guard = reportingIdentityGuard();
    setLookup({ state: 'loading', items: [] }); setActive(-1);
    const timer = setTimeout(async () => {
      try {
        const result = await suggestProductCategoryTags(query, JSON.parse(selectedKey), request.signal);
        guard();
        if (!Array.isArray(result.items) || result.items.some((tag) => typeof tag !== 'string') || typeof result.has_more !== 'boolean') throw new Error('Invalid suggestion response');
        if (sequence.current === seq && !request.signal.aborted) setLookup({ state: 'ready', ...result });
      } catch {
        try { guard(); } catch { return; }
        if (sequence.current === seq && !request.signal.aborted) setLookup({ state: 'error', items: [] });
      }
    }, 200);
    return () => { clearTimeout(timer); request.abort(); };
  }, [open, disabled, query, selectedKey, retry]);
  useEffect(() => {
    if (active >= 0) document.getElementById(`category-tags-option-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  function changeQuery(next) {
    invalidate(); setLookup({ state: 'loading', items: [] }); setActive(-1);
    onQueryChange(next); setOpen(true);
  }
  function choose(tag) {
    if (disabled || value.length >= 20) return;
    invalidate(); setLookup({ state: 'loading', items: [] }); setActive(-1);
    onChange([...value, tag]); onQueryChange(''); input.current?.focus();
  }
  function keyDown(event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (open && active >= 0 && items[active]) choose(items[active]);
      // New terminology requires the explicit Add button, never an implicit save.
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); setOpen(true);
      setActive((current) => items.length ? Math.max(0, Math.min(items.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1))) : -1);
    } else if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); invalidate(); setOpen(false); setActive(-1);
    }
  }
  return <div className="category-tags" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) { invalidate(); setOpen(false); setActive(-1); }
  }}>
    <InfoDisclosure id="category-tags-help" title="category tags" text="Up to 20 tags, 80 characters each. Choose a suggestion with arrows and Enter, or use Add tag. New tags are shared only after saving the category.">
      <label className="mr-form__label" htmlFor="category-tags">Tags (optional)</label>
    </InfoDisclosure>
    {value.length > 0 && <ul className="category-tags__chips" aria-label="Selected category tags">
      {value.map((tag, index) => <li key={tag}><span>{tag}</span><button type="button" disabled={disabled}
        aria-label={`Remove tag ${tag}`} onClick={() => {
          invalidate(); onChange(value.filter((_, at) => at !== index)); input.current?.focus();
        }}><X size={14} aria-hidden="true" /></button></li>)}
    </ul>}
    <div className="category-tags__entry">
      <div className="searchable-control">
        <div className="searchable-control__control"><input ref={input} id="category-tags" role="combobox"
          aria-autocomplete="list" aria-expanded={showListbox} aria-haspopup="listbox"
          aria-controls={showListbox ? 'category-tags-options' : undefined}
          aria-activedescendant={showListbox && active >= 0 && items[active] ? `category-tags-option-${active}` : undefined}
          aria-describedby={`category-tags-feedback${error ? ' category-tags-error' : ''}`}
          aria-invalid={Boolean(error)} aria-busy={lookup.state === 'loading'} disabled={disabled}
          maxLength={320} autoComplete="off" value={query} placeholder="Search saved tags or enter a new tag"
          onFocus={() => setOpen(true)} onChange={(event) => changeQuery(event.target.value)} onKeyDown={keyDown} /></div>
      </div>
      <button type="button" className="admin-button admin-button--secondary" disabled={!canAdd}
        onClick={() => choose(exact || normalized)}>{exact ? 'Add existing tag' : 'Add tag'}</button>
    </div>
    {showSuggestions && <div className="category-tags__suggestions">
      {showListbox && <div id="category-tags-options" role="listbox" aria-label="Saved category tag suggestions">
        {items.map((tag, index) => <div key={tag} id={`category-tags-option-${index}`} role="option" aria-selected={active === index}
          aria-disabled={value.length >= 20}
          className={`searchable-control__option${active === index ? ' searchable-control__option--active' : ''}`}
          onPointerDown={(event) => event.preventDefault()} onClick={() => choose(tag)}><span>{tag}</span></div>)}
      </div>}
      {lookup.state === 'error' && <button type="button" className="admin-button admin-button--secondary"
        onClick={() => setRetry((current) => current + 1)}>Retry tag lookup</button>}
    </div>}
    <p id="category-tags-feedback" className="category-tags__help" role="status">
      {value.length >= 20 ? '20 tags selected. Remove one before adding another.' : open && !disabled
        ? lookup.state === 'loading' ? 'Loading saved tags…'
          : lookup.state === 'error' ? 'Tag lookup failed. Your draft is retained; retry or deliberately add your entered tag.'
            : lookup.state === 'ready' ? !items.length ? 'No matching unselected saved tags.' : lookup.has_more ? 'More saved tags match. Keep typing to narrow the suggestions.' : `${items.length} saved tag suggestions.`
              : '' : ''}
      {query && addError ? ` ${addError}` : ''}
    </p>
    {error && <p id="category-tags-error" className="mr-form__error" role="alert">{error}</p>}
  </div>;
}
