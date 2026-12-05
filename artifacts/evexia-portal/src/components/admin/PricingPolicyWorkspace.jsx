import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft } from 'lucide-react';
import PricingMultiSelect from './PricingMultiSelect.jsx';
import PricingStableRegion from './PricingStableRegion.jsx';
import useCombinationPricing from './useCombinationPricing.js';
import { useResourceActions } from '../../auth/useMasterActions.js';
import CombinationPricingHistory from './CombinationPricingHistory.jsx';
import { formatAdminDate, useAdminPreferences } from './adminPreferences.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import useConfirmedNavigation from '../../auth/useConfirmedNavigation.js';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import { combinationAllergens, pricingScopeCategories, DOSAGES } from '../../services/serverCombinationPricing.js';
import '../../mr.css';

const SIZES = ['Individual / 1 allergen', '2 allergens', '3 allergens'];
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
  const session = useAdminSession();
  const prefs = useAdminPreferences();
  const confirm = usePlatformConfirm();
  const [categories, setCategories] = useState(() => saved ? [{ id: saved.categoryId, name: saved.categoryName, status: 'active' }] : []);
  const [dosages, setDosages] = useState(() => dosageChoices.filter((d) => d.id === (saved?.dosage || 'PD')));
  const allCategories = !editing && (categories.length > 1 || dosages.length > 1);
  const category = categories.length === 1 ? categories[0] : categories.length
    ? { id: '__selected__', name: `${categories.length} selected categories`, status: 'active' } : null;
  const dosage = dosages[0]?.id;
  const dosageLabel = dosages.map((d) => d.name).join(', ') || 'No dosage selected';
  const [size, setSize] = useState(saved?.memberIds.length || 1);
  const [allergenType, setAllergenType] = useState('both');
  const targetType = size === 1 && !editing ? allergenType : 'both';
  const typeLabel = targetType === 'both' ? 'Mix and No Mix' : targetType === 'mix' ? 'Mix' : 'No Mix';
  const [selection, setSelection] = useState(saved?.memberIds || null);
  const [allergenQuery, setAllergenQuery] = useState('');
  const [allergenOffset, setAllergenOffset] = useState(0);
  const [allergens, setAllergens] = useState(null);
  const [eligibleCount, setEligibleCount] = useState(null);
  const [allergenBusy, setAllergenBusy] = useState(false);
  const [allergenError, setAllergenError] = useState('');
  const [allergenRetry, setAllergenRetry] = useState(0);
  const [combinationMode, setCombinationMode] = useState('all');
  const mode = editing ? 'exact' : allCategories ? 'all' : size === 1 ? 'individual' : combinationMode;
  const [localError, setLocalError] = useState('');
  const [history, setHistory] = useState(null);
  const historyTrigger = useRef(null);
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
  const tariff = useCombinationPricing(category?.status === 'active' && dosages.length
     ? allCategories ? { categoryScope: 'selected', categoryId: null, dosage: null, size, allergenType: targetType, allergenIds: null,
      categoryIds: categories.map((c) => c.id).sort(), dosages: dosages.map((d) => d.id).sort() }
       : { categoryId: category.id, dosage, size, allergenType: targetType, allergenIds: selection } : null, session.user.id,
  () => navigate('/admin/pricing-rules'), mode);
  const seeded = useRef(false);
  useEffect(() => {
    if (editing && tariff.currentPage && tariff.page && !tariff.busy && !seeded.current) {
      seeded.current = true;
      tariff.edit(saved.memberIds.join(','), tariff.page.items[0]?.latest?.totalMrp ?? saved.totalMrp);
    }
  }, [editing, tariff.page, tariff.busy]);
  const latest = useRef({});
   latest.current = { tariff, category, selection, dosage, size, targetType };
  const guard = () => ({ ...latest.current.tariff.getGuardState(),
    busy: latest.current.tariff.getGuardState().busy || selectionBusy.current || Object.values(scopeBusy.current).some(Boolean) });
  useConfirmedNavigation(guard, 'Discard unsaved combination rates and leave Pricing Rules?');
  useEffect(() => {
    const unload = (event) => {
      const state = guard();
      if (state.dirty || state.busy || state.uncertain) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', unload);
    return () => { sequence.current++; window.removeEventListener('beforeunload', unload); };
  }, []);
  useEffect(() => {
    if (editing || allCategories || !category || category.status !== 'active') { setAllergens(null); setAllergenBusy(false); return undefined; }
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
   }, [editing, allCategories, category?.id, category?.status, size, targetType, allergenQuery, allergenOffset, allergenRetry]);
  function changeAllergenView(action) {
    // Isolate stale responses immediately, including during the debounce window.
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
    if (!await allowDiscard('Discard unsaved rates and date before changing this pricing scope?')) return;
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
      // A single-dosage change keeps the existing category subset and mode,
      // as before. Entering/leaving bulk scope requires fresh full eligibility.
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
    if (!await allowDiscard('Discard unsaved rates and date before changing the allergen subset?')) return;
    if (seq !== sequence.current) return;
    pendingFocus.current = trigger;
    const current = latest.current;
    let ids = current.selection;
    if (ids === null) {
      // A deliberate deselection from All must collect the complete bounded
      // category, never treat the visible/search-matching page as the selection.
      selectionBusy.current = true; setSelecting(true); setLocalError('');
      try {
        ids = [];
        let offset = 0;
        do {
        const page = await combinationAllergens(current.category.id, { query: '', offset, limit: 100,
          size: current.size, allergenType: current.targetType });
          if (seq !== sequence.current) return;
          if (page.total > 500) throw new Error('This category exceeds 500 eligible allergens. Use Clear, then select a smaller subset from the paged list.');
          ids.push(...page.items.map((m) => m.id)); offset += page.items.length;
          if (offset >= page.total) break;
          if (!page.items.length) throw new Error('Allergen selection changed while loading. Retry choices; no selection was changed.');
        } while (true);
        if (new Set(ids).size !== ids.length) throw new Error('Allergen pages changed while loading. Retry; no selection was changed.');
      } catch (cause) { setLocalError(cause.message); return; }
      finally { selectionBusy.current = false; setSelecting(false); }
    }
    const next = checked ? [...new Set([...ids, id])] : ids.filter((value) => value !== id);
    if (next.length > 500) { setLocalError('Select at most 500 allergens in one explicit subset.'); return; }
    setSelection(next.sort()); setLocalError('');
  }
  async function toggleCombination(key, checked, trigger) {
    if (deciding.current || guard().busy || guard().uncertain || tariff.blocked) return;
    if (checked) { tariff.edit(key, ''); return; }
    const identity = tariff.page;
    const value = tariff.draft.edits[key];
    deciding.current = true;
    try {
      if (value?.trim() && !await confirm('Remove this combination and discard its unsaved rate? Other chosen combinations and the shared date will be kept.')) return;
      if (latest.current.tariff.page !== identity || guard().busy || guard().uncertain) return;
      tariff.remove(key); trigger?.focus({ preventScroll: true });
    } finally { deciding.current = false; }
  }
  async function discardAndReload() {
    if (!await allowDiscard('Discard every unsaved rate, chosen combination and date, then load current master eligibility and saved rates?')) return;
    seeded.current = false;
    tariff.reset(); setLocalError('');
    setAllergenRetry((n) => n + 1);
  }
  function showHistory(key, trigger) {
    historyTrigger.current = trigger;
    setHistory({ categoryId: category.id, dosage, memberKey: key,
      ruleId: editing && key === saved.memberIds.join(',') ? saved.id : undefined });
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
  const commonMrp = editing ? tariff.draft.edits[saved.memberIds.join(',')] ?? '' : tariff.draft.copyRate ?? '';
  const recoveryActions = <>
    {!tariff.blocked && <button type="button" className="admin-button admin-button--secondary" disabled={disabled}
      data-testid="button-reload-pricing" onClick={tariff.retry}>{tariff.loadError
        ? 'Retry scope loading; keep draft' : 'Reload saved rates; keep draft'}</button>}
    <button type="button" className="admin-button admin-button--secondary" disabled={disabled}
      data-testid="button-discard-pricing" onClick={discardAndReload}>Discard draft and reload masters</button>
  </>;
  return <>
    <div className="admin-page-head pricing-page-head"><div>
      <p className="admin-page-head__eyebrow">Configuration / Pricing / Pricing Rules</p><h1>{editing ? 'Edit Pricing Rule' : 'Add Pricing Rule'}</h1>
    </div><button type="button" className="admin-button admin-button--secondary" disabled={disabled}
      onClick={() => navigate('/admin/pricing-rules')}><ArrowLeft size={16} /> Back to Pricing Rules</button></div>
    <section className="admin-panel pricing-policy-workspace pricing-combination-workspace pricing-rule-entry" aria-label="Pricing rule entry">
      <section className="pricing-entry-section" aria-labelledby="pricing-rule-details">
      <h2 id="pricing-rule-details">{editing ? 'Exact saved rule' : <><span className="pricing-step-num" aria-hidden="true">1</span>Choose scope</>}</h2>
      {editing && <p>This rule is {record.status}. Saving a rate does not change its status. Category, dosage and exact membership cannot be changed here.
        Ineligible master records remain history-only until their eligibility is resolved separately.</p>}
      {editing && <ul className="pricing-combination-members" aria-label="Exact saved allergen membership">
        {saved.members.map((m) => <li key={m.id}>{m.name} · {m.mix ? 'Mix' : 'No Mix'}</li>)}
      </ul>}
      <div className="pricing-combination-controls">
        <div className="mr-form__field pricing-category-field"><label className="mr-form__label" htmlFor="combination-category">Allergen Category</label>
          <PricingMultiSelect id="combination-category" label="Allergen Category" scopeChoices max={500}
            values={categories} onChange={(next) => chooseScope(next, 'category')} fetchPage={pricingScopeCategories}
            disabled={tariff.scopeLocked || selecting || editing || scopeSelecting === 'dosage'} disabledPlaceholder={editing ? saved.categoryName : undefined}
            onBusyChange={(busy) => scopeLoading('category', busy)} />
        </div>
        <div className="mr-form__field"><label className="mr-form__label" htmlFor="combination-dosage">Dosage</label>
          <PricingMultiSelect id="combination-dosage" label="Dosage" scopeChoices max={10}
            values={dosages} onChange={(next) => chooseScope(next, 'dosage')} fetchPage={fetchDosages}
            disabled={tariff.scopeLocked || selecting || editing || scopeSelecting === 'category'} disabledPlaceholder={editing ? saved.dosage : undefined}
            onBusyChange={(busy) => scopeLoading('dosage', busy)} /></div>
        <div className="mr-form__field"><label className="mr-form__label" htmlFor="combination-size">Allergens per rule</label>
          <select id="combination-size" data-testid="select-pricing-rule-size" className="mr-form__control" value={size} disabled={tariff.scopeLocked || selecting || Boolean(scopeSelecting) || editing}
            onChange={(e) => { const value = Number(e.target.value); void change(() => {
              setSize(value); setAllergenType('both'); setSelection(null); setEligibleCount(null);
              allergenController.current?.abort(); setAllergenBusy(true); setAllergenQuery(''); setAllergenOffset(0);
            }, e.target); }}>
            {SIZES.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}</select></div>
        {!editing && <div className="mr-form__field"><label className="mr-form__label" htmlFor="combination-type">Allergen type</label>
          <select id="combination-type" className="mr-form__control" value={targetType}
            disabled={size !== 1 || tariff.scopeLocked || selecting || Boolean(scopeSelecting)}
            aria-describedby="pricing-type-help" onChange={(e) => { const value = e.target.value; void change(() => {
              allergenController.current?.abort(); setAllergenType(value); setSelection(null); setEligibleCount(null);
              setAllergenBusy(true); setAllergenQuery(''); setAllergenOffset(0);
            }, e.target); }}>
            <option value="both">Both</option><option value="mix">Mix</option><option value="no-mix">No Mix</option>
          </select><small id="pricing-type-help">{size === 1
            ? 'Both applies one rate to Mix and No Mix. Save separately to price each type.'
            : 'Pairs and triples use Mix allergens only.'}</small></div>}
      </div>
      </section>
       {tariff.loadError && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="pricing-scope-error">
        <p>{tariff.loadError}</p>
        {!tariff.attempt && category?.status === 'active' && <div className="pricing-entry-secondary-actions">{recoveryActions}</div>}
      </div>}
      {!editing && <section className="pricing-entry-section" aria-labelledby="pricing-select-allergens">
      <PricingStableRegion pending={tariff.busy || allergenBusy}>
      <h2 id="pricing-select-allergens"><span className="pricing-step-num" aria-hidden="true">2</span>{allCategories ? 'Review catalogue scope' : 'Select allergens'}</h2>
      {!category && <p role="status">Select a category to view allergens.</p>}
      {category && category.status !== 'active' && <p role="status">This category is history-only. Choose an active category to add pricing rules.</p>}
      {allCategories && <>
        <p>{categories.length} categories · {dosages.length} dosages ·{' '}
          {size === 1 ? `${typeLabel} individual allergens` : 'Category-local Mix combinations'}</p>
         {tariff.page && <div className="pricing-all-category-review" aria-label="Complete category scope" aria-busy={tariff.busy}>
           {!tariff.currentPage && <p role="status">Previous scope preview — not current and cannot be saved. Waiting for current scope.</p>}
           <div inert={!tariff.currentPage ? true : undefined} className={!tariff.currentPage ? 'pricing-stale' : undefined}>
          <p role={tariff.currentPage ? 'status' : undefined}><strong>{tariff.page.categories.filter((c) => !c.skipped).length} categories with rules ·{' '}
            {tariff.page.categories.filter((c) => c.skipped).length} skipped · {tariff.page.scopeTotal} total rules</strong></p>
          <ul className="pricing-category-scope-list">{tariff.page.categories.map((c) => <li key={c.categoryId}>
            <strong>{c.categoryName}</strong><span>{c.eligibleMembers} eligible {tariff.page.size === 1 ? `${tariff.page.allergenType === 'both' ? 'Mix and No Mix' : tariff.page.allergenType === 'mix' ? 'Mix' : 'No Mix'} individual allergens` : 'Mix allergens'} ·{' '}
              {c.skipped ? size === 1 ? 'Skipped: no eligible individual allergens'
                : `Skipped: fewer than ${tariff.page.size} eligible Mix allergens` : `${c.ruleCount} total rules in this preview`}</span>
          </li>)}</ul>
          {!tariff.page.categories.length && <p>No active saved categories. This empty scope cannot be saved.</p>}
        </div></div>}
      </>}
      {category?.status === 'active' && !allCategories && <fieldset className="pricing-combination-allergens" disabled={disabled} aria-busy={allergenBusy}>
        <legend className="pricing-sr-only">Eligible allergens</legend>
        <p className="pricing-selection-summary" role="status" data-testid="status-allergen-selection">
          <strong>{selection === null ? eligibleCount === null ? 'All eligible allergens selected (default)' : `${eligibleCount} allergens selected · all eligible (default)` : `${selection.length} allergens selected across all pages`}</strong>
        </p>
        <p id="pricing-allergen-search-help" className="pricing-sr-only">Search keeps your selection. Select all includes all eligible allergens.
          {size > 1 ? ' Only Mix allergens can form combinations.' : ` Target: ${typeLabel}. Each selected allergen gets its own rule.`}</p>
        <div className="pricing-policy-controls">
          <label className="admin-search"><span className="pricing-sr-only">Search category allergens</span>
            <input type="search" data-testid="input-pricing-allergen-search" value={allergenQuery} maxLength={100} placeholder="Search allergens…" aria-describedby="pricing-allergen-search-help"
              onChange={(e) => changeAllergenView(() => { setAllergenQuery(e.target.value); setAllergenOffset(0); })} /></label>
          <button type="button" data-testid="button-select-all-pricing-allergens" className="admin-button admin-button--secondary" disabled={selection === null}
            onClick={(e) => change(() => setSelection(null), e.currentTarget)}>Select all</button>
          <button type="button" data-testid="button-clear-pricing-allergens" className="admin-button admin-button--secondary" disabled={selection?.length === 0}
            onClick={(e) => change(() => setSelection([]), e.currentTarget)}>Clear</button>
        </div>
        <div className="pricing-allergen-results">
        <p className="pricing-loading-status" role="status">{allergenBusy ? 'Loading saved allergens; previous choices below are unavailable.' : ''}</p>
        {allergenError ? <div role="alert"><p>{allergenError}</p><button type="button" className="admin-button"
            onClick={() => changeAllergenView(() => setAllergenRetry((n) => n + 1))}>Retry allergen choices</button></div>
          : <div inert={allergenBusy ? true : undefined} className={allergenBusy ? 'pricing-stale' : undefined}><div className="pricing-combination-choices">{allergens?.items.map((m) => <label key={m.id}>
            <input type="checkbox" data-testid={`checkbox-pricing-allergen-${m.id}`} checked={selection === null || selection.includes(m.id)}
              onChange={(e) => toggleAllergen(m.id, e.target.checked, e.target)} />
            <span>{m.name}</span><small>{m.mix ? 'Mix' : 'No Mix'}</small></label>)}</div>
            {!allergenBusy && !allergens?.items.length && <p>No matching eligible allergens.</p>}
            {allergenQuery && <p role="status">{allergens?.total ?? 0} matching allergens.</p>}
            {(allergens?.total > 50 || allergenOffset > 0) && <div className="admin-pagination"><span>Page {Math.floor(allergenOffset / 50) + 1} · {allergens?.total ?? 0} matching allergens</span>
              <button type="button" className="admin-button admin-button--secondary" disabled={!allergenOffset}
                onClick={() => changeAllergenView(() => setAllergenOffset((n) => Math.max(0, n - 50)))}>Previous allergens</button>
              <button type="button" className="admin-button admin-button--secondary" disabled={!allergens || allergenOffset + 50 >= allergens.total}
                onClick={() => changeAllergenView(() => setAllergenOffset((n) => n + 50))}>Next allergens</button></div>}</div>}
        </div>
      </fieldset>}
      </PricingStableRegion>
      </section>}
      <form onSubmit={(e) => { e.preventDefault(); if (can.edit && !deciding.current && !tariff.attempt) void tariff.save(); }} className="pricing-combination-editor">
      <section className="pricing-entry-section" aria-labelledby="pricing-set-price">
      <h2 id="pricing-set-price">{editing ? 'Append a dated price' : <><span className="pricing-step-num" aria-hidden="true">3</span>Set price and date</>}</h2>
      <p id="pricing-mrp-help" className="pricing-step-hint">{allCategories && size === 1 ? 'MRP per individual allergen.' : 'Total MRP per combination.'} Zero is allowed.</p>
      {!tariff.page && !tariff.busy && !tariff.attempt && <p className="pricing-entry-placeholder">
        {!category || !dosages.length ? 'Choose a category and dosage above to continue.' : 'Price fields appear once the selected pricing scope loads.'}
      </p>}
      {!editing && !allCategories && size > 1 && category?.status === 'active' && <fieldset className="pricing-entry-modes" disabled={disabled || tariff.blocked}>
        <legend>Pricing mode</legend>
        {['all', 'choose'].map((value) => <label key={value}><input type="radio" name="pricing-entry-mode" data-testid={`radio-pricing-mode-${value}`}
          checked={combinationMode === value} onChange={(e) => change(() => setCombinationMode(value), e.target)} />
          {value === 'all' ? 'Same price for all combinations' : 'Set prices individually'}</label>)}
      </fieldset>}
       <p role="status" className="pricing-loading-status">{tariff.busy ? tariff.attempt ? 'Saving the frozen pricing submission…' : 'Loading eligible pricing scope and saved rates…' : !tariff.currentPage && tariff.page ? 'Previous scope preview — unavailable for editing or saving.' : ''}</p>
      {(tariff.error || localError) && <div className="admin-feedback admin-feedback--error" role="alert">
        {tariff.error && <p>{tariff.error}</p>}
        {localError && <p>{localError}</p>}
        {!tariff.attempt && category?.status === 'active' && <div className="pricing-entry-secondary-actions">{recoveryActions}</div>}
      </div>}
      {tariff.attempt && <div className="pricing-entry-recovery" data-testid="pricing-identical-retry">
        <p role="status">{tariff.busy ? 'Submitting the frozen pricing rules…' : 'Resolve this submission before editing or leaving. Retry sends exactly the original submission.'}</p>
        <button type="button" data-testid="button-retry-identical-pricing" className="admin-button" disabled={!can.edit || tariff.busy} onClick={tariff.save}>Retry same submission</button>
      </div>}
      {tariff.notice && <p role="status" className="admin-feedback">{tariff.notice}</p>}
       <PricingStableRegion className="pricing-generated-region" pending={tariff.busy}>
       {tariff.page && <fieldset className={`pricing-preview${!tariff.currentPage ? ' pricing-stale' : ''}`}
         aria-busy={tariff.busy}>
         <legend className="pricing-sr-only">{tariff.currentPage ? 'Current pricing targets' : 'Previous pricing preview, not current'}</legend>
        {!tariff.page.scopeTotal && <p>No eligible targets in this scope. {allCategories
           ? size === 1 ? `No eligible ${typeLabel} individual allergens in active saved categories. Nothing can be saved.`
            : `No category has at least ${size} eligible Mix allergens. Nothing can be saved.`
          : size > 1
          ? `Select at least ${size} eligible Mix allergens, or choose 1 allergen per rule.`
          : 'Select at least one eligible allergen.'}</p>}
        <div className="pricing-combination-batch">
          {mode !== 'choose' && <div className="mr-form__field"><label className="mr-form__label" htmlFor="combination-rate">{allCategories && size === 1 ? 'Base MRP per individual allergen (₹)' : 'Total MRP (₹)'}</label>
            <input id="combination-rate" data-testid="input-pricing-total-mrp" className="mr-form__control" inputMode="decimal" maxLength={15} required
              value={commonMrp} aria-describedby="pricing-mrp-help"
              disabled={disabled || !tariff.currentPage || tariff.blocked} onChange={(e) => editing
                ? tariff.edit(saved.memberIds.join(','), e.target.value) : tariff.rate(e.target.value)} /></div>}
          <div className="mr-form__field"><label className="mr-form__label" htmlFor="combination-effective">Effective from</label>
            <input id="combination-effective" data-testid="input-pricing-effective-from" className="mr-form__control" type="date" required value={tariff.draft.effectiveFrom}
              aria-describedby="pricing-date-help" disabled={disabled || !tariff.currentPage || tariff.blocked} onChange={(e) => tariff.date(e.target.value)} /></div>
        </div>
        <p id="pricing-date-help" className="pricing-rules-note">{editing ? 'Use a new date for this rule. ' : 'One date for every rule in this save. '}
          Prices are appended; an already-used date is rejected, never overwritten.</p>
        {(mode === 'choose' || allCategories) && <>
        <p id="pricing-combination-search-help" role="status" data-testid="status-combination-selection">{allCategories
          ? <strong>Review only: every one of the {tariff.page.scopeTotal} rules will receive the common MRP, regardless of search or page.</strong>
          : <><strong>{chosenCount} combinations checked across all pages.</strong> Enter a price for each. Search only changes the choices shown.</>}</p>
        <label className="admin-search pricing-combination-search"><span className="pricing-sr-only">{allCategories ? size === 1 ? 'Search categories or individual allergens' : 'Search categories or combinations' : 'Search combinations'}</span>
          <input type="search" data-testid="input-pricing-combination-search" value={tariff.view.query} maxLength={100} placeholder={allCategories ? size === 1 ? 'Search category or allergen names…' : 'Search category or combination names…' : 'Search combination names…'} aria-describedby="pricing-combination-search-help"
            disabled={Boolean(tariff.attempt) || selecting || tariff.blocked}
            onChange={(e) => tariff.changeView({ query: e.target.value, offset: 0 })} /></label>
        <div className="pricing-chosen-list" aria-label={allCategories ? size === 1 ? 'Review individual allergen prices' : 'Review combination prices' : 'Choose combination rates'} aria-busy={tariff.busy}>
          {tariff.page.items.map((row) => {
            const chosen = Object.hasOwn(tariff.draft.edits, row.key);
            const name = row.members.map((m) => m.name).join(' + ');
            return <div key={row.key} className="pricing-chosen-row">
              {allCategories ? <div className="pricing-chosen-members"><span><strong>{row.categoryName}</strong> · {row.dosage} · {name}{size === 1 && <> · {row.members[0].mix ? 'Mix' : 'No Mix'}</>}</span></div>
                : <label className="pricing-chosen-members"><input type="checkbox" data-testid={`checkbox-pricing-combination-${row.key}`} checked={chosen} disabled={disabled || !tariff.currentPage || tariff.blocked}
                  onChange={(e) => toggleCombination(row.key, e.target.checked, e.target)} /><span>{name}</span></label>}
              {chosen && <label className="pricing-chosen-rate"><span>Total MRP (₹)<span className="pricing-sr-only"> for {name}</span></span>
                <input data-testid={`input-pricing-combination-mrp-${row.key}`} className="mr-form__control" inputMode="decimal" maxLength={15} required={chosen}
                  disabled={!chosen || disabled || !tariff.currentPage || tariff.blocked} value={tariff.draft.edits[row.key] ?? ''}
                  aria-describedby="pricing-mrp-help" placeholder="Enter total MRP" onChange={(e) => tariff.edit(row.key, e.target.value)} /></label>}
            </div>;
          })}
          {!tariff.busy && !tariff.page.items.length && <p>No matching eligible {size === 1 ? 'individual allergens' : 'combinations'}. {allCategories
            ? 'Try another search; the complete save scope above is unchanged.' : 'Try another search or select more Mix allergens.'}</p>}
        </div>
        <p className="pricing-rules-note">{tariff.page.total} matching / {tariff.page.scopeTotal} eligible targets in this {tariff.currentPage ? 'current' : 'previous'} preview.</p>
        <div className="admin-panel__foot admin-pagination">
          <span>Page {Math.floor(tariff.view.offset / tariff.view.limit) + 1}</span>
          <label>Rows per page <select value={tariff.view.limit} disabled={tariff.scopeLocked || selecting || tariff.blocked}
            onChange={(e) => tariff.changeView({ limit: Number(e.target.value), offset: 0 })}>
            {[10, 25, 50, 100].map((n) => <option key={n}>{n}</option>)}</select></label>
          <button type="button" className="admin-button admin-button--secondary" disabled={disabled || tariff.blocked || !tariff.view.offset}
            onClick={() => tariff.changeView({ offset: Math.max(0, tariff.view.offset - tariff.view.limit) })}>Previous</button>
          <button type="button" className="admin-button admin-button--secondary" disabled={disabled || tariff.blocked || tariff.view.offset + tariff.view.limit >= tariff.page.total}
            onClick={() => tariff.changeView({ offset: tariff.view.offset + tariff.view.limit })}>Next</button>
        </div></>}
      </fieldset>}
      </PricingStableRegion>
      </section>
      <div className="pricing-entry-footer" aria-label="Review and save">
        {tariff.dirty && <p className="pricing-rules-note" role="status">Unsaved changes</p>}
        <p className="pricing-target-summary" role="status" data-testid="pricing-save-summary">
          {category ? <>{category.name} · {dosageLabel} · {SIZES[size - 1]} per rule · {size === 1 && !editing ? typeLabel : 'fixed master membership'}.{' '}
            {tariff.attempt ? <strong>{affectedCount} pricing rule{affectedCount === 1 ? '' : 's'} in the frozen submission; {tariff.busy ? 'awaiting result' : 'outcome unknown'}.</strong>
              : tariff.currentPage ? <strong>{affectedCount} pricing rule{affectedCount === 1 ? '' : 's'} {tariff.blocked ? 'selected; reload required before saving' : editing ? 'will receive a new dated price' : 'will be saved'}.</strong>
                : mode === 'choose' ? `${chosenCount} checked combinations retained; eligible rule count unavailable until choices load.`
                  : 'Rule count unavailable until eligible choices load.'}{' '}
            Effective from: {tariff.draft.effectiveFrom ? formatAdminDate(tariff.draft.effectiveFrom, prefs) || tariff.draft.effectiveFrom : 'not entered'}.
            {mode !== 'choose' && <> {allCategories && size === 1 ? 'Base MRP (₹)' : 'Total MRP (₹)'}: {commonMrp.trim() || 'not entered'}{!editing && ' for each rule'}.</>}
            {allCategories && <> Applies only to the selected categories and dosages.</>}
          </> : 'Select a category to prepare pricing rules.'}
        </p>
        <div className="pricing-policy-actions"><button type="button" data-testid="button-cancel-pricing" className="admin-button admin-button--secondary" disabled={disabled}
          onClick={() => navigate('/admin/pricing-rules')}>Cancel</button>
          {!tariff.attempt && <button type="submit" data-testid="button-save-pricing" className="admin-button"
            disabled={disabled || tariff.blocked || !tariff.page || !affectedCount}>Save pricing rule{affectedCount === 1 ? '' : 's'}</button>}
        </div>
      </div>
      </form>
      {category && <details className="pricing-entry-more">
        <summary data-testid="toggle-pricing-more-options">More options</summary>
        <div className="pricing-entry-secondary-actions">
          {!tariff.attempt && !(tariff.error || localError) && category.status === 'active' && recoveryActions}
          {can.history && editing && <button type="button" className="admin-button admin-button--secondary" disabled={disabled}
            onClick={(e) => showHistory(saved.memberIds.join(','), e.currentTarget)}>Review this rule’s history</button>}
          {can.history && !allCategories && <button type="button" className="admin-button admin-button--secondary" disabled={disabled}
            onClick={(e) => showHistory('', e.currentTarget)}>Review saved {dosage} rules</button>}
        </div>
        {can.history && !editing && mode === 'choose' && tariff.page && <details className="pricing-count-history">
          <summary>History for combinations on this page</summary>
          <ul className="pricing-entry-history-list">{tariff.page.items.map((row) => <li key={row.key}>
            <button type="button" className="admin-button admin-button--secondary" disabled={disabled}
              onClick={(e) => showHistory(row.key, e.currentTarget)}>History: {row.members.map((m) => m.name).join(' + ')}</button>
          </li>)}</ul>
        </details>}
      </details>}
    </section>
    {history && <CombinationPricingHistory {...history} returnFocusRef={historyTrigger} onClose={() => setHistory(null)} />}
  </>;
}
