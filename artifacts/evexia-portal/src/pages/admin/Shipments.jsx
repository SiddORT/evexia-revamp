import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Eye, FileDown, PackageCheck, Search, Truck, Undo2, CalendarCheck } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { canReadResource } from '../../auth/capabilities.js';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { useAdminPreferences } from '../../components/admin/adminPreferences.js';
import DataTable from '../../components/admin/DataTable.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import OrderListingFilters from '../../components/admin/OrderListingFilters.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import ShipmentActionDialog from '../../components/admin/ShipmentActionDialog.jsx';
import ShipmentDetailsDrawer from '../../components/admin/ShipmentDetailsDrawer.jsx';
import { useOrderListFreshness } from '../../services/orderFreshness.js';
import { EMPTY_FILTERS, SHIPMENT_STATUSES, SHIPMENT_TYPES, TYPE_LABELS, listShipments, exportShipments, announceShipmentChange } from '../../services/serverShipments.js';
import '../../kitsOrders.css';
import './Shipments.css';

const NA = <span className="shipment-na">Unavailable</span>;

function StatusPill({ status }) {
  const tone = status === 'Shipped' ? 'shipped' : status === 'Delivered' ? 'delivered' : status === 'Returned' ? 'returned' : 'process';
  return <span className={`shipment-pill shipment-pill--${tone}`}>{status}</span>;
}

function Actions({ row, onAction }) {
  const can = useResourceActions('shipment');
  if (row.status === 'In process' && can.dispatch) return <button type="button" className="admin-button shipment-act" title="Mark as shipped" aria-label={`Mark ${row.number} as shipped`} onClick={() => onAction('ship', row)} data-testid={`button-ship-${row.key}`}><Truck size={15} aria-hidden="true" /></button>;
  if (row.status === 'Shipped') return <div className="shipment-actions">
    {can.delivery && !row.actualDeliveryDate && <button type="button" className="admin-button admin-button--secondary shipment-act" title="Update delivery date" aria-label={`Update delivery date for ${row.number}`} onClick={() => onAction('delivery', row)} data-testid={`button-delivery-${row.key}`}><CalendarCheck size={15} aria-hidden="true" /></button>}
    {can.delivery && row.actualDeliveryDate && <button type="button" className="admin-button admin-button--secondary shipment-act shipment-act--delivered" title={`Mark ${row.number} as Delivered`} aria-label={`Mark ${row.number} as Delivered`} onClick={() => onAction('delivered', row)} data-testid={`button-delivered-${row.key}`}><PackageCheck size={15} aria-hidden="true" /><span>Mark Delivered</span></button>}
    {can.return && <button type="button" className="admin-button admin-button--secondary shipment-act" title="Mark as returned" aria-label={`Mark ${row.number} as returned`} onClick={() => onAction('return', row)} data-testid={`button-return-${row.key}`}><Undo2 size={15} aria-hidden="true" /></button>}
  </div>;
  return null;
}

function Denied() {
  return <AdminLayout title="Shipments"><section className="admin-panel shipments-state" role="alert"><strong>Shipment access is not granted.</strong></section></AdminLayout>;
}

export default function Shipments() {
  const { user } = useAdminSession();
  if (!canReadResource(user, 'shipment')) return <Denied />;
  return <ShipmentsPage />;
}

