import { useEffect, useState } from 'react';
import { reviewLabel } from '../../components/orders/OrderReviewStatus.jsx';
import { useOrderIRN } from '../../components/orders/OrderIRN.jsx';
import { useOrderCancellation } from '../../components/orders/OrderCancellation.jsx';
import { useOrderListFreshness } from '../../services/orderFreshness.js';
import { Link } from 'wouter';
import { Eye, Pencil, Plus, Search } from 'lucide-react';
import { useAuditColumns, withAuditColumns } from '../../components/orders/orderAuditColumns.jsx';
import AdminLayout, { useOrderBase, useOrderPortal, useOrderActions } from '../../components/orders/OrderPortalContext.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import DataTable from '../../components/admin/DataTable.jsx';
import RowActions from '../../components/admin/RowActions.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import OrderListingFilters from '../../components/admin/OrderListingFilters.jsx';
import OrderListingHeader from '../../components/orders/OrderListingHeader.jsx';
import OrderCountSummary from '../../components/orders/OrderCountSummary.jsx';
import DraftOrdersLink from '../../components/orders/DraftOrdersLink.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import KitsReferenceSelect from '../../components/admin/KitsReferenceSelect.jsx';
import { request, STATUSES, PAYMENT_STATUSES, amountMoney } from '../../services/serverLupin.js';
import { createLupinTransferAdapter } from '../../services/lupinTransfers.js';
import '../../lupinOrders.css';
import '../../components/orders/orderListingLayout.css';

