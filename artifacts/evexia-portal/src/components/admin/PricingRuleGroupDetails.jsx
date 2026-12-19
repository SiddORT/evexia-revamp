import { useEffect, useState } from 'react';
import { CirclePower, History, Pencil, RefreshCw } from 'lucide-react';
import Dialog from './Dialog.jsx';
import DataTable from './DataTable.jsx';
import TablePagination from './TablePagination.jsx';
import PricingStableRegion from './PricingStableRegion.jsx';
import StatusBadge from './StatusBadge.jsx';
import { formatAdminDate, useAdminPreferences } from './adminPreferences.js';
import { formatRuleLabel, getSavedCombinationGroupDetails } from '../../services/serverCombinationPricing.js';
import { loadGSTReference } from '../../services/serverGSTSettings.js';
import { pricingRuleDisplay } from '../../services/pricingRuleDisplay.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';

export default function PricingRuleGroupDetails({ group, query, status, allergenId = null, reload, locked, notice, onClose,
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
  const key = JSON.stringify([group.categoryId, group.dosage, query, status, allergenId || '', page, pageSize, reload, retry]);
  const current = response?.key === key ? response : null;
  const loading = !current;
  const error = current?.error;
  const result = current?.value || response?.value;
  const pageCount = Math.max(1, Math.ceil((result?.filtered || 0) / pageSize));
  const clamping = Boolean(current?.value && page > pageCount);
  useEffect(() => {
    const ctl = new AbortController();
    getSavedCombinationGroupDetails(group.categoryId, group.dosage, {
      query, status, ...(allergenId ? { allergenId } : {}), offset: (page - 1) * pageSize, limit: pageSize,
    }, ctl.signal)
      .then((value) => { if (!ctl.signal.aborted) setResponse({ key, value }); })
      .catch((cause) => { if (!ctl.signal.aborted) setResponse({ key, error: cause.message }); });
    return () => ctl.abort();
  }, [key, group.categoryId, group.dosage, query, status, allergenId, page, pageSize]);
  useEffect(() => {
    if (current?.value && page > pageCount) setPage(pageCount);
  }, [current, page, pageCount]);
  const columns = [
    { key: 'serial', label: 'Sr No', render: (_r, i) => i + 1 },
    { key: 'members', label: 'Allergens', render: (r) => r.latest.members.length
      ? <ul className="pricing-combination-members">{r.latest.members.map((m) =>
        <li key={m.id}>{m.name}<small>{m.mix ? 'Mix' : 'No Mix'}</small></li>)}</ul>
      : <span className="pricing-category-rule-badge">{formatRuleLabel(r.latest)}</span> },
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
    { key: 'actions', label: 'Actions', render: (r) => {
      const label = formatRuleLabel(r.latest);
      return <div className="pricing-saved-actions">
        <button type="button" className="admin-icon-button" title="Edit rule" disabled={!can.edit || locked || loading}
          aria-label={`Edit ${r.latest.categoryName}, ${r.latest.dosage}, ${label}`}
          onClick={() => onEdit(r)}><Pencil size={16} aria-hidden="true" /></button>
        <button type="button" className="admin-icon-button" disabled={!can.status || locked || loading}
          title={r.status === 'active' ? 'Deactivate' : 'Activate'}
          aria-label={`${r.status === 'active' ? 'Deactivate' : 'Activate'} ${label}`}
          onClick={(e) => onStatus(r, e.currentTarget)}><CirclePower size={16} aria-hidden="true" /></button>
        <button type="button" className="admin-icon-button" disabled={!can.history || locked || loading}
          title="View history" aria-label={`View history for ${label}`}
          onClick={(e) => onHistory(r, e.currentTarget)}><History size={16} aria-hidden="true" /></button>
      </div>;
    } },
  ];
  return <Dialog title={`${group.dosage} · ${group.categoryName}`} eyebrow="Pricing Rules / Details"
    className="pricing-group-dialog" onClose={onClose} dismissDisabled={locked} returnFocusRef={returnFocusRef}>
    <div className="pricing-group-content">
      {notice && <p role="status" className="admin-feedback">{notice}</p>}
      <div className="admin-toolbar pricing-group-toolbar" ref={refreshRef} tabIndex={-1}>
        <p role="status" className="pricing-rules-note">
          {loading ? 'Loading…' : error ? 'Unavailable' :
            `${result.filtered} ${query || status !== 'all' || allergenId ? 'matching ' : ''}rule${result.filtered === 1 ? '' : 's'}${query || status !== 'all' || allergenId ? ` · ${result.total} total` : ''}`}
          {' · '}
          {gstLoading ? 'GST: Loading…'
            : gstCurrent.error ? 'GST: Unavailable'
              : gst.requires_confirmation ? 'GST: Unconfirmed'
                : `GST: ${gst.current.rate}%`}
        </p>
        <div className="pricing-saved-actions">
          {!gstLoading && (gstCurrent.error || gst?.requires_confirmation) &&
            <button type="button" className="admin-button admin-button--secondary" disabled={locked}
              onClick={() => setGSTRetry((n) => n + 1)}>Retry GST</button>}
          <button type="button" className="admin-icon-button" title="Refresh" aria-label="Refresh records"
            disabled={locked || loading} onClick={onRefresh}><RefreshCw size={16} aria-hidden="true" /></button>
        </div>
      </div>
      <div className="pricing-group-table-viewport" role="region" aria-label="Pricing Details table scroll area" tabIndex={0}>
      <PricingStableRegion pending={loading || clamping}>
      {error ? <div className="admin-empty" role="alert"><strong>Rules could not be loaded</strong><p>{error}</p>
        <button type="button" className="admin-button" disabled={locked} onClick={() => setRetry((n) => n + 1)}>Try again</button></div>
        : <div inert={loading || clamping ? true : undefined} className={loading || clamping ? 'pricing-stale' : undefined}>
          <DataTable columns={columns} rows={result?.items || []} rowKey={(r) => r.latest.id}
          rowOffset={(page - 1) * pageSize} loading={loading && !response?.value} skeletonRows={3} label="Saved rules in selected dosage and category"
          testIdPrefix="pricing-group-combination"
          empty={<div className="admin-empty"><strong>No saved rules in this scope</strong></div>} />
        </div>}
      </PricingStableRegion>
      </div>
      <TablePagination page={page} pageCount={pageCount} pageSize={pageSize}
        filtered={result?.filtered || 0} total={result?.total || 0} label="rules" pageScope="Details"
        disabled={locked} pending={loading || clamping || Boolean(error)}
        onPageChange={(n) => { if (!locked && !loading) setPage(n); }}
        onPageSizeChange={(n) => { if (!locked) { setPageSize(n); setPage(1); } }} />
    </div>
  </Dialog>;
}
