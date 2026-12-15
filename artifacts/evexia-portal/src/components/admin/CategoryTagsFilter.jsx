import { useEffect, useRef, useState } from 'react';
import { reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import { suggestProductCategoryTags } from '../../services/serverProductCategories.js';
import { normalizeCategoryTag } from '../../services/productCategoryValidation.js';
import './searchableControl.css';

const localKey = (tag) => normalizeCategoryTag(tag).toLowerCase();

export default function CategoryTagsFilter({ value, onChange, disabled = false }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [lookup, setLookup] = useState({ state: 'idle', items: [], has_more: false });
  const [retry, setRetry] = useState(0);
  const input = useRef(null);
  const controller = useRef(null);
  const sequence = useRef(0);
  const selectedKey = JSON.stringify(value);
  const items = lookup.state === 'ready'
    ? lookup.items.filter((tag) => !value.some((saved) => localKey(saved) === localKey(tag)))
    : [];
  const showSuggestions = open && !disabled && (items.length > 0 || lookup.state === 'error');

  function invalidate() {
    sequence.current += 1;
    controller.current?.abort();
  }

  useEffect(() => {
    let guard = reportingIdentityGuard();
    return subscribeSession(() => {
      try {
        guard();
      } catch {
        invalidate();
        setOpen(false);
        setActive(-1);
        setLookup({ state: 'idle', items: [], has_more: false });
        guard = reportingIdentityGuard();
      }
    });
  }, []);

  useEffect(() => {
    invalidate();
    if (!open || disabled || value.length >= 20) {
      setLookup({ state: 'idle', items: [], has_more: false });
      setActive(-1);
      return undefined;
    }
    const request = new AbortController();
    controller.current = request;
    const seq = sequence.current;
    const guard = reportingIdentityGuard();
    setLookup({ state: 'loading', items: [], has_more: false });
    setActive(-1);
    const timer = setTimeout(async () => {
      try {
        const result = await suggestProductCategoryTags(query, JSON.parse(selectedKey), request.signal);
        guard();
        if (!Array.isArray(result.items) || result.items.some((tag) => typeof tag !== 'string') || typeof result.has_more !== 'boolean') {
          throw new Error('Invalid suggestion response');
        }
        if (sequence.current === seq && !request.signal.aborted) {
          setLookup({ state: 'ready', items: result.items, has_more: result.has_more });
        }
      } catch {
        try {
          guard();
        } catch {
          return;
        }
        if (sequence.current === seq && !request.signal.aborted) {
          setLookup({ state: 'error', items: [], has_more: false });
        }
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [open, disabled, query, selectedKey, retry, value.length]);

  useEffect(() => {
    if (active >= 0) {
      document.getElementById(`category-tags-filter-option-${active}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [active]);

  function changeQuery(next) {
    invalidate();
    setLookup({ state: 'loading', items: [], has_more: false });
    setActive(-1);
    setQuery(next);
    setOpen(true);
  }

  function choose(tag) {
    if (disabled || value.length >= 20 || value.some((saved) => localKey(saved) === localKey(tag))) return;
    invalidate();
    setLookup({ state: 'loading', items: [], has_more: false });
    setActive(-1);
    onChange([...value, tag]);
    setQuery('');
    input.current?.focus();
  }

  function keyDown(event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (open && active >= 0 && items[active]) choose(items[active]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setActive((current) => (items.length
        ? Math.max(0, Math.min(items.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)))
        : -1));
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      invalidate();
      setOpen(false);
      setActive(-1);
    }
  }

  const statusText = value.length >= 20
    ? '20 filter tags selected. Remove one before adding another.'
    : open && !disabled
      ? lookup.state === 'loading'
        ? 'Loading saved tags…'
        : lookup.state === 'error'
          ? 'Tag lookup failed.'
          : lookup.state === 'ready'
            ? !items.length
              ? 'No matching saved tags.'
              : `${items.length} saved tag ${items.length === 1 ? 'suggestion' : 'suggestions'}.`
            : ''
      : '';

  return (
    <div
      className="admin-filter category-tags-filter"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          invalidate();
          setOpen(false);
          setActive(-1);
        }
      }}
    >
      <label htmlFor="category-tags-filter" className="sr-only">Tags</label>
      <div className="searchable-control category-tags-filter__control">
        <div className="searchable-control__control">
          <input
            ref={input}
            id="category-tags-filter"
            data-testid="input-category-tags-filter"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showSuggestions}
            aria-haspopup="listbox"
            aria-controls={showSuggestions && items.length > 0 ? 'category-tags-filter-options' : undefined}
            aria-activedescendant={showSuggestions && active >= 0 && items[active] ? `category-tags-filter-option-${active}` : undefined}
            aria-busy={lookup.state === 'loading'}
            disabled={disabled || value.length >= 20}
            maxLength={320}
            autoComplete="off"
            value={query}
            placeholder={value.length >= 20 ? '20 tags selected' : 'Filter by saved tags'}
            onFocus={() => setOpen(true)}
            onChange={(event) => changeQuery(event.target.value)}
            onKeyDown={keyDown}
          />
        </div>
        {showSuggestions && (
          <div className="category-tags__suggestions category-tags-filter__suggestions">
            {items.length > 0 && (
              <div
                id="category-tags-filter-options"
                role="listbox"
                aria-label="Saved category tag filter suggestions"
              >
                {items.map((tag, index) => (
                  <div
                    key={tag}
                    id={`category-tags-filter-option-${index}`}
                    role="option"
                    aria-selected={active === index}
                    className={`searchable-control__option${active === index ? ' searchable-control__option--active' : ''}`}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => choose(tag)}
                  >
                    <span>{tag}</span>
                  </div>
                ))}
              </div>
            )}
            {lookup.state === 'ready' && lookup.has_more && items.length > 0 && (
              <p className="searchable-control__feedback">Keep typing to narrow saved tags.</p>
            )}
            {lookup.state === 'error' && (
              <div className="category-tags-filter__error">
                <p className="searchable-control__feedback" role="alert">Tag lookup failed.</p>
                <button
                  type="button"
                  className="searchable-control__action"
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setRetry((current) => current + 1);
                    input.current?.focus();
                  }}
                >
                  Retry tag lookup
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <span className="sr-only" role="status">{statusText}</span>
    </div>
  );
}
