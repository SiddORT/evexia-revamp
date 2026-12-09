import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, Check } from 'lucide-react';
import PricingMultiSelect from './PricingMultiSelect.jsx';
import PricingStableRegion from './PricingStableRegion.jsx';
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
  const [step, setStep] = useState(1);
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
  const tariffScope = category?.status === 'active' && dosages.length
    ? allCategories
      ? {
        categoryScope: 'selected', categoryId: null, dosage: null, size, allergenType: targetType, allergenIds: null,
        categoryIds: categories.map((c) => c.id).sort(), dosages: dosages.map((d) => d.id).sort(),
      }
      : editingCategoryRule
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
    if (editing || allCategories || !category || category.status !== 'active') {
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
  }, [editing, allCategories, category?.id, category?.status, size, targetType, allergenQuery, allergenOffset, allergenRetry]);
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
  const canProceedStep1 = Boolean(category?.status === 'active' && dosages.length && !selecting && !scopeSelecting);
  const canProceedStep2 = Boolean(canProceedStep1 && tariff.currentPage && !tariff.busy && !tariff.loadError && !tariff.blocked && (tariff.page?.scopeTotal ?? 0) > 0);
  const wizardSteps = [
    { num: 1, label: 'Scope' },
    { num: 2, label: allCategories ? 'Scope Review' : 'Allergens' },
    { num: 3, label: 'Price & Date' },
  ];
  function goToStep(target) {
    if (tariff.attempt || selecting || scopeSelecting) return;
    if (target === 1) setStep(1);
    else if (target === 2 && canProceedStep1) setStep(2);
    else if (target === 3 && canProceedStep2) setStep(3);
  }

  const recoveryActions = <>
    {!tariff.blocked && <button type="button" className="admin-button admin-button--secondary" disabled={disabled}
      data-testid="button-reload-pricing" onClick={tariff.retry}>{tariff.loadError ? 'Retry' : 'Reload'}</button>}
    <button type="button" className="admin-button admin-button--secondary" disabled={disabled}
      data-testid="button-discard-pricing" onClick={discardAndReload}>Discard & reload</button>
  </>;

  const priceAndDateSection = <section className="pricing-entry-section" aria-labelledby="pricing-set-price">
    <h2 id="pricing-set-price">{editing ? 'New dated rate' : 'Price & Date'}</h2>
    {!editing && !allCategories && !singleCategoryMapped && size > 1 && category?.status === 'active' && <fieldset className="pricing-entry-modes" disabled={disabled || tariff.blocked}>
      <legend>Pricing mode</legend>
      {['all', 'choose'].map((value) => <label key={value}><input type="radio" name="pricing-entry-mode" data-testid={`radio-pricing-mode-${value}`}
        checked={combinationMode === value} onChange={(e) => change(() => setCombinationMode(value), e.target)} />
        {value === 'all' ? 'Same price for all' : 'Set prices individually'}</label>)}
    </fieldset>}
    <p role="status" className="pricing-loading-status">{tariff.busy ? (tariff.attempt ? 'Saving…' : 'Loading…') : ''}</p>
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
      {tariff.page && <fieldset className={`pricing-preview${!tariff.currentPage ? ' pricing-stale' : ''}`} aria-busy={tariff.busy}>
        <legend className="pricing-sr-only">Pricing rate and date</legend>
        {!tariff.page.scopeTotal && <p className="pricing-rules-note">No eligible rules in this scope.</p>}
        <div className="pricing-combination-batch">
          {mode !== 'choose' && <div className="mr-form__field"><label className="mr-form__label" htmlFor="combination-rate">Total MRP (₹)</label>
            <input id="combination-rate" data-testid="input-pricing-total-mrp" className="mr-form__control" inputMode="decimal" maxLength={15} required
              value={commonMrp} placeholder="0.00"
              disabled={disabled || !tariff.currentPage || tariff.blocked} onChange={(e) => editing
                ? tariff.edit(savedRuleKey, e.target.value) : tariff.rate(e.target.value)} /></div>}
          <div className="mr-form__field"><label className="mr-form__label" htmlFor="combination-effective">Effective from</label>
            <input id="combination-effective" data-testid="input-pricing-effective-from" className="mr-form__control" type="date" required value={tariff.draft.effectiveFrom}
              disabled={disabled || !tariff.currentPage || tariff.blocked} onChange={(e) => tariff.date(e.target.value)} /></div>
        </div>
        {(mode === 'choose' || allCategories) && <>
          <p id="pricing-combination-search-help" role="status" className="pricing-rules-note" data-testid="status-combination-selection">{allCategories
            ? `${tariff.page.scopeTotal} rule${tariff.page.scopeTotal === 1 ? '' : 's'} will receive this MRP.`
            : `${chosenCount} combination${chosenCount === 1 ? '' : 's'} selected.`}</p>
          <label className="admin-search pricing-combination-search"><span className="pricing-sr-only">Search rules</span>
            <input type="search" data-testid="input-pricing-combination-search" value={tariff.view.query} maxLength={100}
              placeholder={allCategories ? 'Search category or allergen…' : 'Search combinations…'} aria-describedby="pricing-combination-search-help"
              disabled={Boolean(tariff.attempt) || selecting || tariff.blocked}
              onChange={(e) => tariff.changeView({ query: e.target.value, offset: 0 })} /></label>
          <div className="pricing-chosen-list" aria-label="Pricing rules preview" aria-busy={tariff.busy}>
            {tariff.page.items.map((row) => {
              const chosen = Object.hasOwn(tariff.draft.edits, row.key);
              const isCatRow = !row.members.length;
              const name = isCatRow ? 'Category rule' : row.members.map((m) => m.name).join(' + ');
              return <div key={row.key} className="pricing-chosen-row">
                {allCategories ? <div className="pricing-chosen-members">
                  <span><strong>{row.categoryName}</strong> · {row.dosage} · {isCatRow ? <span className="pricing-category-rule-badge">Category rule</span> : name}{!isCatRow && size === 1 && <> · {row.members[0].mix ? 'Mix' : 'No Mix'}</>}</span>
                </div>
                  : <label className="pricing-chosen-members"><input type="checkbox" data-testid={`checkbox-pricing-combination-${row.key}`} checked={chosen} disabled={disabled || !tariff.currentPage || tariff.blocked}
                    onChange={(e) => toggleCombination(row.key, e.target.checked, e.target)} /><span>{name}</span></label>}
                {chosen && <label className="pricing-chosen-rate"><span>MRP (₹)<span className="pricing-sr-only"> for {name}</span></span>
                  <input data-testid={`input-pricing-combination-mrp-${row.key}`} className="mr-form__control" inputMode="decimal" maxLength={15} required={chosen}
                    disabled={!chosen || disabled || !tariff.currentPage || tariff.blocked} value={tariff.draft.edits[row.key] ?? ''}
                    placeholder="0.00" onChange={(e) => tariff.edit(row.key, e.target.value)} /></label>}
              </div>;
            })}
            {!tariff.busy && !tariff.page.items.length && <p className="pricing-rules-note">No matching rules.</p>}
          </div>
          <div className="admin-panel__foot admin-pagination">
            <span>Page {Math.floor(tariff.view.offset / tariff.view.limit) + 1} · {tariff.page.total} of {tariff.page.scopeTotal}</span>
            <label>Rows <select value={tariff.view.limit} disabled={tariff.scopeLocked || selecting || tariff.blocked}
              onChange={(e) => tariff.changeView({ limit: Number(e.target.value), offset: 0 })}>
              {[10, 25, 50, 100].map((n) => <option key={n}>{n}</option>)}</select></label>
            <button type="button" className="admin-button admin-button--secondary" disabled={disabled || tariff.blocked || !tariff.view.offset}
              onClick={() => tariff.changeView({ offset: Math.max(0, tariff.view.offset - tariff.view.limit) })}>Previous</button>
            <button type="button" className="admin-button admin-button--secondary" disabled={disabled || tariff.blocked || tariff.view.offset + tariff.view.limit >= tariff.page.total}
              onClick={() => tariff.changeView({ offset: tariff.view.offset + tariff.view.limit })}>Next</button>
          </div></>}
      </fieldset>}
    </PricingStableRegion>
  </section>;

  return <>
    <div className="admin-page-head pricing-page-head"><div>
      <p className="admin-page-head__eyebrow">Configuration / Pricing / Pricing Rules</p>
      <h1>{editing ? 'Edit Pricing Rule' : 'Add Pricing Rule'}</h1>
    </div><button type="button" className="admin-button admin-button--secondary" disabled={disabled}
      onClick={() => navigate('/admin/pricing-rules')}><ArrowLeft size={16} /> Back to Pricing Rules</button></div>

    <section className="admin-panel pricing-policy-workspace pricing-combination-workspace pricing-rule-entry" aria-label="Pricing rule entry">
      {!editing && <nav className="pricing-wizard-nav" aria-label="Add pricing rule steps">
        <ol className="pricing-wizard-steps">
          {wizardSteps.map((item) => {
            const isCurrent = step === item.num;
            const isDone = step > item.num;
            const reachable = item.num === 1 || (item.num === 2 && canProceedStep1) || (item.num === 3 && canProceedStep2);
            return <li key={item.num} className={`pricing-wizard-step${isCurrent ? ' pricing-wizard-step--active' : ''}${isDone ? ' pricing-wizard-step--done' : ''}`}>
              <button type="button" className="pricing-wizard-step__btn"
                aria-current={isCurrent ? 'step' : undefined}
                disabled={Boolean(tariff.attempt) || (!isCurrent && !reachable)}
                onClick={() => goToStep(item.num)}>
                <span className="pricing-step-num" aria-hidden="true">{isDone ? <Check size={13} /> : item.num}</span>
                <span>{item.label}</span>
              </button>
            </li>;
          })}
        </ol>
      </nav>}

      {tariff.loadError && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="pricing-scope-error">
        <p>{tariff.loadError}</p>
        {!tariff.attempt && category?.status === 'active' && <div className="pricing-entry-secondary-actions">{recoveryActions}</div>}
      </div>}

      {editing && <section className="pricing-entry-section" aria-labelledby="pricing-rule-details">
        <div className="pricing-edit-head">
          <h2 id="pricing-rule-details">{saved.categoryName} · {saved.dosage}</h2>
          <StatusBadge status={record.status} id={saved.id} />
        </div>
        {saved.members.length
          ? <ul className="pricing-combination-members" aria-label="Allergens">
            {saved.members.map((m) => <li key={m.id}>{m.name} · {m.mix ? 'Mix' : 'No Mix'}</li>)}
          </ul>
          : <span className="pricing-category-rule-badge">{formatRuleLabel(saved)}</span>}
      </section>}

      {!editing && step === 1 && <section className="pricing-entry-section" aria-labelledby="pricing-rule-details">
        <h2 id="pricing-rule-details">Scope</h2>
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
      </section>}

      {!editing && step === 2 && <section className="pricing-entry-section" aria-labelledby="pricing-select-allergens">
        <PricingStableRegion pending={tariff.busy || allergenBusy}>
          <h2 id="pricing-select-allergens">{allCategories ? 'Scope Review' : 'Allergens'}</h2>
          {allCategories && tariff.page && <div className="pricing-all-category-review" aria-label="Category scope" aria-busy={tariff.busy}>
            <div inert={!tariff.currentPage ? true : undefined} className={!tariff.currentPage ? 'pricing-stale' : undefined}>
              <p role={tariff.currentPage ? 'status' : undefined}>
                <strong>{categories.length} categories · {dosages.length} dosages · {tariff.page.scopeTotal} rule{tariff.page.scopeTotal === 1 ? '' : 's'}</strong>
              </p>
              <ul className="pricing-category-scope-list">{tariff.page.categories.map((c) => <li key={c.categoryId}>
                <strong>{c.categoryName}</strong>
                <span>{c.categoryMapped
                  ? `Category rule · ${c.ruleCount} rule${c.ruleCount === 1 ? '' : 's'}`
                  : `${c.eligibleMembers} allergen${c.eligibleMembers === 1 ? '' : 's'} · ${c.ruleCount} rule${c.ruleCount === 1 ? '' : 's'}`}</span>
              </li>)}</ul>
            </div>
          </div>}
          {!allCategories && singleCategoryMapped && <div className="pricing-category-fallback-note" role="status" data-testid="status-allergen-selection">
            <span className="pricing-category-rule-badge">Category rule</span>
            <p>No eligible allergens in {category?.name}. This will save a category-mapped pricing rule used as a fallback for Immunotherapy orders.</p>
          </div>}
          {!allCategories && !singleCategoryMapped && category?.status === 'active' && <fieldset className="pricing-combination-allergens" disabled={disabled} aria-busy={allergenBusy}>
            <legend className="pricing-sr-only">Eligible allergens</legend>
            <p className="pricing-selection-summary" role="status" data-testid="status-allergen-selection">
              <strong>{selection === null ? (eligibleCount === null ? 'All eligible selected' : `${eligibleCount} selected (all)`) : `${selection.length} selected`}</strong>
            </p>
            <div className="pricing-policy-controls">
              <label className="admin-search"><span className="pricing-sr-only">Search allergens</span>
                <input type="search" data-testid="input-pricing-allergen-search" value={allergenQuery} maxLength={100} placeholder="Search allergens…"
                  onChange={(e) => changeAllergenView(() => { setAllergenQuery(e.target.value); setAllergenOffset(0); })} /></label>
              <button type="button" data-testid="button-select-all-pricing-allergens" className="admin-button admin-button--secondary" disabled={selection === null}
                onClick={(e) => change(() => setSelection(null), e.currentTarget)}>Select all</button>
              <button type="button" data-testid="button-clear-pricing-allergens" className="admin-button admin-button--secondary" disabled={selection?.length === 0}
                onClick={(e) => change(() => setSelection([]), e.currentTarget)}>Clear</button>
            </div>
            <div className="pricing-allergen-results">
              {allergenError ? <div role="alert"><p>{allergenError}</p><button type="button" className="admin-button"
                onClick={() => changeAllergenView(() => setAllergenRetry((n) => n + 1))}>Retry</button></div>
                : <div inert={allergenBusy ? true : undefined} className={allergenBusy ? 'pricing-stale' : undefined}>
                  <div className="pricing-combination-choices">{allergens?.items.map((m) => <label key={m.id}>
                    <input type="checkbox" data-testid={`checkbox-pricing-allergen-${m.id}`} checked={selection === null || selection.includes(m.id)}
                      onChange={(e) => toggleAllergen(m.id, e.target.checked, e.target)} />
                    <span>{m.name}</span><small>{m.mix ? 'Mix' : 'No Mix'}</small></label>)}</div>
                  {!allergenBusy && !allergens?.items.length && <p className="pricing-rules-note">No matching allergens.</p>}
                  {(allergens?.total > 50 || allergenOffset > 0) && <div className="admin-pagination">
                    <span>Page {Math.floor(allergenOffset / 50) + 1} · {allergens?.total ?? 0}</span>
                    <button type="button" className="admin-button admin-button--secondary" disabled={!allergenOffset}
                      onClick={() => changeAllergenView(() => setAllergenOffset((n) => Math.max(0, n - 50)))}>Previous</button>
                    <button type="button" className="admin-button admin-button--secondary" disabled={!allergens || allergenOffset + 50 >= allergens.total}
                      onClick={() => changeAllergenView(() => setAllergenOffset((n) => n + 50))}>Next</button>
                  </div>}
                </div>}
            </div>
          </fieldset>}
        </PricingStableRegion>
      </section>}

      <form onSubmit={(e) => {
        e.preventDefault();
        if (!editing && step < 3) {
          if (step === 1 && canProceedStep1) setStep(2);
          else if (step === 2 && canProceedStep2) setStep(3);
          return;
        }
        if (can.edit && !deciding.current && !tariff.attempt) void tariff.save();
      }} className="pricing-combination-editor">
        {(editing || step === 3) && priceAndDateSection}
        <div className="pricing-entry-footer" aria-label="Form actions">
          <p className="pricing-target-summary" role="status" data-testid="pricing-save-summary">
            {category ? <>
              <strong>{category.name}</strong> · {dosageLabel} · {SIZES[size - 1]}{size === 1 && !editing ? ` · ${typeLabel}` : ''}
              {tariff.currentPage && <> · <strong>{affectedCount} rule{affectedCount === 1 ? '' : 's'}</strong></>}
              {tariff.draft.effectiveFrom && <> · From {formatAdminDate(tariff.draft.effectiveFrom, prefs) || tariff.draft.effectiveFrom}</>}
              {mode !== 'choose' && commonMrp.trim() && <> · ₹{commonMrp.trim()}</>}
            </> : 'Select a category and dosage to begin.'}
          </p>
          <div className="pricing-policy-actions">
            {editing ? <>
              <button type="button" data-testid="button-cancel-pricing" className="admin-button admin-button--secondary" disabled={disabled}
                onClick={() => navigate('/admin/pricing-rules')}>Cancel</button>
              {!tariff.attempt && <button type="submit" data-testid="button-save-pricing" className="admin-button"
                disabled={disabled || tariff.blocked || !tariff.page || !affectedCount}>Save pricing rule</button>}
            </> : <>
              {step === 1
                ? <button type="button" data-testid="button-cancel-pricing" className="admin-button admin-button--secondary" disabled={disabled}
                  onClick={() => navigate('/admin/pricing-rules')}>Cancel</button>
                : <button type="button" data-testid="button-wizard-back" className="admin-button admin-button--secondary"
                  disabled={Boolean(tariff.attempt) || selecting || Boolean(scopeSelecting)}
                  onClick={() => setStep((s) => Math.max(1, s - 1))}>Back</button>}
              {step < 3
                ? <button type="button" data-testid="button-wizard-next" className="admin-button"
                  disabled={(step === 1 ? !canProceedStep1 : !canProceedStep2) || Boolean(tariff.attempt)}
                  onClick={() => setStep((s) => Math.min(3, s + 1))}>Next</button>
                : !tariff.attempt && <button type="submit" data-testid="button-save-pricing" className="admin-button"
                  disabled={disabled || tariff.blocked || !tariff.page || !affectedCount}>Save pricing rule{affectedCount === 1 ? '' : 's'}</button>}
            </>}
          </div>
        </div>
      </form>

      {category && <details className="pricing-entry-more">
        <summary data-testid="toggle-pricing-more-options">More options</summary>
        <div className="pricing-entry-secondary-actions">
          {!tariff.attempt && !(tariff.error || localError) && category.status === 'active' && recoveryActions}
          {can.history && editing && <button type="button" className="admin-button admin-button--secondary" disabled={disabled}
            onClick={(e) => showHistory(savedRuleKey, e.currentTarget)}>Rule history</button>}
          {can.history && !allCategories && <button type="button" className="admin-button admin-button--secondary" disabled={disabled}
            onClick={(e) => showHistory('', e.currentTarget)}>Saved {dosage} rules history</button>}
        </div>
      </details>}
    </section>
    {history && <CombinationPricingHistory {...history} returnFocusRef={historyTrigger} onClose={() => setHistory(null)} />}
  </>;
}
