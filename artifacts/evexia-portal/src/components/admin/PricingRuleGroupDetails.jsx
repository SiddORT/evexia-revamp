import { useEffect, useState } from 'react';
import { CirclePower, History, Pencil, RefreshCw } from 'lucide-react';
import Dialog from './Dialog.jsx';
import DataTable from './DataTable.jsx';
import TablePagination from './TablePagination.jsx';
import PricingStableRegion from './PricingStableRegion.jsx';
import StatusBadge from './StatusBadge.jsx';
import { formatAdminDate, useAdminPreferences } from './adminPreferences.js';
import { getSavedCombinationGroupDetails } from '../../services/serverCombinationPricing.js';
import { loadGSTReference } from '../../services/serverGSTSettings.js';
import { pricingRuleDisplay } from '../../services/pricingRuleDisplay.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';

export default function PricingRuleGroupDetails({ group, query, status, reload, locked, notice, onClose,
  onEdit, onStatus, onHistory, onRefresh, returnFocusRef, refreshRef }) {
  const can = useResourceActions('pricing_rule');
  const prefs = useAdminPreferences();
  const owner = useAdminSession().user?.id;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [retry, setRetry] = useState(0);
  const [response, setResponse] = useState(null);
  const [gstResponse, setGSTResponse] = useState(null);
  const [gstRetry, setGSTRetry] = useState(0);
  // GST belongs to this dialog/owner/refresh, not to an individual row or page.
  // Do not retain an old percentage while a new policy read is pending or failed.
  const gstKey = JSON.stringify([owner, group.categoryId, group.dosage, reload, gstRetry]);
  const gstCurrent = gstResponse?.key === gstKey ? gstResponse : null;
  const gst = gstCurrent?.value;
  const gstLoading = !gstCurrent;
  const gstLabel = gstLoading ? 'Loading…' : gstCurrent.error ? 'Unavailable'
    : gst.requires_confirmation ? 'Unconfirmed' : `${gst.current.rate}%`;
  useEffect(() => {
    const ctl = new AbortController();
    loadGSTReference(ctl.signal)
      .then((value) => { if (!ctl.signal.aborted) setGSTResponse({ key: gstKey, value }); })
      .catch(() => { if (!ctl.signal.aborted) setGSTResponse({ key: gstKey, error: true }); });
    return () => ctl.abort();
  }, [gstKey]);
  // Ownership includes every input and refresh generation. Old responses cannot
  // render even in the interval before effect cleanup aborts the prior request.
  const key = JSON.stringify([group.categoryId, group.dosage, query, status, page, pageSize, reload, retry]);
  const current = response?.key === key ? response : null;
  const loading = !current;
  const error = current?.error;
  const result = current?.value || response?.value;
  const pageCount = Math.max(1, Math.ceil((result?.filtered || 0) / pageSize));
  const clamping = Boolean(current?.value && page > pageCount);
  useEffect(() => {
    const ctl = new AbortController();
    getSavedCombinationGroupDetails(group.categoryId, group.dosage, {
      query, status, offset: (page - 1) * pageSize, limit: pageSize,
    }, ctl.signal)
      .then((value) => { if (!ctl.signal.aborted) setResponse({ key, value }); })
      .catch((cause) => { if (!ctl.signal.aborted) setResponse({ key, error: cause.message }); });
    return () => ctl.abort();
  }, [key, group.categoryId, group.dosage, query, status, page, pageSize]);
  useEffect(() => {
    if (current?.value && page > pageCount) setPage(pageCount);
  }, [current, page, pageCount]);
  const columns = [
    { key: 'serial', label: 'Sr No', render: (_r, i) => i + 1 },
    { key: 'members', label: 'Allergens', render: (r) => <>
      <ul className="pricing-combination-members">{r.latest.members.map((m) =>
        <li key={m.id}>{m.name}<small>{m.mix ? 'Mix' : 'No Mix'}</small></li>)}</ul>
      <small className="pricing-group-meta">{r.latest.memberIds.length === 1 ? 'Individual' : `${r.latest.memberIds.length}-allergen combination`} · {r.latest.categoryName}</small>
    </> },
    { key: 'rate', label: 'MRP', render: (r) =>
      <strong className="pricing-table__amount">₹{r.latest.totalMrp}</strong> },
    { key: 'gst', label: 'GST', render: (r) => !gstLoading && !gstCurrent.error && !gst.requires_confirmation
      ? <><span className="pricing-table__amount">₹{pricingRuleDisplay(r.latest.totalMrp, gst.current.rate).gst}</span><small>{gstLabel}</small></>
      : gstLabel },
    { key: 'total', label: 'Total Rate', render: (r) => !gstLoading && !gstCurrent.error && !gst.requires_confirmation
      ? <strong className="pricing-table__amount">₹{pricingRuleDisplay(r.latest.totalMrp, gst.current.rate).total}</strong>
      : gstLabel },
    { key: 'date', label: 'Applicable from', render: (r) =>
      <time dateTime={r.latest.effectiveFrom}>{formatAdminDate(r.latest.effectiveFrom, prefs) || r.latest.effectiveFrom}</time> },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} id={r.latest.id} /> },
    { key: 'actions', label: 'Actions', render: (r) => <div className="pricing-saved-actions">
      <button type="button" className="admin-icon-button" title="Edit combination" disabled={!can.edit || locked || loading}
        aria-label={`Edit ${r.latest.categoryName}, ${r.latest.dosage}, ${r.latest.members.map((m) => m.name).join(' + ')}`}
        onClick={() => onEdit(r)}><Pencil size={16} aria-hidden="true" /></button>
      <button type="button" className="admin-icon-button" disabled={!can.status || locked || loading}
        title={r.status === 'active' ? 'Deactivate' : 'Activate'}
        aria-label={`${r.status === 'active' ? 'Deactivate' : 'Activate'} ${r.latest.members.map((m) => m.name).join(' + ')}`}
        onClick={(e) => onStatus(r, e.currentTarget)}><CirclePower size={16} aria-hidden="true" /></button>
      <button type="button" className="admin-icon-button" disabled={!can.history || locked || loading}
        title="View history" aria-label={`View history for ${r.latest.members.map((m) => m.name).join(' + ')}`}
        onClick={(e) => onHistory(r, e.currentTarget)}><History size={16} aria-hidden="true" /></button>
    </div> },
  ];
  return <Dialog title={`${group.dosage} · ${group.categoryName}`} eyebrow="Pricing Rules / Details"
    className="pricing-group-dialog" onClose={onClose} dismissDisabled={locked} returnFocusRef={returnFocusRef}>
    <div className="pricing-group-content">
      <div className="pricing-group-context">
      {notice && <p role="status" className="admin-feedback">{notice}</p>}
      <details className="pricing-group-guidance"><summary>About these rates</summary>
      <p className="pricing-rules-note">Category label is a saved snapshot from the summary scope, not the current master.
        Saved category names can differ; each combination shows its own saved name.</p>
      <p className="pricing-rules-note">Latest recorded rates may be future-dated and are not necessarily today’s applicable price.
        Rate per Combination is the saved total MRP for the exact members, never per allergen or per ml. ₹0.00 is an explicit saved rate.</p>
      <p className="pricing-rules-note">Scope: {status === 'all' ? 'all statuses' : `${status} rules`}
        {query ? ` · search “${query}” · matching combinations only` : ' · all saved combinations in this status scope'}.
        Counts exclude historical rate revisions and generated possibilities.</p>
      </details>
      <div className="pricing-group-gst">
        <p className="pricing-rules-note" role="status">
          {gstLoading ? 'Loading shared GST Settings; no percentage is confirmed yet.'
            : gstCurrent.error ? 'Shared GST Settings unavailable; no percentage is shown.'
              : <>Shared GST Settings as of <time dateTime={gst.business_date}>{gst.business_date}</time> (Asia/Kolkata):
                {' '}{gst.requires_confirmation ? 'unconfirmed; confirm the policy in GST Settings before a percentage can be shown.' : `${gst.current.rate}% for all allergens.`}</>}
          {' '}Total Rate = MRP + GST, per combination. Display only, not a historical applied-tax snapshot; saved MRP and invoices are unchanged.
          {' '}Future GST periods are not current, and saved pricing may be future-dated.
        </p>
        {!gstLoading && (gstCurrent.error || gst?.requires_confirmation) &&
          <button type="button" className="admin-button admin-button--secondary" disabled={locked}
            onClick={() => setGSTRetry((n) => n + 1)}>Retry GST Settings</button>}
      </div>
      </div>
      <div className="admin-toolbar pricing-group-toolbar" ref={refreshRef} tabIndex={-1}>
        <p role="status" className="pricing-rules-note">{loading ? 'Loading saved combination count…' : error ? 'Saved combination count unavailable.' :
          `${result.filtered} ${query || status !== 'all' ? 'matching ' : ''}saved combinations${query || status !== 'all' ? ` · ${result.total} total` : ''}`}</p>
        <button type="button" className="admin-icon-button" title="Refresh records" aria-label="Refresh records"
          disabled={locked || loading} onClick={onRefresh}><RefreshCw size={16} aria-hidden="true" /></button>
      </div>
      <div className="pricing-group-table-viewport" role="region" aria-label="Pricing Details table scroll area" tabIndex={0}>
      <PricingStableRegion pending={loading || clamping}>
      {error ? <div className="admin-empty" role="alert"><strong>Combinations could not be loaded</strong><p>{error}</p>
        <button type="button" className="admin-button" disabled={locked} onClick={() => setRetry((n) => n + 1)}>Try again</button></div>
        : <div inert={loading || clamping ? true : undefined} className={loading || clamping ? 'pricing-stale' : undefined}>
          {loading && <p role="status">Previous Details are not current and cannot be acted on.</p>}
          <DataTable columns={columns} rows={result?.items || []} rowKey={(r) => r.latest.id}
          rowOffset={(page - 1) * pageSize} loading={loading && !response?.value} skeletonRows={3} label="Saved combinations in selected dosage and category"
          testIdPrefix="pricing-group-combination"
          empty={<div className="admin-empty"><strong>No saved combinations in this scope</strong>
            <p>The group may have changed. Close Details to change search or status.</p></div>} />
        </div>}
      </PricingStableRegion>
      </div>
      <TablePagination page={page} pageCount={pageCount} pageSize={pageSize}
        filtered={result?.filtered || 0} total={result?.total || 0} label="saved combinations" pageScope="Details"
        disabled={locked} pending={loading || clamping || Boolean(error)}
        onPageChange={(n) => { if (!locked && !loading) setPage(n); }}
        onPageSizeChange={(n) => { if (!locked) { setPageSize(n); setPage(1); } }} />
    </div>
  </Dialog>;
}
