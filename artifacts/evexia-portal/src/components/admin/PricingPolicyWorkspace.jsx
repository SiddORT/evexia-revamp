import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, History, Layers } from 'lucide-react';
import PricingMultiSelect from './PricingMultiSelect.jsx';
import PricingStableRegion from './PricingStableRegion.jsx';
import PricingCombinationsDrawer from './PricingCombinationsDrawer.jsx';
import StatusBadge from './StatusBadge.jsx';
import useCombinationPricing from './useCombinationPricing.js';
import { useResourceActions } from '../../auth/useMasterActions.js';
import CombinationPricingHistory from './CombinationPricingHistory.jsx';
import { formatAdminDate, useAdminPreferences } from './adminPreferences.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import useConfirmedNavigation from '../../auth/useConfirmedNavigation.js';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import {
  combinationAllergens, pricingScopeCategories, DOSAGES,
  isCategoryRule, revisionKey, formatRuleLabel,
} from '../../services/serverCombinationPricing.js';
import '../../mr.css';

const SIZES = ['1 allergen', '2 allergens', '3 allergens'];
const dosageChoices = DOSAGES.map((id) => ({ id, name: id, status: 'active' }));
async function fetchDosages(query, offset, signal) {
  signal?.throwIfAborted();
  const items = dosageChoices.filter((d) => d.name.toLowerCase().includes(query.toLowerCase()));
  return { items: items.slice(offset, offset + 100), total: items.length, catalogueVersion: DOSAGES.join(',') };
}

