import { useEffect, useRef, useState } from 'react';
import { reviewLabel } from '../../components/orders/OrderReviewStatus.jsx';
import { useOrderIRN } from '../../components/orders/OrderIRN.jsx';
import { useOrderCancellation } from '../../components/orders/OrderCancellation.jsx';
import { useOrderListFreshness } from '../../services/orderFreshness.js';
import { Link } from 'wouter';
import { ClipboardList, Eye, Pencil, Plus, Search } from 'lucide-react';
import { useAuditColumns, withAuditColumns } from '../../components/orders/orderAuditColumns.jsx';
import AdminLayout, { useOrderBase, useOrderPortal, useOrderActions } from '../../components/orders/OrderPortalContext.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import DataTable from '../../components/admin/DataTable.jsx';
import RowActions from '../../components/admin/RowActions.jsx';
import OrderListingFilters from '../../components/admin/OrderListingFilters.jsx';
import OrderListingHeader from '../../components/orders/OrderListingHeader.jsx';
import OrderCountSummary from '../../components/orders/OrderCountSummary.jsx';
import DraftOrdersLink from '../../components/orders/DraftOrdersLink.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import SptReferenceSelect from '../../components/admin/SptReferenceSelect.jsx';
import { request, STATUSES } from '../../services/serverSpt.js';
import { createSptTransferAdapter } from '../../services/sptTransfers.js';
import '../../sptOrders.css';
import '../../components/orders/orderListingLayout.css';

const EMPTY = { search: '', status: '', from_date: '', to_date: '', doctor_id: '', mr_id: '', patient_id: '' };