function ShipmentsPage() {
  const { user } = useAdminSession();
  const can = useResourceActions('shipment');
  const { date, timestamp } = useAdminDateFormatters();
  const { theme, appearance } = useAdminPreferences();
  const fmtDate = (v) => (v ? date(v) : '');
  const [draft, setDraft] = useState(EMPTY_FILTERS), [applied, setApplied] = useState(EMPTY_FILTERS);
  const [result, setResult] = useState({ items: [], total: 0 });
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  const [dateError, setDateError] = useState('');
  const [action, setAction] = useState(null);
  const [details, setDetails] = useState(null);
  const [notice, setNotice] = useState('');
  const [exporting, setExporting] = useState(''), [exportMsg, setExportMsg] = useState(null);
  const actionOpen = useRef(false);
  actionOpen.current = Boolean(action);
  const refresh = () => { if (!actionOpen.current) setRevision((n) => n + 1); };
  useOrderListFreshness('shipments', refresh);
  useOrderListFreshness('kits', refresh);
  useOrderListFreshness('immunotherapy', refresh);
  useOrderListFreshness('lupin', refresh);
  useOrderListFreshness('spt', refresh);
  const set = (patch) => { setDraft((v) => ({ ...v, ...patch })); setDateError(''); };

  useEffect(() => { setDetails(null); }, [applied, page, pageSize]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    listShipments(applied, { offset: (page - 1) * pageSize, limit: pageSize, signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult({ items: data.items || [], total: data.total ?? 0 }); })
      .catch((e) => { if (!controller.signal.aborted) { setError(e.message || 'Shipments could not be loaded.'); setResult({ items: [], total: 0 }); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [applied, page, pageSize, revision]);

  function apply(e) {
    e.preventDefault();
    if (draft.from_date && draft.to_date && draft.from_date > draft.to_date) { setDateError('From date must be on or before To date.'); return; }
    setApplied({ ...draft, search: draft.search.trim() }); setPage(1);
  }
  const reset = () => { setDraft(EMPTY_FILTERS); setApplied(EMPTY_FILTERS); setDateError(''); setPage(1); };

  function done(updated) {
    const prev = action;
    setAction(null);
    const label = prev.mode === 'ship' ? 'marked Shipped' : prev.mode === 'return' ? 'marked Returned'
      : prev.mode === 'delivered' ? 'marked Delivered' : 'updated with the actual delivery date';
    setNotice(`${updated?.number || prev.row.number} ${label}.`);
    announceShipmentChange(prev.row.type);
    setRevision((n) => n + 1);
  }

  async function runExport(format) {
    if (exporting) return;
    setExporting(format); setExportMsg(null);
    try {
      const count = await exportShipments(applied, format);
      setExportMsg({ ok: true, text: `${format.toUpperCase()} prepared with all ${count} matching shipments.` });
    } catch (e) { setExportMsg({ ok: false, text: e.message || 'Export failed. No file was released.' }); }
    finally { setExporting(''); }
  }

  const pageCount = Math.max(1, Math.ceil(result.total / pageSize));
  const patients = (r) => (r.patients?.length ? r.patients.join(', ') : NA);
  const courier = (r) => r.courier || r.trackingId ? <><span>{r.courier ?? NA}</span><span className="shipment-sub shipment-mono">{r.trackingId ?? 'Unavailable'}</span>{r.expectedDeliveryDate && <span className="shipment-sub">Exp. {fmtDate(r.expectedDeliveryDate)}</span>}</> : <span className="shipment-sub">Not shipped</span>;
  const openDetails = (r, e) => { setDetails({ row: r, focus: e.currentTarget }); };
  const viewBtn = (r) => can.preview && canReadResource(user, { Kit: 'kits', IT: 'immunotherapy', SPT: 'spt', Lupin: 'lupin' }[r.type]) && <button type="button" className="admin-button admin-button--secondary shipment-act" title="View details" onClick={(e) => openDetails(r, e)} aria-label={`View details for ${r.number}`} data-testid={`button-view-${r.key}`}><Eye size={15} aria-hidden="true" /></button>;
  const onAction = (mode, row) => { setNotice(''); setDetails(null); setAction({ mode, row }); };
  const columns = [
    { key: 'serial', label: 'Sr. No.', render: (_r, index) => index + 1 },
    { key: 'order', label: 'Order / Type', render: (r) => <><strong className="shipment-mono" data-testid={`text-order-${r.key}`}>{r.number}</strong><span className="shipment-sub">{fmtDate(r.date)}</span><span className={`shipment-type shipment-type--${r.type.toLowerCase()}`}>{TYPE_LABELS[r.type] || r.type}</span></> },
    { key: 'value', label: 'Value', render: (r) => r.paymentStatus === 'Free kit' ? 'Free kit · No charge' : r.value != null ? <span className="shipment-mono">{r.value}</span> : NA },
    { key: 'doctor', label: 'Doctor', render: (r) => r.doctor ?? NA },
    { key: 'mr', label: 'MR', render: (r) => r.mr ?? NA },
    { key: 'patient', label: 'Patient', render: patients },
    { key: 'courier', label: 'Shipment', render: courier },
    { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
    { key: 'act', label: 'Action', render: (r) => <div className="shipment-actions">{viewBtn(r)}<Actions row={r} onAction={onAction} /></div> },
  ];

  return <AdminLayout title="Shipments"><div className="kits kits-listing shipments">
    <div className="admin-page-head">
      <div><h1>Shipments</h1><p className="admin-page-head__description">Dispatch saved Kits, Immunotherapy, Lupin and SPT orders, then track delivery and returns.</p></div>
      <div className="kits-actions-top">
        {can.export && <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild><button type="button" className="admin-button admin-button--secondary" disabled={Boolean(exporting)} data-testid="button-export-shipments"><FileDown size={16} aria-hidden="true" />{exporting ? 'Preparing…' : 'Export'}<ChevronDown size={14} aria-hidden="true" /></button></DropdownMenu.Trigger>
          <DropdownMenu.Portal><DropdownMenu.Content className="admin-dropdown__menu shipments-menu" data-admin-theme={theme} data-admin-appearance={appearance} align="end" sideOffset={6} collisionPadding={12}>
            <DropdownMenu.Label className="shipments-menu__label">All matching shipments</DropdownMenu.Label>
            <DropdownMenu.Item className="shipments-menu__item" onSelect={() => runExport('csv')} data-testid="menu-export-csv">Download CSV</DropdownMenu.Item>
            <DropdownMenu.Item className="shipments-menu__item" onSelect={() => runExport('xlsx')} data-testid="menu-export-xlsx">Download XLSX</DropdownMenu.Item>
          </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>}
      </div>
    </div>
    {exportMsg && <div className={`admin-feedback ${exportMsg.ok ? 'admin-feedback--success' : 'admin-feedback--error'}`} role={exportMsg.ok ? 'status' : 'alert'} data-testid="status-export">{exportMsg.text}</div>}
    {notice && <div className="admin-feedback admin-feedback--success" role="status" data-testid="status-shipment-notice">{notice}</div>}
    <section className="admin-panel kits-panel kits-listing__panel" aria-label="Shipments">
      <OrderListingFilters masterDisclosure disclosureLabel="Filter shipments" refreshLabel="Refresh shipments" onRefresh={refresh} onReset={reset} onApply={apply}
        applyTestId="button-apply-shipment-filters" resetTestId="button-reset-shipment-filters"
        search={<label className="kits-field"><span className="kits-listing__search-control"><Search size={16} aria-hidden="true" /><input aria-label="Search" maxLength={200} value={draft.search} onChange={(e) => set({ search: e.target.value })} placeholder="Order, doctor, MR, courier or tracking" data-testid="input-shipment-search" /></span></label>}>
        <label className="kits-field">From<input type="date" value={draft.from_date} max={draft.to_date || undefined} onChange={(e) => set({ from_date: e.target.value })} data-testid="input-from-date" /></label>
        <label className="kits-field">To<input type="date" value={draft.to_date} min={draft.from_date || undefined} onChange={(e) => set({ to_date: e.target.value })} data-testid="input-to-date" /></label>
        <div className="kits-field"><label htmlFor="shipment-filter-status">Order status</label><SearchableSelect id="shipment-filter-status" label="Order status" value={draft.status === 'All' ? '' : draft.status} options={SHIPMENT_STATUSES.map((s) => ({ value: s === 'All' ? '' : s, label: s }))} onChange={(v) => set({ status: v || 'All' })} placeholder="All" testId="select-shipment-status" viewportMenu /></div>
        <div className="kits-field"><label htmlFor="shipment-filter-type">Type</label><SearchableSelect id="shipment-filter-type" label="Type" value={draft.type === 'All' ? '' : draft.type} options={SHIPMENT_TYPES.map((t) => ({ value: t === 'All' ? '' : t, label: t === 'All' ? 'All' : `${t} — ${TYPE_LABELS[t]}` }))} onChange={(v) => set({ type: v || 'All' })} placeholder="All" testId="select-shipment-type" viewportMenu /></div>
        {dateError && <p className="shipment-error" role="alert">{dateError}</p>}
      </OrderListingFilters>
      {error ? <div className="kits-listing__state kits-listing__state--error" role="alert"><strong>Shipments unavailable</strong><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={refresh} data-testid="button-retry-shipments">Retry loading shipments</button></div>
        : <>
          <div className="shipments-table">
            <DataTable columns={columns} rows={result.items} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(r) => r.key} label="Shipments" testIdPrefix="shipment"
              empty={<div className="kits-listing__state"><PackageCheck size={28} aria-hidden="true" /><strong>{applied.status === 'In process' && applied.type === 'All' && !applied.search && !applied.from_date && !applied.to_date ? 'Nothing waiting to ship' : 'No matching shipments'}</strong><p>Change or reset the filters. All includes In process, Shipped, Delivered and Returned orders.</p></div>} />
          </div>
          <ul className="shipments-cards" aria-label="Shipments">
            {loading ? [0, 1, 2].map((i) => <li key={i} className="shipment-card shipment-card--skeleton" aria-hidden="true"><span /><span /><span /></li>)
              : result.items.length === 0 ? <li className="kits-listing__state"><strong>No matching shipments</strong><p>Change the status filter or reset the filters.</p></li>
              : result.items.map((r) => <li key={r.key} className="shipment-card" data-testid={`card-shipment-${r.key}`}>
                <div className="shipment-card__head"><div><strong className="shipment-mono">{r.number}</strong><span className="shipment-sub">{fmtDate(r.date)} · {TYPE_LABELS[r.type] || r.type}</span></div><StatusPill status={r.status} /></div>
                <dl className="shipment-card__facts">
                  <div><dt>Value</dt><dd>{r.paymentStatus === 'Free kit' ? 'Free kit · No charge' : r.value ?? NA}</dd></div>
                  {r.paymentStatus === 'Free kit' && <div><dt>Classification</dt><dd>Free kit</dd></div>}
                  <div><dt>Doctor</dt><dd>{r.doctor ?? NA}</dd></div>
                  <div><dt>MR</dt><dd>{r.mr ?? NA}</dd></div>
                  <div><dt>Patient</dt><dd>{patients(r)}</dd></div>
                  <div><dt>Courier</dt><dd>{courier(r)}</dd></div>
                </dl>
                <div className="shipment-actions">{viewBtn(r)}<Actions row={r} onAction={onAction} /></div>
              </li>)}
          </ul>
          <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={result.total} total={result.total} label="shipments" testId="shipments-count"
            onPageChange={(n) => { if (!loading && n >= 1 && n <= pageCount) setPage(n); }} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />
        </>}
    </section>
    {details && <ShipmentDetailsDrawer key={details.row.key} row={details.row} returnFocusTo={details.focus} onClose={() => setDetails(null)} />}
    {action && <ShipmentActionDialog key={`${action.mode}-${action.row.key}`} mode={action.mode} row={action.row} formatDate={fmtDate} onClose={() => setAction(null)} onDone={done} />}
  </div></AdminLayout>;
}
