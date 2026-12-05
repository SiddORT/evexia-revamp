import { useEffect, useId, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ChevronDown, Download, Plus, Search, SlidersHorizontal, Upload } from 'lucide-react';
import DataTable from './DataTable.jsx';
import TablePagination from './TablePagination.jsx';
import PricingRuleGroupDetails from './PricingRuleGroupDetails.jsx';
import MasterFilterReset from './MasterFilterReset.jsx';
import ConfirmationDialog from './ConfirmationDialog.jsx';
import CombinationPricingHistory from './CombinationPricingHistory.jsx';
import PricingSavedCategoryFilter from './PricingSavedCategoryFilter.jsx';
import PricingStableRegion from './PricingStableRegion.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { getSession, reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import useConfirmedNavigation from '../../auth/useConfirmedNavigation.js';
import { listSavedCombinationGroups, changeCombinationRuleStatus, DOSAGES } from '../../services/serverCombinationPricing.js';
import { pricingTransferExport, downloadPricingTransfer } from '../../services/serverPricingTransfer.js';
import '../../mr.css';

export default function SavedPricingRules() {
  const can = useResourceActions('pricing_rule');
  const [, navigate] = useLocation();
  const session = useAdminSession();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [dosage, setDosage] = useState('');
  const [category, setCategory] = useState(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = useId();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [response, setResponse] = useState(null);
  const [reload, setReload] = useState(0);
  const [group, setGroup] = useState(null);
  const groupTrigger = useRef(null);
  const heading = useRef(null);
  const detailRefresh = useRef(null);
  const statusTrigger = useRef(null);
  const [history, setHistory] = useState(null);
  const historyTrigger = useRef(null);
  const [confirming, setConfirming] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [pending, setPending] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [exporting, setExporting] = useState(false);
  const [transferError, setTransferError] = useState('');
  const exportController = useRef(null);
  const readKey = JSON.stringify([query, status, dosage, category?.id, page, pageSize, reload]);
  const current = response?.key === readKey ? response : null;
  const loading = !current;
  const error = current?.error || '';
  const result = current?.value || response?.value || { items: [], total: 0, filtered: 0 };
  const action = useRef({ busy: false, attempt: null });
  const alive = useRef(true);
  const controller = useRef(null);
  useConfirmedNavigation(() => ({ busy: action.current.busy, blocked: Boolean(action.current.attempt),
    uncertain: Boolean(action.current.attempt) }), 'Resolve the pending status submission before leaving.');
  useEffect(() => {
    alive.current = true;
    const unload = (event) => {
      if (action.current.busy || action.current.attempt) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', unload);
    return () => { alive.current = false; exportController.current?.abort(); window.removeEventListener('beforeunload', unload); };
  }, []);
  useEffect(() => {
    const ctl = new AbortController(); controller.current = ctl;
    const timer = setTimeout(() => listSavedCombinationGroups({
      query: query.trim(), status, ...(dosage ? { dosage } : {}), ...(category ? { categoryId: category.id } : {}),
      offset: (page - 1) * pageSize, limit: pageSize,
    }, ctl.signal).then((value) => { if (!ctl.signal.aborted) setResponse({ key: readKey, value }); })
      .catch((cause) => { if (!ctl.signal.aborted) setResponse({ key: readKey, error: cause.message }); }), query ? 250 : 0);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [readKey, query, status, dosage, category?.id, page, pageSize]);
  const pageCount = Math.max(1, Math.ceil(result.filtered / pageSize));
  const clamping = !loading && !error && page > pageCount;
  useEffect(() => { if (!loading && !error && page > pageCount) setPage(pageCount); }, [loading, error, page, pageCount]);
  const locked = pending || Boolean(attempt) || exporting;
  async function exportCSV() {
    if (action.current.busy || action.current.attempt || loading || error) return;
    const guard = reportingIdentityGuard();
    const ctl = new AbortController(); exportController.current = ctl;
    const unsubscribe = subscribeSession(() => {
      if (['renewing', 'renewal-error'].includes(getSession().status)) return;
      try { guard(); } catch { ctl.abort(); }
    });
    action.current.busy = true; setExporting(true); setTransferError('');
    try {
      const blob = await pricingTransferExport({ query: query.trim(), status,
        ...(dosage ? { dosage } : {}), ...(category ? { categoryId: category.id } : {}) }, ctl.signal);
      guard();
      if (alive.current && !ctl.signal.aborted) downloadPricingTransfer(blob, 'csv');
    } catch (cause) {
      try { guard(); } catch { return; }
      if (alive.current && !ctl.signal.aborted) setTransferError(cause.message);
    } finally {
      unsubscribe();
      action.current.busy = false;
      if (alive.current) setExporting(false);
    }
  }
  function refresh() {
    if (action.current.busy || action.current.attempt) return;
    controller.current?.abort(); setReload((n) => n + 1);
  }
  function filter(change) {
    if (action.current.busy || action.current.attempt) return;
    controller.current?.abort(); change(); setPage(1); setReload((n) => n + 1);
  }
  async function submitStatus() {
    if (action.current.busy || blocked) return;
    const guard = reportingIdentityGuard();
    let frozen = action.current.attempt;
    if (!frozen) {
      const record = confirming;
      frozen = { record, body: Object.freeze({ status: record.status === 'active' ? 'inactive' : 'active',
        expectedVersion: record.statusVersion, idempotencyKey: crypto.randomUUID() }) };
    }
    action.current = { busy: true, attempt: frozen }; setAttempt(frozen); setPending(true); setActionError('');
    try {
      await changeCombinationRuleStatus(frozen.record, frozen.body, session.user.id);
      guard(); if (!alive.current) return;
      action.current.attempt = null; setAttempt(null); setConfirming(null);
      statusTrigger.current = detailRefresh.current;
      controller.current?.abort();
      setNotice(`Rule ${frozen.body.status === 'active' ? 'activated' : 'deactivated'}. Configuration only; order pricing is unchanged.`);
      setReload((n) => n + 1);
    } catch (cause) {
      try { guard(); } catch { return; }
      if (!alive.current) return;
      if (cause.terminal || (!attempt && !cause.ambiguous && !cause.malformed && cause.status
        && cause.status < 500 && ![408, 429].includes(cause.status))) {
        action.current.attempt = null; setAttempt(null); setBlocked(true);
        setActionError(`${cause.message} No new status outcome is pending. Close, refresh records and review before another action.`);
      } else {
        setActionError('Status outcome is unknown. Navigation and other actions are locked. Retry the same submission to recover its original outcome; Cancel will not discard it.');
      }
    } finally {
      action.current.busy = false;
      if (alive.current) setPending(false);
    }
  }
  function closeGroup() {
    if (action.current.busy || action.current.attempt) return;
    if (!groupTrigger.current?.isConnected) groupTrigger.current = heading.current;
    setGroup(null);
  }
  const columns = [
    { key: 'serial', label: 'Sr No', render: (_r, i) => i + 1 },
    { key: 'dosage', label: 'Dosage', render: (r) => <strong>{r.dosage}</strong> },
    { key: 'category', label: 'Allergen Category', render: (r) => <><strong>{r.categoryName}</strong>
      <small>Saved snapshot; names may vary by combination</small></> },
    { key: 'count', label: 'No. of Combinations', render: (r) => <>{r.combinationCount}
      <small>{query.trim() ? 'Matching saved combinations' : status === 'all' ? 'Saved · all statuses' : `Saved · ${status}`}</small></> },
    { key: 'details', label: 'Details', render: (r) =>
      <button type="button" className="admin-button admin-button--secondary" disabled={locked || loading}
        aria-label={`Details for ${r.dosage}, ${r.categoryName}`}
        onClick={(e) => { groupTrigger.current = e.currentTarget; setNotice(''); setGroup(r); }}>Details</button> },
  ];
  const verb = confirming?.status === 'active' ? 'Deactivate' : 'Activate';
  return <>
    <div className="admin-page-head pricing-page-head pricing-list-page-head"><div><p className="admin-page-head__eyebrow">Configuration / Pricing</p>
      <h1 ref={heading} tabIndex={-1}>Pricing Rules</h1></div>
      <div className="admin-toolbar__fields pricing-list-actions">
        <button type="button" className="admin-button admin-button--secondary pricing-filters-toggle"
          aria-expanded={filtersOpen} aria-controls={filtersId} onClick={() => setFiltersOpen((open) => !open)}>
          <SlidersHorizontal size={16} aria-hidden="true" /> Filters <ChevronDown size={14} aria-hidden="true" />
        </button>
        {can.import && <button type="button" className="admin-button admin-button--secondary" disabled={locked} onClick={() => navigate('/admin/masters/import/pricing-rules')}><Upload size={16} aria-hidden="true" /> Import data</button>}
        {can.export && <button type="button" className="admin-button admin-button--secondary" disabled={locked || loading || Boolean(error)} onClick={exportCSV}><Download size={16} aria-hidden="true" /> {exporting ? 'Exporting…' : 'Export CSV'}</button>}
        <button type="button" className="admin-button admin-button--secondary" disabled={loading || locked} onClick={refresh}>Refresh records</button>
        {can.edit && <button type="button" className="admin-button" disabled={locked} onClick={() => navigate('/admin/pricing-rules/new')}><Plus size={16} /> Add Rule</button>}
      </div>
    </div>
    {notice && <p role="status" className="admin-feedback">{notice}</p>}
    {exporting && <p role="status">Preparing all matching exact rules, not just this page…</p>}
    {transferError && <p role="alert" className="admin-feedback admin-feedback--error">{transferError}</p>}
    <section className="admin-panel pricing-saved-panel" aria-label="Saved pricing rules">
      <div id={filtersId} className="admin-toolbar master-filter-toolbar pricing-saved-filters"
        role="region" aria-label="Pricing rule filters" hidden={!filtersOpen}>
        <div className="admin-toolbar__fields"><label className="admin-search"><Search size={16} aria-hidden="true" />
          <span className="pricing-sr-only">Search saved categories, allergens or dosage</span>
          <input type="search" maxLength={100} value={query} disabled={locked} placeholder="Search category, allergens or dosage"
            onChange={(e) => filter(() => setQuery(e.target.value))} /></label>
           <div className="admin-filter pricing-status-filter"><label className="pricing-sr-only" htmlFor="pricing-dosage-filter">Dosage</label>
             <select id="pricing-dosage-filter" className="admin-select" value={dosage} disabled={locked}
               onChange={(e) => filter(() => setDosage(e.target.value))}>
               <option value="">All dosages</option>{DOSAGES.map((d) => <option key={d} value={d}>{d}</option>)}
             </select></div>
           <PricingSavedCategoryFilter value={category} disabled={locked} onChange={(next) => filter(() => setCategory(next))} />
           <div className="admin-filter pricing-status-filter"><label className="pricing-sr-only" htmlFor="pricing-status">Status</label>
            <select id="pricing-status" className="admin-select" value={status} disabled={locked} onChange={(e) => filter(() => setStatus(e.target.value))}>
              <option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option>
            </select></div></div>
        <MasterFilterReset disabled={locked || (!query && status === 'all' && !dosage && !category)}
          onClick={() => filter(() => { setQuery(''); setStatus('all'); setDosage(''); setCategory(null); })} />
      </div>
      <p className="pricing-loading-status" role="status">{loading || clamping
        ? 'Updating saved groups. Previous rows, if shown, are not current; Details is unavailable.' : ''}</p>
      <PricingStableRegion pending={loading || clamping}>
      {error ? <div className="admin-empty" role="alert"><strong>Pricing Rules could not be loaded</strong><p>{error}</p>
        <button type="button" className="admin-button" disabled={locked} onClick={refresh}>Try again</button></div>
        : <div inert={loading || clamping ? true : undefined} className={loading || clamping ? 'pricing-stale' : undefined}>
          <DataTable columns={columns} rows={result.items} rowKey={(r) => `${r.dosage}-${r.categoryId}`} rowOffset={(page - 1) * pageSize}
          loading={loading && !response?.value} label="Saved dosage and category pricing groups" testIdPrefix="saved-pricing"
          empty={<div className="admin-empty"><strong>{result.total ? 'No matching pricing groups' : 'No pricing rules yet'}</strong>
            <p>{result.total ? 'Try another category, allergen, dosage or status.' : 'Use Add Rule to configure dated combination rates.'}</p></div>} />
        </div>}
      </PricingStableRegion>
      <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={result.filtered} total={result.total}
        label="dosage/category groups" disabled={locked} pending={loading || clamping || Boolean(error)}
        testId="text-pricing-rule-count" onPageChange={(n) => { if (!locked && !loading) setPage(n); }}
        onPageSizeChange={(n) => filter(() => setPageSize(n))} />
    </section>
    {group && <PricingRuleGroupDetails key={`${group.dosage}:${group.categoryId}`} group={group}
      query={query.trim()} status={status} reload={reload} locked={locked} notice={notice} onClose={closeGroup}
      returnFocusRef={groupTrigger} refreshRef={detailRefresh} onRefresh={refresh}
      onEdit={(r) => { if (!action.current.busy && !action.current.attempt) navigate(`/admin/pricing-rules/${r.latest.id}/edit`); }}
      onStatus={(r, trigger) => { if (action.current.busy || action.current.attempt) return;
        statusTrigger.current = trigger; setConfirming(r); setActionError(''); setBlocked(false); }}
      onHistory={(r, trigger) => { if (action.current.busy || action.current.attempt) return;
        historyTrigger.current = trigger; setHistory(r); }} />}
    {history && <CombinationPricingHistory categoryId={history.latest.categoryId} dosage={history.latest.dosage}
      memberKey={history.latest.memberIds.join(',')} ruleId={history.latest.id}
      returnFocusRef={historyTrigger} onClose={() => setHistory(null)} />}
    {confirming && <ConfirmationDialog title={`${verb} pricing rule?`} returnFocusRef={statusTrigger} dismissDisabled={locked}
      description={`${verb} ${confirming.latest.categoryName} · ${confirming.latest.dosage} · ${confirming.latest.members.map((m) => m.name).join(' + ')}? This changes configuration status only, not catalogue status, saved orders or current order pricing.`}
      actionLabel={attempt ? 'Retry same submission' : `${verb} rule`} pending={pending} blocked={blocked} error={actionError}
      onConfirm={submitStatus} onClose={() => { if (!action.current.busy && !action.current.attempt) { setConfirming(null); setActionError(''); } }} />}
  </>;
}