export default function PricingPolicyWorkspace({ record }) {
  const can = useResourceActions('pricing_rule');
  const [, navigate] = useLocation();
  const editing = Boolean(record);
  const saved = record?.latest;
  const editingCategoryRule = editing && isCategoryRule(saved);
  const savedRuleKey = editing ? revisionKey(saved) : '';
  const session = useAdminSession();
  const prefs = useAdminPreferences();
  const confirm = usePlatformConfirm();
  const [categories, setCategories] = useState(() => saved ? [{ id: saved.categoryId, name: saved.categoryName, status: 'active' }] : []);
  const [dosages, setDosages] = useState(() => dosageChoices.filter((d) => d.id === (saved?.dosage || 'PD')));
  const allCategories = !editing && (categories.length > 1 || dosages.length > 1);
  const category = categories.length === 1 ? categories[0] : categories.length
    ? { id: '__selected__', name: `${categories.length} categories`, status: 'active' } : null;
  const dosage = dosages[0]?.id;
  const dosageLabel = dosages.map((d) => d.name).join(', ') || 'No dosage';
  const [size, setSize] = useState(editingCategoryRule ? saved.ruleSize : (saved?.memberIds.length || 1));
  const [allergenType, setAllergenType] = useState(editingCategoryRule ? (saved.allergenType || 'both') : 'both');
  const targetType = editing ? (editingCategoryRule ? (saved.allergenType || 'both') : 'both') : (size === 1 ? allergenType : 'both');
  const typeLabel = targetType === 'both' ? 'Both' : targetType === 'mix' ? 'Mix' : 'No Mix';
  const [selection, setSelection] = useState(editingCategoryRule ? null : (saved?.memberIds || null));
  const [allergenQuery, setAllergenQuery] = useState('');
  const [allergenOffset, setAllergenOffset] = useState(0);
  const [allergens, setAllergens] = useState(null);
  const [eligibleCount, setEligibleCount] = useState(null);
  const [allergenBusy, setAllergenBusy] = useState(false);
  const [allergenError, setAllergenError] = useState('');
  const [allergenRetry, setAllergenRetry] = useState(0);
  const [ruleTarget, setRuleTarget] = useState(() => (editingCategoryRule ? 'category' : 'allergens'));
  const isCategoryRuleMode = editing ? editingCategoryRule : ruleTarget === 'category';
  const [combinationMode, setCombinationMode] = useState('all');
  const mode = editing ? 'exact' : (allCategories || isCategoryRuleMode) ? 'all' : size === 1 ? 'individual' : combinationMode;
  const [localError, setLocalError] = useState('');
  const [history, setHistory] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const historyTrigger = useRef(null);
  const drawerTriggerRef = useRef(null);
  const pendingFocus = useRef(null);
  const wasWorking = useRef(false);
  const deciding = useRef(false);
  const selectionBusy = useRef(false);
  const [selecting, setSelecting] = useState(false);
  const scopeBusy = useRef({});
  const [scopeSelecting, setScopeSelecting] = useState(null);
  function scopeLoading(name, busy) {
    scopeBusy.current[name] = busy;
    setScopeSelecting(Object.keys(scopeBusy.current).find((key) => scopeBusy.current[key]) || null);
  }
  const sequence = useRef(0);
  const allergenController = useRef(null);
  const tariffScope = category?.status === 'active' && dosages.length
    ? allCategories
      ? {
        categoryScope: 'selected', categoryId: null, dosage: null, size, allergenType: targetType, allergenIds: null,
        categoryIds: categories.map((c) => c.id).sort(), dosages: dosages.map((d) => d.id).sort(),
        ...(isCategoryRuleMode ? { categoryRule: true } : {}),
      }
      : isCategoryRuleMode
        ? { categoryId: category.id, dosage, size, allergenType: targetType, allergenIds: null, categoryRule: true }
        : { categoryId: category.id, dosage, size, allergenType: targetType, allergenIds: selection }
    : null;
  const tariff = useCombinationPricing(tariffScope, session.user.id, () => navigate('/admin/pricing-rules'), mode);
  const singleCategoryMapped = !editing && !allCategories
    && Boolean(tariff.currentPage && tariff.page?.categories[0]?.categoryMapped);
  const seeded = useRef(false);
  useEffect(() => {
    if (editing && tariff.currentPage && tariff.page && !tariff.busy && !seeded.current) {
      seeded.current = true;
      tariff.edit(savedRuleKey, tariff.page.items[0]?.latest?.totalMrp ?? saved.totalMrp);
    }
  }, [editing, tariff.page, tariff.busy, savedRuleKey]);
  useEffect(() => {
    if (!category || tariff.attempt) setDrawerOpen(false);
  }, [category, tariff.attempt]);
  const latest = useRef({});
  latest.current = { tariff, category, selection, dosage, size, targetType };
  const guard = () => ({
    ...latest.current.tariff.getGuardState(),
    busy: latest.current.tariff.getGuardState().busy || selectionBusy.current || Object.values(scopeBusy.current).some(Boolean),
  });
  useConfirmedNavigation(guard, 'Discard unsaved pricing rules and leave?');
  useEffect(() => {
    const unload = (event) => {
      const state = guard();
      if (state.dirty || state.busy || state.uncertain) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', unload);
    return () => { sequence.current++; window.removeEventListener('beforeunload', unload); };
  }, []);
  useEffect(() => {
    if (editing || allCategories || isCategoryRuleMode || !category || category.status !== 'active') {
      setAllergens(null); setAllergenBusy(false); return undefined;
    }
    const ctl = new AbortController(); allergenController.current = ctl;
    setAllergenBusy(true); setAllergenError('');
    const timer = setTimeout(() => combinationAllergens(category.id,
      { query: allergenQuery, offset: allergenOffset, limit: 50, size, allergenType: targetType }, ctl.signal)
      .then((value) => {
        if (ctl.signal.aborted) return;
        setAllergens(value);
        if (!allergenQuery.trim()) setEligibleCount(value.total);
      })
      .catch((cause) => { if (!ctl.signal.aborted) setAllergenError(cause.message); })
      .finally(() => { if (!ctl.signal.aborted) setAllergenBusy(false); }), allergenQuery ? 250 : 0);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [editing, allCategories, isCategoryRuleMode, category?.id, category?.status, size, targetType, allergenQuery, allergenOffset, allergenRetry]);
  function changeAllergenView(action) {
    allergenController.current?.abort();
    setAllergenBusy(true); setAllergenError('');
    action();
  }
  async function allowDiscard(message) {
    if (deciding.current || guard().busy || guard().uncertain) return false;
    if (!guard().dirty) return true;
    deciding.current = true;
    try {
      const yes = await confirm(message);
      return yes && !guard().busy && !guard().uncertain;
    } finally { deciding.current = false; }
  }
  async function change(action, trigger) {
    trigger?.focus({ preventScroll: true });
    const seq = ++sequence.current;
    if (!await allowDiscard('Discard unsaved rates and date before changing scope?')) return;
    if (seq !== sequence.current) return;
    pendingFocus.current = trigger;
    action(); setLocalError('');
  }
  async function chooseScope(next, kind) {
    const previous = kind === 'category' ? categories : dosages;
    if (next.map((v) => v.id).sort().join(',') === previous.map((v) => v.id).sort().join(',')) return;
    await change(() => {
      if (kind === 'category') setCategories([...next].sort((a, b) => a.id.localeCompare(b.id)));
      else setDosages([...next].sort((a, b) => DOSAGES.indexOf(a.id) - DOSAGES.indexOf(b.id)));
      if (kind === 'category' || dosages.length !== 1 || next.length !== 1) {
        allergenController.current?.abort();
        setSelection(null); setAllergens(null); setEligibleCount(null);
        setCombinationMode('all');
        setAllergenQuery(''); setAllergenOffset(0);
      }
    }, document.getElementById(kind === 'category' ? 'combination-category' : 'combination-dosage'));
  }
  async function toggleAllergen(id, checked, trigger) {
    trigger?.focus({ preventScroll: true });
    const seq = ++sequence.current;
    if (!await allowDiscard('Discard unsaved rates and date before changing allergens?')) return;
    if (seq !== sequence.current) return;
    pendingFocus.current = trigger;
    const current = latest.current;
    let ids = current.selection;
    if (ids === null) {
      selectionBusy.current = true; setSelecting(true); setLocalError('');
      try {
        ids = [];
        let offset = 0;
        do {
          const page = await combinationAllergens(current.category.id, {
            query: '', offset, limit: 100, size: current.size, allergenType: current.targetType,
          });
          if (seq !== sequence.current) return;
          if (page.total > 500) throw new Error('This category exceeds 500 eligible allergens. Use Clear, then select a smaller subset.');
          ids.push(...page.items.map((m) => m.id)); offset += page.items.length;
          if (offset >= page.total) break;
          if (!page.items.length) throw new Error('Allergen list changed while loading. Retry.');
        } while (true);
        if (new Set(ids).size !== ids.length) throw new Error('Allergen list changed while loading. Retry.');
      } catch (cause) { setLocalError(cause.message); return; }
      finally { selectionBusy.current = false; setSelecting(false); }
    }
    const next = checked ? [...new Set([...ids, id])] : ids.filter((value) => value !== id);
    if (next.length > 500) { setLocalError('Select at most 500 allergens.'); return; }
    setSelection(next.sort()); setLocalError('');
  }
  async function toggleCombination(key, checked, trigger) {
    if (deciding.current || guard().busy || guard().uncertain || tariff.blocked) return;
    if (checked) { tariff.edit(key, ''); return; }
    const identity = tariff.page;
    const value = tariff.draft.edits[key];
    deciding.current = true;
    try {
      if (value?.trim() && !await confirm('Remove this combination and discard its unsaved rate?')) return;
      if (latest.current.tariff.page !== identity || guard().busy || guard().uncertain) return;
      tariff.remove(key); trigger?.focus({ preventScroll: true });
    } finally { deciding.current = false; }
  }
  async function discardAndReload() {
    if (!await allowDiscard('Discard unsaved changes and reload?')) return;
    seeded.current = false;
    tariff.reset(); setLocalError('');
    setAllergenRetry((n) => n + 1);
  }
  function showHistory(key, trigger) {
    historyTrigger.current = trigger;
    setHistory({
      categoryId: category.id, dosage, memberKey: key,
      ruleId: editing && key === savedRuleKey ? saved.id : undefined,
    });
  }
  const disabled = !can.edit || tariff.locked || selecting || Boolean(scopeSelecting);
  useEffect(() => {
    if (wasWorking.current && !disabled) {
      const target = pendingFocus.current;
      const focused = document.activeElement;
      if (target?.isConnected && !target.matches(':disabled')
        && (!focused || focused === document.body || focused.matches(':disabled'))) target.focus({ preventScroll: true });
      pendingFocus.current = null;
    }
    wasWorking.current = disabled;
  }, [disabled]);

  const chosenCount = Object.keys(tariff.draft.edits).length;
  const affectedCount = tariff.attempt?.keys.length
    ?? (!tariff.currentPage ? 0 : mode === 'choose' ? chosenCount : editing ? (tariff.page?.scopeTotal === 1 ? 1 : 0) : tariff.page?.scopeTotal ?? 0);
  const commonMrp = editing ? tariff.draft.edits[savedRuleKey] ?? '' : tariff.draft.copyRate ?? '';
  const scopeReady = Boolean(category?.status === 'active' && dosages.length);
  const canOpenDrawer = Boolean(scopeReady && !tariff.attempt && !selecting && !scopeSelecting && (tariff.page || allergens));
  const scopeTotal = tariff.page?.scopeTotal ?? 0;

  const recoveryActions = <>
    {!tariff.blocked && <button type="button" className="admin-button admin-button--secondary" disabled={disabled}
      data-testid="button-reload-pricing" onClick={tariff.retry}>{tariff.loadError ? 'Retry' : 'Reload'}</button>}
    <button type="button" className="admin-button admin-button--secondary" disabled={disabled}
      data-testid="button-discard-pricing" onClick={discardAndReload}>Discard & reload</button>
  </>;

  const scopeStatusMeta = !scopeReady
    ? 'Select an allergen category and dosage to calculate matching rules.'
    : tariff.busy
      ? 'Calculating matching rules…'
      : tariff.loadError
        ? 'Could not load rules for the selected scope.'
        : isCategoryRuleMode
          ? allCategories
            ? `Category-level rule · ${categories.length} categor${categories.length === 1 ? 'y' : 'ies'} · ${dosages.length} dosage${dosages.length === 1 ? '' : 's'}`
            : `Category-level rule for ${category.name} (${SIZES[size - 1]}${size === 1 ? ` · ${typeLabel}` : ''}).`
          : singleCategoryMapped
            ? `Category-mapped fallback rule for ${category.name}.`
            : allCategories
              ? `${categories.length} categor${categories.length === 1 ? 'y' : 'ies'} · ${dosages.length} dosage${dosages.length === 1 ? '' : 's'}`
              : mode === 'choose'
                ? `Individual pricing · ${chosenCount} combination${chosenCount === 1 ? '' : 's'} selected`
                : selection === null
                  ? (eligibleCount === null ? 'All eligible allergens included' : `All ${eligibleCount} eligible allergens included`)
                  : `${selection.length} allergen${selection.length === 1 ? '' : 's'} selected`;

  return <>
    <div className="admin-page-head pricing-page-head"><div>
      <p className="admin-page-head__eyebrow">Configuration / Pricing / Pricing Rules</p>
      <h1>{editing ? 'Edit Pricing Rule' : 'Add Pricing Rule'}</h1>
    </div><button type="button" className="admin-button admin-button--secondary" disabled={disabled}
      onClick={() => navigate('/admin/pricing-rules')}><ArrowLeft size={16} /> Back to Pricing Rules</button></div>

    <section className="admin-panel pricing-policy-workspace pricing-combination-workspace pricing-rule-entry" aria-label="Pricing rule entry">
      {tariff.loadError && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="pricing-scope-error">
        <p>{tariff.loadError}</p>
        {!tariff.attempt && category?.status === 'active' && <div className="pricing-entry-secondary-actions">{recoveryActions}</div>}
      </div>}

      {editing && <section className="pricing-entry-section" aria-labelledby="pricing-rule-details">
        <div className="pricing-edit-head">
          <div className="pricing-edit-head__main">
            <h2 id="pricing-rule-details">{saved.categoryName} · {saved.dosage}</h2>
            <StatusBadge status={record.status} id={saved.id} />
          </div>
          {can.history && <button type="button" className="admin-button admin-button--secondary pricing-edit-history-btn" disabled={disabled}
            onClick={(e) => showHistory(savedRuleKey, e.currentTarget)}><History size={15} aria-hidden="true" /> Rule history</button>}
        </div>
        {saved.members.length
          ? <ul className="pricing-combination-members" aria-label="Allergens">
            {saved.members.map((m) => <li key={m.id}>{m.name} · {m.mix ? 'Mix' : 'No Mix'}</li>)}
          </ul>
          : <span className="pricing-category-rule-badge">{formatRuleLabel(saved)}</span>}
      </section>}

      <form onSubmit={(e) => {
        e.preventDefault();
        if (can.edit && !deciding.current && !tariff.attempt) void tariff.save();
      }} className="pricing-combination-editor">
        {!editing && <section className="pricing-entry-section" aria-labelledby="pricing-rule-details">
          <div className="pricing-section-head">
            <h2 id="pricing-rule-details">Scope</h2>
          </div>
          <fieldset className="pricing-entry-modes" disabled={tariff.scopeLocked || selecting || Boolean(scopeSelecting)}>
            <legend>Rule target</legend>
            <label>
              <input
                type="radio"
                name="pricing-rule-target"
                data-testid="radio-pricing-target-allergens"
                checked={ruleTarget === 'allergens'}
                onChange={(e) => {
                  void change(() => {
                    allergenController.current?.abort();
                    setRuleTarget('allergens'); setSelection(null); setEligibleCount(null); setCombinationMode('all');
                    setAllergenQuery(''); setAllergenOffset(0); setAllergenError('');
                  }, e.target);
                }}
              />
              Specific allergen combinations
            </label>
            <label>
              <input
                type="radio"
                name="pricing-rule-target"
                data-testid="radio-pricing-target-category"
                checked={ruleTarget === 'category'}
                onChange={(e) => {
                  void change(() => {
                    allergenController.current?.abort();
                    setRuleTarget('category'); setSelection(null); setEligibleCount(null); setCombinationMode('all');
                    setAllergenBusy(false); setAllergenError('');
                  }, e.target);
                }}
              />
              Category-level rule (1 per category &amp; dosage)
            </label>
          </fieldset>
          <div className="pricing-combination-controls">
            <div className="mr-form__field pricing-category-field"><label className="mr-form__label" htmlFor="combination-category">Allergen Category</label>
              <PricingMultiSelect id="combination-category" label="Allergen Category" scopeChoices max={500}
                values={categories} onChange={(next) => chooseScope(next, 'category')} fetchPage={pricingScopeCategories}
                disabled={tariff.scopeLocked || selecting || scopeSelecting === 'dosage'}
                onBusyChange={(busy) => scopeLoading('category', busy)} />
            </div>
            <div className="mr-form__field"><label className="mr-form__label" htmlFor="combination-dosage">Dosage</label>
              <PricingMultiSelect id="combination-dosage" label="Dosage" scopeChoices max={10}
                values={dosages} onChange={(next) => chooseScope(next, 'dosage')} fetchPage={fetchDosages}
                disabled={tariff.scopeLocked || selecting || scopeSelecting === 'category'}
                onBusyChange={(busy) => scopeLoading('dosage', busy)} />
            </div>
            <div className="mr-form__field"><label className="mr-form__label" htmlFor="combination-size">Allergens per rule</label>
              <select id="combination-size" data-testid="select-pricing-rule-size" className="mr-form__control" value={size}
                disabled={tariff.scopeLocked || selecting || Boolean(scopeSelecting)}
                onChange={(e) => {
                  const value = Number(e.target.value); void change(() => {
                    setSize(value); setAllergenType('both'); setSelection(null); setEligibleCount(null); setCombinationMode('all');
                    allergenController.current?.abort(); setAllergenBusy(true); setAllergenQuery(''); setAllergenOffset(0);
                  }, e.target);
                }}>
                {SIZES.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
              </select>
            </div>
            <div className="mr-form__field"><label className="mr-form__label" htmlFor="combination-type">Allergen type</label>
              <select id="combination-type" className="mr-form__control" value={targetType}
                disabled={size !== 1 || tariff.scopeLocked || selecting || Boolean(scopeSelecting)}
                onChange={(e) => {
                  const value = e.target.value; void change(() => {
                    allergenController.current?.abort(); setAllergenType(value); setSelection(null); setEligibleCount(null);
                    setAllergenBusy(true); setAllergenQuery(''); setAllergenOffset(0);
                  }, e.target);
                }}>
                <option value="both">Both</option><option value="mix">Mix</option><option value="no-mix">No Mix</option>
              </select>
            </div>
          </div>

          <div className="pricing-combinations-bar" data-testid="pricing-combinations-bar">
            <div className="pricing-combinations-bar__info">
              <strong className="pricing-combinations-bar__title">
                {scopeReady && tariff.currentPage && tariff.page
                  ? isCategoryRuleMode
                    ? `${scopeTotal} category-level rule${scopeTotal === 1 ? '' : 's'}`
                    : `${scopeTotal} matching combination${scopeTotal === 1 ? '' : 's'}`
                  : isCategoryRuleMode ? 'Category-level rules' : 'Matching combinations'}
              </strong>
              <span className="pricing-combinations-bar__meta">{scopeStatusMeta}</span>
            </div>
            <button
              ref={drawerTriggerRef}
              type="button"
              className="admin-button admin-button--secondary pricing-combinations-trigger"
              data-testid="button-view-combinations"
              disabled={!canOpenDrawer}
              onClick={() => setDrawerOpen(true)}
            >
              <Layers size={15} aria-hidden="true" />
              <span>{isCategoryRuleMode ? 'View rules' : 'View combinations'}</span>
              {scopeReady && tariff.currentPage && tariff.page && (
                <span className="pricing-count-pill" data-testid="button-view-combinations-count">{scopeTotal}</span>
              )}
            </button>
          </div>

          {isCategoryRuleMode && scopeReady && tariff.currentPage && tariff.page && (
            <div className="pricing-category-fallback-note" role="status" data-testid="status-allergen-selection">
              <span className="pricing-category-rule-badge">Category rule</span>
              <p>Saves 1 category-level rule per selected category and dosage ({scopeTotal} rule{scopeTotal === 1 ? '' : 's'}). Exact allergen-specific rules still override this rule when pricing Immunotherapy orders.</p>
            </div>
          )}

          {!isCategoryRuleMode && !allCategories && singleCategoryMapped && <div className="pricing-category-fallback-note" role="status" data-testid="status-allergen-selection">
            <span className="pricing-category-rule-badge">Category rule</span>
            <p>No eligible allergens in {category?.name}. This will save a category-mapped pricing rule used as a fallback for Immunotherapy orders.</p>
          </div>}
        </section>}

        <section className="pricing-entry-section pricing-entry-section--rate" aria-labelledby="pricing-set-price">
          <div className="pricing-section-head">
            <h2 id="pricing-set-price">{editing ? 'New dated rate' : 'Price & Date'}</h2>
            {tariff.busy && <span role="status" className="pricing-loading-inline">{tariff.attempt ? 'Saving…' : 'Loading…'}</span>}
          </div>

          {(tariff.error || localError) && <div className="admin-feedback admin-feedback--error" role="alert">
            {tariff.error && <p>{tariff.error}</p>}
            {localError && <p>{localError}</p>}
            {!tariff.attempt && category?.status === 'active' && <div className="pricing-entry-secondary-actions">{recoveryActions}</div>}
          </div>}

          {tariff.attempt && <div className="pricing-entry-recovery" data-testid="pricing-identical-retry">
            <p role="status">{tariff.busy ? 'Submitting…' : 'Save outcome unknown. Retry the same submission to recover.'}</p>
            <button type="button" data-testid="button-retry-identical-pricing" className="admin-button" disabled={!can.edit || tariff.busy} onClick={tariff.save}>Retry submission</button>
          </div>}

          {tariff.notice && <p role="status" className="admin-feedback">{tariff.notice}</p>}

          <PricingStableRegion className="pricing-generated-region" pending={tariff.busy}>
            <fieldset className={`pricing-preview${scopeReady && tariff.page && !tariff.currentPage ? ' pricing-stale' : ''}`} aria-busy={tariff.busy}>
              <legend className="pricing-sr-only">Pricing rate and date</legend>
              {tariff.page && !tariff.page.scopeTotal && <p className="pricing-rules-note">No eligible rules in this scope.</p>}
              <div className="pricing-combination-batch">
                {mode !== 'choose' ? (
                  <div className="mr-form__field">
                    <label className="mr-form__label" htmlFor="combination-rate">Total MRP (₹)</label>
                    <input id="combination-rate" data-testid="input-pricing-total-mrp" className="mr-form__control" inputMode="decimal" maxLength={15} required
                      value={commonMrp} placeholder="0.00"
                      disabled={disabled || !tariff.currentPage || tariff.blocked} onChange={(e) => editing
                        ? tariff.edit(savedRuleKey, e.target.value) : tariff.rate(e.target.value)} />
                  </div>
                ) : (
                  <div className="pricing-individual-mode-note">
                    <div>
                      <strong>Individual pricing active</strong>
                      <span>{chosenCount} combination{chosenCount === 1 ? '' : 's'} selected with custom rates.</span>
                    </div>
                    <button type="button" className="admin-button admin-button--secondary" disabled={!canOpenDrawer}
                      onClick={() => setDrawerOpen(true)}>Edit rates</button>
                  </div>
                )}
                <div className="mr-form__field">
                  <label className="mr-form__label" htmlFor="combination-effective">Effective from</label>
                  <input id="combination-effective" data-testid="input-pricing-effective-from" className="mr-form__control" type="date" required value={tariff.draft.effectiveFrom}
                    disabled={disabled || !tariff.currentPage || tariff.blocked} onChange={(e) => tariff.date(e.target.value)} />
                </div>
              </div>
              {!editing && !scopeReady && <p className="pricing-rules-note">Select an allergen category and dosage above to enable rate entry.</p>}
            </fieldset>
          </PricingStableRegion>
        </section>

        <div className="pricing-entry-footer" aria-label="Form actions">
          <p className="pricing-target-summary" role="status" data-testid="pricing-save-summary">
            {category ? <>
              <strong>{category.name}</strong> · {dosageLabel} · {SIZES[size - 1]}{size === 1 && !editing ? ` · ${typeLabel}` : ''}
              {isCategoryRuleMode && !editing && <> · Category rule</>}
              {tariff.currentPage && <> · <strong>{affectedCount} rule{affectedCount === 1 ? '' : 's'}</strong></>}
              {tariff.draft.effectiveFrom && <> · From {formatAdminDate(tariff.draft.effectiveFrom, prefs) || tariff.draft.effectiveFrom}</>}
              {mode !== 'choose' && commonMrp.trim() && <> · ₹{commonMrp.trim()}</>}
            </> : 'Select a category and dosage to begin.'}
          </p>
          <div className="pricing-policy-actions">
            <button type="button" data-testid="button-cancel-pricing" className="admin-button admin-button--secondary" disabled={disabled}
              onClick={() => navigate('/admin/pricing-rules')}>Cancel</button>
            {!tariff.attempt && <button type="submit" data-testid="button-save-pricing" className="admin-button"
              disabled={disabled || tariff.blocked || !tariff.page || !affectedCount}>
              {editing ? 'Save pricing rule' : `Save pricing rule${affectedCount === 1 ? '' : 's'}`}
            </button>}
          </div>
        </div>
      </form>
    </section>

    {!editing && (
      <PricingCombinationsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        returnFocusRef={drawerTriggerRef}
        category={category}
        categories={categories}
        dosages={dosages}
        dosageLabel={dosageLabel}
        size={size}
        typeLabel={typeLabel}
        allCategories={allCategories}
        singleCategoryMapped={singleCategoryMapped}
        categoryRuleMode={isCategoryRuleMode}
        mode={mode}
        combinationMode={combinationMode}
        onCombinationModeChange={(value, trigger) => change(() => setCombinationMode(value), trigger)}
        tariff={tariff}
        localError={localError}
        disabled={disabled}
        selecting={selecting}
        allergens={allergens}
        eligibleCount={eligibleCount}
        selection={selection}
        allergenQuery={allergenQuery}
        allergenOffset={allergenOffset}
        allergenBusy={allergenBusy}
        allergenError={allergenError}
        onAllergenQueryChange={(value) => changeAllergenView(() => { setAllergenQuery(value); setAllergenOffset(0); })}
        onAllergenOffsetChange={(offset) => changeAllergenView(() => setAllergenOffset(offset))}
        onAllergenRetry={() => changeAllergenView(() => setAllergenRetry((n) => n + 1))}
        onSelectAllAllergens={(trigger) => change(() => setSelection(null), trigger)}
        onClearAllergens={(trigger) => change(() => setSelection([]), trigger)}
        onToggleAllergen={toggleAllergen}
        onToggleCombination={toggleCombination}
        chosenCount={chosenCount}
        affectedCount={affectedCount}
      />
    )}

    {history && <CombinationPricingHistory {...history} returnFocusRef={historyTrigger} onClose={() => setHistory(null)} />}
  </>;
}
