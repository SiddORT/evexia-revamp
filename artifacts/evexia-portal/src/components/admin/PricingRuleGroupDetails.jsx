import { useEffect, useState } from 'react';
import { CirclePower, History, Pencil } from 'lucide-react';
import Dialog from './Dialog.jsx';
import DataTable from './DataTable.jsx';
import TablePagination from './TablePagination.jsx';
import StatusBadge from './StatusBadge.jsx';
import { formatAdminDate, useAdminPreferences } from './adminPreferences.js';
import { getSavedCombinationGroupDetails } from '../../services/serverCombinationPricing.js';

export default function PricingRuleGroupDetails({ group, query, status, reload, locked, notice, onClose,
  onEdit, onStatus, onHistory, onRefresh, returnFocusRef, refreshRef }) {
  const prefs = useAdminPreferences();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [retry, setRetry] = useState(0);
  const [response, setResponse] = useState(null);
  // Ownership includes every input and refresh generation. Old responses cannot
  // render even in the interval before effect cleanup aborts the prior request.
  const key = JSON.stringify([group.categoryId, group.dosage, query, status, page, pageSize, reload, retry]);
  const current = response?.key === key ? response : null;
  const loading = !current;
  const error = current?.error;
  const result = current?.value;
  const pageCount = Math.max(1, Math.ceil((result?.filtered || 0) / pageSize));
  const clamping = Boolean(result && page > pageCount);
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
    if (result && page > pageCount) setPage(pageCount);
  }, [result, page, pageCount]);
  const columns = [
    { key: 'serial', label: 'Sr No', render: (_r, i) => i + 1 },
    { key: 'members', label: 'Allergens', render: (r) => <>
      <ul className="pricing-combination-members">{r.latest.members.map((m) =>
        <li key={m.id}>{m.name}<small>{m.mix ? 'Mix' : 'No Mix'}</small></li>)}</ul>
      <small>Saved category: {r.latest.categoryName}</small>
    </> },
    { key: 'size', label: 'Combination Size', render: (r) =>
      r.latest.memberIds.length === 1 ? 'Individual' : `${r.latest.memberIds.length}-allergen` },
    { key: 'rate', label: 'Rate per Combination (INR)', render: (r) =>
      <strong className="pricing-table__amount">₹{r.latest.totalMrp}</strong> },
    { key: 'date', label: 'Applicable From (recorded)', render: (r) =>
      <time dateTime={r.latest.effectiveFrom}>{formatAdminDate(r.latest.effectiveFrom, prefs) || r.latest.effectiveFrom}</time> },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} id={r.latest.id} /> },
    { key: 'actions', label: 'Actions', render: (r) => <div className="pricing-saved-actions">
      <button type="button" className="admin-button admin-button--secondary" disabled={locked || loading}
        aria-label={`Edit ${r.latest.categoryName}, ${r.latest.dosage}, ${r.latest.members.map((m) => m.name).join(' + ')}`}
        onClick={() => onEdit(r)}><Pencil size={15} aria-hidden="true" /> Edit</button>
      <button type="button" className="admin-button admin-button--secondary" disabled={locked || loading}
        onClick={(e) => onStatus(r, e.currentTarget)}><CirclePower size={15} aria-hidden="true" /> {r.status === 'active' ? 'Deactivate' : 'Activate'}</button>
      <button type="button" className="admin-button admin-button--secondary" disabled={locked || loading}
        onClick={(e) => onHistory(r, e.currentTarget)}><History size={15} aria-hidden="true" /> History</button>
    </div> },
  ];
  return <Dialog title={`${group.dosage} · ${group.categoryName}`} eyebrow="Pricing Rules / Details"
    className="pricing-group-dialog" onClose={onClose} dismissDisabled={locked} returnFocusRef={returnFocusRef}>
    <div className="pricing-group-content">
      {notice && <p role="status" className="admin-feedback">{notice}</p>}
      <p className="pricing-rules-note">Category label is a saved snapshot from the summary scope, not the current master.
        Saved category names can differ; each combination shows its own saved name.</p>
      <p className="pricing-rules-note">Latest recorded rates may be future-dated and are not necessarily today’s applicable price.
        Rate per Combination is the saved total MRP for the exact members, never per allergen or per ml. ₹0.00 is an explicit saved rate.</p>
      <p className="pricing-rules-note">Scope: {status === 'all' ? 'all statuses' : `${status} rules`}
        {query ? ` · search “${query}” · matching combinations only` : ' · all saved combinations in this status scope'}.
        Counts exclude historical rate revisions and generated possibilities.</p>
      <div className="admin-toolbar" ref={refreshRef} tabIndex={-1}>
        <p role="status" className="pricing-rules-note">{loading ? 'Loading saved combination count…' : error ? 'Saved combination count unavailable.' :
          `${result.filtered} ${query || status !== 'all' ? 'matching ' : ''}saved combinations · ${result.total} saved in this group across all statuses, before search.`}</p>
        <button type="button" className="admin-button admin-button--secondary"
          disabled={locked || loading} onClick={onRefresh}>Refresh records</button>
      </div>
      {error ? <div className="admin-empty" role="alert"><strong>Combinations could not be loaded</strong><p>{error}</p>
        <button type="button" className="admin-button" disabled={locked} onClick={() => setRetry((n) => n + 1)}>Try again</button></div>
        : <><DataTable columns={columns} rows={result?.items || []} rowKey={(r) => r.latest.id}
          rowOffset={(page - 1) * pageSize} loading={loading || clamping} skeletonRows={3} label="Saved combinations in selected dosage and category"
          testIdPrefix="pricing-group-combination"
          empty={<div className="admin-empty"><strong>No saved combinations in this scope</strong>
            <p>The group may have changed. Close Details to change search or status.</p></div>} />
          {result && !clamping && <TablePagination page={page} pageCount={pageCount} pageSize={pageSize}
            filtered={result.filtered} total={result.total} label="saved combinations" pageScope="Details"
            disabled={locked || loading} onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(n); setPage(1); }} />}
        </>}
    </div>
  </Dialog>;
}