const EMPTY = { search: '', from_date: '', to_date: '', doctor_id: '', mr_id: '', patient_id: '', status: '', payment_status: '' };
export default function LupinOrders() {
  const can = useOrderActions('lupin');
  const BASE = useOrderBase('lupin');
  const { mr, portal } = useOrderPortal();
  const { date } = useAdminDateFormatters();
  const [draft, setDraft] = useState(EMPTY), [applied, setApplied] = useState(EMPTY);
  const [result, setResult] = useState({ items: [], total: 0, filtered: null, nextCursor: null });
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(25), [cursors, setCursors] = useState([null]);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  const resetPage = () => { setPage(1); setCursors([null]); };
  const refresh = () => { resetPage(); setRevision((n) => n + 1); };
  const irn = useOrderIRN('lupin', request, refresh);
  const cancellation = useOrderCancellation('lupin', refresh);
  useOrderListFreshness('lupin', refresh);
  const reset = () => { setDraft(EMPTY); setApplied(EMPTY); resetPage(); setRevision((n) => n + 1); };
  const set = (patch) => setDraft((v) => ({ ...v, ...patch }));
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setResult((r) => ({ ...r, counts: null }));
    request('', { params: { ...applied, limit: pageSize, cursor: cursors[page - 1] }, signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult(data); })
      .catch((e) => { if (!controller.signal.aborted) { setError(e.message); setResult((r) => ({ ...r, items: [], nextCursor: null })); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [applied, page, pageSize, revision]); // Cursors change together with page only.
  const changePage = (next) => {
    if (loading || next < 1) return;
    if (next === page + 1 && result.nextCursor) setCursors((current) => { const c = [...current]; c[page] = result.nextCursor; return c; });
    else if (next > 1 && !cursors[next - 1]) return;
    setPage(next);
  };
  const rowActions = (o) => [
    { key: 'view', label: `View ${o.number}`, menuLabel: 'View', icon: Eye, href: `${BASE}/${o.id}`, className: 'admin-icon-button order-view-action', testId: `link-lupin-view-${o.id}` },
    can.edit && (portal === 'mr' ? o.mrEditable : can.canEditRecord(o)) &&
      { key: 'edit', label: `Edit ${o.number}`, menuLabel: 'Edit', icon: Pencil, href: `${BASE}/${o.id}/edit`, className: 'admin-icon-button order-view-action' },
    irn.describeAction(o),
    can.cancel && cancellation.describeAction(o),
  ].filter(Boolean);
  const crowded = (o) => rowActions(o).length > 3;
  const audit = useAuditColumns(portal);
  const baseColumns = [
    ...(can.cancel ? [{ key: 'cancellation', label: 'Cancellation', render: (o) => !crowded(o) && cancellation.action(o) }] : []),
    { key: 'sn', label: 'S.No', render: (_o, i) => i + 1 },
    { key: 'order', label: 'Order details', render: (o) => <><strong>{o.number}</strong><span className="lupin-sub">{date(o.date)}</span><span className="lupin-sub">{o.patientCount} patients, {amountMoney(o.total)}</span></> },
    { key: 'dm', label: 'Doctor / MR', render: (o) => <>{o.doctor.name}<span className="lupin-sub">{o.mr.name}</span></> },
    { key: 'status', label: 'Order status', render: (o) => <span className="lupin-pill">{reviewLabel(o)}</span> },
    { key: 'pay', label: 'Payment flag (legacy)', render: (o) => <span className={`lupin-pill${o.paymentStatus === 'Unpaid' ? ' lupin-pill--unpaid' : ''}`}>{o.paymentStatus}</span> },
    { key: 'act', label: 'Action', render: (o) => <RowActions recordLabel={o.number} className="lupin-actions" actions={rowActions(o).filter(action => crowded(o) || action.key !== 'cancel')} /> },
  ];
  const columns = withAuditColumns(baseColumns, audit);

  return <AdminLayout title="LUPIN"><div className="lupin lupin-listing">
    <OrderListingHeader kind="lupin" rows={result.items} adapter={createLupinTransferAdapter(applied, refresh)} total={loading || error ? undefined : result.filtered ?? result.total}
      renderActions={(actions) => <div className="admin-page-head">
        <div><h1>Order Management – Lupin</h1><p className="admin-page-head__description">Review saved Lupin orders by Doctor, MR and status.</p></div>
        <div className="lupin-actions">
          {actions}
          <DraftOrdersLink from={BASE} testId="link-lupin-drafts" />
          {can.add && <Link href={`${BASE}/new`} className="admin-button" data-testid="link-lupin-add"><Plus size={16} aria-hidden="true" />Add Order</Link>}
        </div>
      </div>} />
    <OrderCountSummary statuses={STATUSES} total={result.total} counts={result.counts} loading={loading} selectedStatus={applied.status}
      onStatusChange={(status) => { setDraft((v) => ({ ...v, status })); setApplied((v) => ({ ...v, status })); resetPage(); }} />
    <section className="admin-panel" aria-label="Lupin orders" tabIndex={-1}>
      <OrderListingFilters masterDisclosure disclosureLabel="Additional filters" refreshLabel="Refresh saved orders" onRefresh={refresh} onReset={reset}
        resetTestId="button-lupin-reset" applyTestId="button-lupin-apply"
        onApply={(e) => { e.preventDefault(); setApplied({ ...draft }); resetPage(); }} search={
          <label className="lupin-field"><span className="lupin-search-control"><Search size={16} aria-hidden="true" /><input aria-label="Search" maxLength={200} value={draft.search} onChange={(e) => set({ search: e.target.value })} placeholder="Order, Doctor, MR, linked Patient or remarks" data-testid="input-lupin-search" /></span></label>
        }>
        <label className="lupin-field">From<input type="date" value={draft.from_date} max={draft.to_date || undefined} onChange={(e) => set({ from_date: e.target.value })} /></label>
        <label className="lupin-field">To<input type="date" value={draft.to_date} min={draft.from_date || undefined} onChange={(e) => set({ to_date: e.target.value })} /></label>
        {[['doctors', 'doctor_id', 'Doctor'], ...(!mr ? [['mrs', 'mr_id', 'MR']] : []), ['patients', 'patient_id', 'Linked Patient (optional)']].map(([kind, key, label]) => <KitsReferenceSelect key={key} id={`lupin-filter-${key}`} kind={kind} label={label} value={draft[key]} onChange={(id) => set({ [key]: id })} requester={request} fieldClass="lupin-field" />)}
        <div className="lupin-field"><label htmlFor="lupin-filter-status">Order status</label><SearchableSelect id="lupin-filter-status" label="Order status" value={draft.status} options={[{ value: '', label: 'All' }, ...STATUSES.map((s) => ({ value: s, label: s }))]} onChange={(v) => set({ status: v })} placeholder="All" viewportMenu /></div>
        <div className="lupin-field"><label htmlFor="lupin-filter-payment-status">Payment status</label><SearchableSelect id="lupin-filter-payment-status" label="Payment status" value={draft.payment_status} options={[{ value: '', label: 'All' }, ...PAYMENT_STATUSES.map((s) => ({ value: s, label: s }))]} onChange={(v) => set({ payment_status: v })} placeholder="All" viewportMenu /></div>
      </OrderListingFilters>
      {loading ? <div className="lupin-empty" role="status"><strong>Loading saved orders…</strong></div>
        : error ? <div className="lupin-empty" role="alert"><strong>Orders unavailable</strong><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={refresh}>Retry loading orders</button></div>
          : <>
            <DataTable columns={columns} rows={result.items} rowOffset={(page - 1) * pageSize} rowKey={(o) => o.id} label="Lupin orders (scrolls horizontally)" testIdPrefix="lupin"
              empty={<div className="lupin-empty" data-testid="empty-lupin"><strong>{result.total === 0 ? 'No Lupin orders yet' : 'No matches in this section'}</strong><p>{result.nextCursor ? 'Continue to the next section or narrow your search.' : 'Adjust filters or add an order to begin.'}</p></div>} />
            <TablePagination cursorMode sectionCount={result.items.length} page={page} pageCount={page + (result.nextCursor ? 1 : 0)} pageSize={pageSize}
              filtered={result.filtered} total={result.total} label="orders" testId="text-lupin-count" onPageChange={changePage} onPageSizeChange={(size) => { setPageSize(size); resetPage(); }} />
          </>}
    </section>
    {irn.dialog}
    {cancellation.dialog}
  </div></AdminLayout>;
}