export default function SptOrders() {
  const can = useOrderActions('spt');
  const BASE = useOrderBase('spt');
  const { mr, portal } = useOrderPortal();
  const { date, timestamp } = useAdminDateFormatters();
  const [draft, setDraft] = useState(EMPTY), [applied, setApplied] = useState(EMPTY);
  const [result, setResult] = useState({ items: [], total: 0, filtered: null, nextCursor: null });
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(25), [cursors, setCursors] = useState([null]);
  const [offsets, setOffsets] = useState([0]);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  const sequence = useRef(0);
  const resetPage = () => { setPage(1); setCursors([null]); setOffsets([0]); };
  const refresh = () => { resetPage(); setRevision((n) => n + 1); };
  const irn = useOrderIRN('spt', request, refresh);
  const cancellation = useOrderCancellation('spt', refresh);
  useOrderListFreshness('spt', refresh);
  const clear = () => { setDraft(EMPTY); setApplied(EMPTY); resetPage(); };
  const set = (patch) => setDraft((v) => ({ ...v, ...patch }));
  useEffect(() => {
    const token = ++sequence.current, controller = new AbortController();
    setLoading(true); setError(''); setResult((r) => ({ ...r, counts: null }));
    request('', { params: { ...applied, limit: pageSize, cursor: cursors[page - 1] }, signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted && token === sequence.current) setResult(data); })
      .catch((e) => { if (!controller.signal.aborted && token === sequence.current) { setError(e.message); setResult((r) => ({ ...r, items: [], nextCursor: null })); } })
      .finally(() => { if (!controller.signal.aborted && token === sequence.current) setLoading(false); });
    return () => { controller.abort(); sequence.current++; };
  }, [applied, page, pageSize, revision]); // Cursors change together with page.
  const changePage = (next) => {
    if (loading || next < 1) return;
    if (next === page + 1 && result.nextCursor) {
      setCursors((current) => { const copy = [...current]; copy[page] = result.nextCursor; return copy; });
      setOffsets((current) => { const copy = [...current]; copy[page] = current[page - 1] + result.items.length; return copy; });
    }
    else if (next > 1 && !cursors[next - 1]) return;
    setPage(next);
  };

  const rowActions = (o) => [
    { key: 'view', label: `View ${o.number}`, menuLabel: 'View', icon: Eye, href: `${BASE}/${o.id}`, className: 'admin-icon-button order-view-action', testId: `link-spt-open-${o.id}` },
    can.edit && (portal === 'mr' ? o.mrEditable : can.canEditRecord(o)) && {
      key: 'edit', label: `${o.status === 'Draft' ? 'Resume draft' : 'Edit'} ${o.number}`, menuLabel: o.status === 'Draft' ? 'Resume draft' : 'Edit', icon: Pencil, href: `${BASE}/${o.id}/edit`,
      className: o.status === 'Draft' ? 'admin-button admin-button--secondary' : 'admin-icon-button order-view-action', inlineText: o.status === 'Draft' && 'Resume draft',
    },
    irn.describeAction(o),
    can.cancel && cancellation.describeAction(o),
  ].filter(Boolean);
  const crowded = (o) => rowActions(o).length > 3;
  const audit = useAuditColumns(portal);
  const baseColumns = [
    ...(can.cancel ? [{ key: 'cancellation', label: 'Cancellation', render: (o) => !crowded(o) && cancellation.action(o) }] : []),
    { key: 'sr', label: 'Sr. No.', render: (_o, i) => i + 1 },
    { key: 'number', label: 'Order no.', render: (o) => <strong>{o.number}</strong> },
    { key: 'date', label: applied.status === 'Draft' ? 'Draft saved' : 'Date', render: (o) => o.status === 'Draft' ? (o.draftSavedAt ? timestamp(o.draftSavedAt) : 'Saved time unavailable') : date(o.date) },
    { key: 'doctor', label: 'Doctor', render: (o) => o.doctorName || 'Not chosen' },
    { key: 'mr', label: 'MR', render: (o) => o.mrName || 'Not chosen' },
    { key: 'count', label: 'Patients', render: (o) => o.patients.length },
    { key: 'total', label: 'Total (INR)', render: (o) => <span className="spt-num">{o.total ?? 'Pending pricing'}</span> },
    { key: 'status', label: 'Status', render: (o) => <span className={`admin-badge${o.status === 'Draft' ? ' admin-badge--inactive' : ''}`}>{reviewLabel(o)}</span> },
    { key: 'action', label: 'Action', render: (o) => <RowActions recordLabel={o.number} className="spt-actions" actions={rowActions(o).filter(action => crowded(o) || action.key !== 'cancel')} /> },
  ];
  const columns = withAuditColumns(baseColumns, audit);


  return (
    <AdminLayout title="SPT">
      <div className="spt spt-listing">
        <OrderListingHeader kind="spt" rows={result.items} adapter={createSptTransferAdapter(applied, refresh)} total={result.filtered ?? result.total}
          renderActions={(actions) => <div className="admin-page-head">
          <div>
            <h1>SPT</h1>
            <p className="admin-page-head__description">Review SPT orders by doctor, MR and status.</p>
          </div>
          <div className="spt-actions-top">
            {actions}
            <DraftOrdersLink from={BASE} testId="link-spt-drafts" />
            {can.add && <Link href={`${BASE}/new`} className="admin-button" data-testid="link-spt-add-order"><Plus size={16} aria-hidden="true" />Add Order</Link>}
          </div>
        </div>} />
        <OrderCountSummary statuses={STATUSES} total={result.total} counts={result.counts} loading={loading} selectedStatus={applied.status}
          onStatusChange={(status) => { setDraft((v) => ({ ...v, status })); setApplied((v) => ({ ...v, status })); resetPage(); }} />
        <section className="admin-panel" aria-label="SPT orders" tabIndex={-1}>
          <OrderListingFilters masterDisclosure disclosureLabel="Additional filters" refreshLabel="Refresh SPT orders" onRefresh={refresh} onReset={clear}
            onApply={(e) => { e.preventDefault(); setApplied({ ...draft }); resetPage(); }} search={
            <label className="spt-field spt-field--grow">
              <span className="spt-search">
                <Search size={15} aria-hidden="true" />
                <input aria-label="Search orders" className="spt-input" maxLength={200} value={draft.search} onChange={(e) => set({ search: e.target.value })} placeholder="Order, Doctor, MR, patient or remarks" data-testid="input-spt-search" />
              </span>
            </label>
          }>
            <label className="spt-field">From<input type="date" className="spt-input" value={draft.from_date} max={draft.to_date || undefined} onChange={(e) => set({ from_date: e.target.value })} /></label>
            <label className="spt-field">To<input type="date" className="spt-input" value={draft.to_date} min={draft.from_date || undefined} onChange={(e) => set({ to_date: e.target.value })} /></label>
            {[['doctors', 'doctor_id', 'Doctor'], ...(!mr ? [['mrs', 'mr_id', 'MR']] : []), ['patients', 'patient_id', 'Patient']].map(([kind, key, label]) => <SptReferenceSelect key={key} id={`spt-filter-${key}`} kind={kind} label={label} value={draft[key]} onChange={(id) => set({ [key]: id })} />)}
            <div className="spt-field"><label htmlFor="spt-filter-status">Status</label>
              <select id="spt-filter-status" value={draft.status} onChange={(e) => set({ status: e.target.value })} data-testid="select-spt-status">
                <option value="">All</option>{STATUSES.filter((s) => s !== 'Draft').map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
          </OrderListingFilters>
          {loading ? <div className="spt-empty" role="status">Loading SPT orders…</div>
            : error ? <div className="spt-empty" role="alert"><strong>Orders unavailable</strong><p>{error}</p><button type="button" className="admin-button" onClick={refresh}>Retry</button></div>
              : <>
                <DataTable columns={columns} rows={result.items} rowOffset={offsets[page - 1]} rowKey={(o) => o.id} label="SPT orders (scrolls horizontally)" testIdPrefix="spt"
                  empty={<div className="spt-empty" data-testid="empty-spt-orders"><ClipboardList size={28} aria-hidden="true" /><strong>{result.total ? 'No matching orders in this section' : 'No SPT orders yet'}</strong><p>{result.nextCursor ? 'Continue to the next section to search more saved records.' : result.total ? 'Try different applied filters.' : 'Saved SPT orders will appear here.'}</p>{can.add && <Link href={`${BASE}/new`} className="admin-button">Add Order</Link>}</div>} />
                <TablePagination cursorMode sectionCount={result.items.length} page={page} pageCount={page + (result.nextCursor ? 1 : 0)}
                  pageSize={pageSize} filtered={result.filtered} total={result.total} label="orders" testId="spt-count"
                  onPageChange={changePage} onPageSizeChange={(size) => { setPageSize(size); resetPage(); }} />
              </>}
        </section>
        {irn.dialog}
        {cancellation.dialog}
      </div>
    </AdminLayout>
  );
}
