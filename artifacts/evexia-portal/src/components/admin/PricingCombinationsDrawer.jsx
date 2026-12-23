import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import PricingStableRegion from './PricingStableRegion.jsx';

const SIZES = ['1 allergen', '2 allergens', '3 allergens'];

export default function PricingCombinationsDrawer({
  open,
  onClose,
  returnFocusRef,
  category,
  categories,
  dosages,
  dosageLabel,
  size,
  typeLabel,
  allCategories,
  singleCategoryMapped,
  categoryRuleMode = false,
  mode,
  combinationMode,
  onCombinationModeChange,
  tariff,
  localError,
  disabled,
  selecting,
  allergens,
  eligibleCount,
  selection,
  allergenQuery,
  allergenOffset,
  allergenBusy,
  allergenError,
  onAllergenQueryChange,
  onAllergenOffsetChange,
  onAllergenRetry,
  onSelectAllAllergens,
  onClearAllergens,
  onToggleAllergen,
  onToggleCombination,
  chosenCount,
  affectedCount,
}) {
  const dialogRef = useRef(null);
  const [allergenFilterOpen, setAllergenFilterOpen] = useState(() => selection !== null);

  useEffect(() => {
    if (open) setAllergenFilterOpen(selection !== null);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
      const target = returnFocusRef?.current?.isConnected ? returnFocusRef.current : previousFocus;
      if (target?.isConnected && !target.matches?.(':disabled')) {
        target.focus({ preventScroll: true });
      }
    };
  }, [open, returnFocusRef]);

  if (!open || !category) return null;

  function closeOnBackdrop(event) {
    if (event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (
      event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom
    ) {
      onClose();
    }
  }

  const scopeEyebrow = `${category.name} · ${dosageLabel} · ${SIZES[size - 1]}${size === 1 ? ` · ${typeLabel}` : ''}`;
  const totalRules = tariff.page?.scopeTotal ?? 0;
  const pageNumber = Math.floor(tariff.view.offset / tariff.view.limit) + 1;

  return (
    <dialog
      ref={dialogRef}
      className="pricing-combinations-drawer"
      aria-labelledby="pricing-combinations-drawer-title"
      aria-describedby="pricing-combinations-drawer-subtitle"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={closeOnBackdrop}
      data-testid="drawer-pricing-combinations"
    >
      <header className="pricing-drawer__header">
        <div className="pricing-drawer__title-group">
          <p className="pricing-drawer__eyebrow">{scopeEyebrow}</p>
          <div className="pricing-drawer__heading-row">
            <h2 id="pricing-combinations-drawer-title">Combinations</h2>
            {tariff.page && (
              <span className="pricing-count-pill" data-testid="drawer-combinations-count">
                {totalRules}
              </span>
            )}
          </div>
          <p id="pricing-combinations-drawer-subtitle" className="pricing-drawer__subtitle">
            {mode === 'choose'
              ? `${chosenCount} combination${chosenCount === 1 ? '' : 's'} selected for individual pricing.`
              : `${totalRules} matching rule${totalRules === 1 ? '' : 's'} in the current scope.`}
          </p>
        </div>
        <button
          type="button"
          className="admin-icon-button pricing-drawer__close"
          onClick={onClose}
          autoFocus
          aria-label="Close combinations drawer"
          title="Close combinations drawer"
          data-testid="button-close-combinations-drawer"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="pricing-drawer__body">
        {(tariff.loadError || localError) && (
          <div className="admin-feedback admin-feedback--error" role="alert">
            {tariff.loadError && <p>{tariff.loadError}</p>}
            {localError && <p>{localError}</p>}
          </div>
        )}

        {allCategories && tariff.page?.categories?.length > 0 && (
          <details className="pricing-drawer__section">
            <summary className="pricing-drawer__section-summary">
              <span>Scope breakdown</span>
              <span className="pricing-drawer__section-meta">
                {categories.length} categor{categories.length === 1 ? 'y' : 'ies'} · {dosages.length} dosage{dosages.length === 1 ? '' : 's'}
              </span>
            </summary>
            <div className="pricing-drawer__section-content" aria-busy={tariff.busy}>
              <div inert={!tariff.currentPage ? true : undefined} className={!tariff.currentPage ? 'pricing-stale' : undefined}>
                <ul className="pricing-category-scope-list">
                  {tariff.page.categories.map((c) => (
                    <li key={c.categoryId}>
                      <strong>{c.categoryName}</strong>
                      <span>
                        {c.categoryMapped
                          ? `Category rule · ${c.ruleCount} rule${c.ruleCount === 1 ? '' : 's'}`
                          : `${c.eligibleMembers} allergen${c.eligibleMembers === 1 ? '' : 's'} · ${c.ruleCount} rule${c.ruleCount === 1 ? '' : 's'}`}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </details>
        )}

        {categoryRuleMode && (
          <div className="pricing-category-fallback-note" role="status">
            <span className="pricing-category-rule-badge">Category rule</span>
            <p>
              Saves 1 category-level rule per selected category and dosage. Exact allergen-specific rules still override this rule for Immunotherapy orders.
            </p>
          </div>
        )}

        {!categoryRuleMode && !allCategories && singleCategoryMapped && (
          <div className="pricing-category-fallback-note" role="status">
            <span className="pricing-category-rule-badge">Category rule</span>
            <p>
              No eligible allergens in {category.name}. This will save a category-mapped pricing rule used as a fallback for Immunotherapy orders.
            </p>
          </div>
        )}

        {!categoryRuleMode && !allCategories && !singleCategoryMapped && category.status === 'active' && (
          <details
            className="pricing-drawer__section"
            open={allergenFilterOpen}
            onToggle={(e) => setAllergenFilterOpen(e.currentTarget.open)}
          >
            <summary className="pricing-drawer__section-summary" data-testid="toggle-drawer-allergen-filter">
              <span>Filter allergens</span>
              <span className="pricing-drawer__section-meta" data-testid="status-allergen-selection">
                {selection === null
                  ? (eligibleCount === null ? 'All eligible selected' : `${eligibleCount} selected (all)`)
                  : `${selection.length} selected`}
              </span>
            </summary>
            <div className="pricing-drawer__section-content">
              <PricingStableRegion pending={allergenBusy}>
                <fieldset className="pricing-combination-allergens" disabled={disabled} aria-busy={allergenBusy}>
                  <legend className="pricing-sr-only">Eligible allergens</legend>
                  <div className="pricing-policy-controls">
                    <label className="admin-search">
                      <span className="pricing-sr-only">Search allergens</span>
                      <input
                        type="search"
                        data-testid="input-pricing-allergen-search"
                        value={allergenQuery}
                        maxLength={100}
                        placeholder="Search allergens…"
                        onChange={(e) => onAllergenQueryChange(e.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      data-testid="button-select-all-pricing-allergens"
                      className="admin-button admin-button--secondary"
                      disabled={selection === null}
                      onClick={(e) => onSelectAllAllergens(e.currentTarget)}
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      data-testid="button-clear-pricing-allergens"
                      className="admin-button admin-button--secondary"
                      disabled={selection?.length === 0}
                      onClick={(e) => onClearAllergens(e.currentTarget)}
                    >
                      Clear
                    </button>
                  </div>
                  <div className="pricing-allergen-results">
                    {allergenError ? (
                      <div role="alert" className="pricing-drawer__inline-error">
                        <p>{allergenError}</p>
                        <button type="button" className="admin-button" onClick={onAllergenRetry}>
                          Retry
                        </button>
                      </div>
                    ) : (
                      <div inert={allergenBusy ? true : undefined} className={allergenBusy ? 'pricing-stale' : undefined}>
                        <div className="pricing-combination-choices">
                          {allergens?.items.map((m) => (
                            <label key={m.id}>
                              <input
                                type="checkbox"
                                data-testid={`checkbox-pricing-allergen-${m.id}`}
                                checked={selection === null || selection.includes(m.id)}
                                onChange={(e) => onToggleAllergen(m.id, e.target.checked, e.target)}
                              />
                              <span>{m.name}</span>
                              <small>{m.mix ? 'Mix' : 'No Mix'}</small>
                            </label>
                          ))}
                        </div>
                        {!allergenBusy && !allergens?.items.length && (
                          <p className="pricing-rules-note">No matching allergens.</p>
                        )}
                        {(allergens?.total > 50 || allergenOffset > 0) && (
                          <div className="admin-pagination pricing-drawer__subpager">
                            <span>Page {Math.floor(allergenOffset / 50) + 1} · {allergens?.total ?? 0}</span>
                            <div className="pricing-drawer__pager-buttons">
                              <button
                                type="button"
                                className="admin-button admin-button--secondary"
                                disabled={!allergenOffset}
                                onClick={() => onAllergenOffsetChange(Math.max(0, allergenOffset - 50))}
                              >
                                Previous
                              </button>
                              <button
                                type="button"
                                className="admin-button admin-button--secondary"
                                disabled={!allergens || allergenOffset + 50 >= allergens.total}
                                onClick={() => onAllergenOffsetChange(allergenOffset + 50)}
                              >
                                Next
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </fieldset>
              </PricingStableRegion>
            </div>
          </details>
        )}

        {!categoryRuleMode && !allCategories && !singleCategoryMapped && size > 1 && category.status === 'active' && (
          <fieldset className="pricing-entry-modes" disabled={disabled || tariff.blocked}>
            <legend>Pricing mode</legend>
            {['all', 'choose'].map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name="pricing-entry-mode"
                  data-testid={`radio-pricing-mode-${value}`}
                  checked={combinationMode === value}
                  onChange={(e) => onCombinationModeChange(value, e.target)}
                />
                {value === 'all' ? 'Same price for all' : 'Set prices individually'}
              </label>
            ))}
          </fieldset>
        )}

        {tariff.page && (
          <div className="pricing-drawer__combinations">
            <div className="pricing-drawer__list-toolbar">
              <p id="pricing-combination-search-help" role="status" className="pricing-rules-note" data-testid="status-combination-selection">
                {mode === 'choose'
                  ? `${chosenCount} combination${chosenCount === 1 ? '' : 's'} selected.`
                  : `${tariff.page.scopeTotal} rule${tariff.page.scopeTotal === 1 ? '' : 's'} will receive this MRP.`}
              </p>
              <label className="admin-search pricing-drawer__search">
                <span className="pricing-sr-only">Search combinations</span>
                <input
                  type="search"
                  data-testid="input-pricing-combination-search"
                  value={tariff.view.query}
                  maxLength={100}
                  placeholder={allCategories ? 'Search category or allergen…' : 'Search combinations…'}
                  aria-describedby="pricing-combination-search-help"
                  disabled={Boolean(tariff.attempt) || selecting || tariff.blocked}
                  onChange={(e) => tariff.changeView({ query: e.target.value, offset: 0 })}
                />
              </label>
            </div>

            <div
              className={`pricing-chosen-list${!tariff.currentPage ? ' pricing-stale' : ''}`}
              aria-label="Matching combinations"
              aria-busy={tariff.busy}
            >
              {tariff.page.items.map((row) => {
                const chosen = Object.hasOwn(tariff.draft.edits, row.key);
                const isCatRow = !row.members.length;
                const name = isCatRow ? 'Category rule' : row.members.map((m) => m.name).join(' + ');

                if (mode === 'choose') {
                  return (
                    <div key={row.key} className="pricing-chosen-row pricing-chosen-row--editable">
                      <label className="pricing-chosen-members">
                        <input
                          type="checkbox"
                          data-testid={`checkbox-pricing-combination-${row.key}`}
                          checked={chosen}
                          disabled={disabled || !tariff.currentPage || tariff.blocked}
                          onChange={(e) => onToggleCombination(row.key, e.target.checked, e.target)}
                        />
                        <span>{name}</span>
                      </label>
                      {chosen && (
                        <label className="pricing-chosen-rate">
                          <span>MRP (₹)<span className="pricing-sr-only"> for {name}</span></span>
                          <input
                            data-testid={`input-pricing-combination-mrp-${row.key}`}
                            className="mr-form__control"
                            inputMode="decimal"
                            maxLength={15}
                            required={chosen}
                            disabled={!chosen || disabled || !tariff.currentPage || tariff.blocked}
                            value={tariff.draft.edits[row.key] ?? ''}
                            placeholder="0.00"
                            onChange={(e) => tariff.edit(row.key, e.target.value)}
                          />
                        </label>
                      )}
                    </div>
                  );
                }

                return (
                  <div key={row.key} className="pricing-chosen-row">
                    <div className="pricing-chosen-members">
                      {allCategories ? (
                        <span>
                          <strong>{row.categoryName}</strong> · {row.dosage} ·{' '}
                          {isCatRow ? <span className="pricing-category-rule-badge">Category rule</span> : name}
                          {!isCatRow && size === 1 && <> · {row.members[0].mix ? 'Mix' : 'No Mix'}</>}
                        </span>
                      ) : (
                        <span>
                          {isCatRow ? <span className="pricing-category-rule-badge">Category rule</span> : name}
                          {!isCatRow && size === 1 && <> · <small>{row.members[0].mix ? 'Mix' : 'No Mix'}</small></>}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
              {!tariff.busy && !tariff.page.items.length && (
                <p className="pricing-rules-note pricing-drawer__empty">No matching combinations.</p>
              )}
            </div>

            <div className="pricing-drawer__pagination">
              <span className="pricing-drawer__page-info">
                Page {pageNumber} · {tariff.page.total} of {tariff.page.scopeTotal}
              </span>
              <div className="pricing-drawer__pager-controls">
                <label className="pricing-drawer__rows-select">
                  <span>Rows</span>
                  <select
                    value={tariff.view.limit}
                    disabled={tariff.scopeLocked || selecting || tariff.blocked}
                    onChange={(e) => tariff.changeView({ limit: Number(e.target.value), offset: 0 })}
                  >
                    {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <div className="pricing-drawer__pager-buttons">
                  <button
                    type="button"
                    className="admin-button admin-button--secondary"
                    disabled={disabled || tariff.blocked || !tariff.view.offset}
                    onClick={() => tariff.changeView({ offset: Math.max(0, tariff.view.offset - tariff.view.limit) })}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="admin-button admin-button--secondary"
                    disabled={disabled || tariff.blocked || tariff.view.offset + tariff.view.limit >= tariff.page.total}
                    onClick={() => tariff.changeView({ offset: tariff.view.offset + tariff.view.limit })}
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <footer className="pricing-drawer__footer">
        <span className="pricing-drawer__footer-summary">
          {affectedCount} rule{affectedCount === 1 ? '' : 's'} will be saved
        </span>
        <button type="button" className="admin-button" onClick={onClose} data-testid="button-done-combinations-drawer">
          Done
        </button>
      </footer>
    </dialog>
  );
}
