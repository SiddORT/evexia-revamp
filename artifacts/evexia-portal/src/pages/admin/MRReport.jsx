import { useEffect, useRef, useState } from 'react';
import { Download, Eye } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import Dialog from '../../components/admin/Dialog.jsx';
import { ReportFilters, ReportHeading, serialColumn } from '../../components/admin/ReportLayout.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { canReadResource } from '../../auth/capabilities.js';
import ReportExportGate from '../../components/admin/ReportExportGate.jsx';
import { mrReportRequest, sessionEpoch } from '../../auth/adminSession.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { formatCount } from '../../services/serverAdminDashboard.js';
import { money, named, People, Person, SCOPES, Sections, TYPES } from './OrderDetailsReport.jsx';
import { reportName } from '../../services/reportCatalogue.js';
import '../../components/orders/orderCountSummary.css';
import './OrderDetailsReport.css';
import './MRReport.css';

const REPORT_NAME = reportName('mr-report');

const EMPTY = { mr_id: '', order_type: '', zone_id: '', hq_id: '', area_id: '', doctor_id: '', date_from: '', date_to: '', search: '' };
const SHIPMENT = [['Status', 'status'], ['Courier', 'courier'], ['Tracking ID', 'trackingId'], ['Shipped date', 'shippedDate'], ['Expected delivery', 'expectedDeliveryDate'], ['Delivery date', 'deliveryDate']];

function shipmentFields(shipping, formatDate) {
  return SHIPMENT.filter(([, key]) => shipping[key]).map(([label, key]) => [label,
    key.endsWith('Date') && shipping[key] !== 'Unavailable' ? formatDate(shipping[key]) : shipping[key]]);
}

function Shipping({ value, formatDate }) {
  if (!value) return '—';
  if (value === 'Unavailable') return value;
  return <span className="report-stack mrr-stack">{shipmentFields(value, formatDate).map(([label, text]) => <span key={label}><small>{label}</small> {text}</span>)}</span>;
}

function History({ title, columns, rows }) {
  return <section className="odr-section">
    <h3>{title}</h3>
    {!rows?.length ? <p>{rows ? '—' : 'Unavailable'}</p> : <div className="admin-table-scroll" role="region" aria-label={title} tabIndex={0}>
      <table className="admin-table">
        <thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>}
  </section>;
}

function Details({ order, formatDate, onClose }) {
  return <Dialog title={`${order.number} · ${order.type}`} onClose={onClose} className="report-drawer odr-dialog" keepFocusOnOutsideClick>
    <dl className="odr-facts">
      <div><dt>Order date</dt><dd>{formatDate(order.date)}</dd></div>
      <div><dt>Status</dt><dd>{order.status}</dd></div>
      <div><dt>Gross Total</dt><dd>{money(order.gross)}</dd></div>
      <div><dt>Actual</dt><dd>{money(order.actual)}</dd></div>
      <div><dt>Paid</dt><dd>{money(order.paid)}</dd></div>
      <div><dt>Due</dt><dd>{money(order.due)}</dd></div>
      <div><dt>Credit Notes</dt><dd>{money(order.creditTotal)}</dd></div>
    </dl>
    <Sections details={order.details} />
    <section className="odr-section">
      <h3>Shipment</h3>
      {order.shipping && order.shipping !== 'Unavailable'
        ? <dl className="odr-facts">{shipmentFields(order.shipping, formatDate).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        : <p>{order.shipping || '—'}</p>}
    </section>
    <History title="Payment transactions" columns={['Date', 'Amount', 'Mode', 'Reference', 'Verification']}
      rows={order.transactions?.map((item) => [formatDate(item.date), money(item.amount), item.mode || '—', item.reference || '—', item.verification])} />
    <History title="Credit notes" columns={['Number', 'Date', 'Amount', 'Status']}
      rows={order.credits?.map((item) => [item.number, formatDate(item.date), money(item.amount), item.status])} />
  </Dialog>;
}

function Report() {
  const { date: formatDate } = useAdminDateFormatters();
  const [filters, setFilters] = useState(EMPTY);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [options, setOptions] = useState({ mrs: [], doctors: [], zones: [], headquarters: [], areas: [] });
  const [optionsError, setOptionsError] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [details, setDetails] = useState(null);
  const [scope, setScope] = useState('filtered');
  const [format, setFormat] = useState('xlsx');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const headerCheck = useRef(null);
  const exportAbort = useRef(null);

  // Any filter change restarts paging and drops the cross-page selection.
  const change = (patch) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1); setSelected(new Set()); setExportError('');
  };
  useEffect(() => {
    const term = search.trim();
    if (term === filters.search) return undefined;
    const timer = window.setTimeout(() => change({ search: term }), 400);
    return () => window.clearTimeout(timer);
  }, [search, filters.search]);

  useEffect(() => {
    const controller = new AbortController();
    setOptionsError('');
    mrReportRequest('/options', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOptions(data); })
      .catch((failure) => { if (!controller.signal.aborted) setOptionsError(failure.message); });
    return () => controller.abort();
  }, [revision]);

  const query = JSON.stringify([filters, page, pageSize, revision]);
  useEffect(() => {
    const controller = new AbortController();
    setError(''); setDetails(null);
    mrReportRequest('', { params: { ...filters, offset: (page - 1) * pageSize, limit: pageSize }, signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        const last = Math.max(1, Math.ceil(data.total / pageSize));
        if (page > last) setPage(last);
        else setResult({ ...data, query });
      })
      .catch((failure) => { if (!controller.signal.aborted) { setResult(null); setError(failure.message); } });
    return () => controller.abort();
  }, [query]);
  useEffect(() => () => exportAbort.current?.abort(), []);

  const current = result?.query === query ? result : null;
  const loading = !current && !error;
  const rows = current?.items || [];
  const total = current?.total || 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const pageSelected = rows.filter((row) => selected.has(row.key)).length;
  useEffect(() => {
    if (headerCheck.current) headerCheck.current.indeterminate = pageSelected > 0 && pageSelected < rows.length;
  });

  const toggle = (keys, on) => setSelected((previous) => {
    const next = new Set(previous);
    keys.forEach((key) => (on ? next.add(key) : next.delete(key)));
    return next;
  });
  const searchPending = search.trim() !== filters.search;
  const exportDisabled = exporting || (scope !== 'all' && (searchPending || !current)) || (scope === 'selected' && !selected.size);
  const download = async () => {
    setExportError(''); setExporting(true);
    const controller = new AbortController();
    exportAbort.current = controller;
    try {
      const sent = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== ''));
      const blob = await mrReportRequest('/export', {
        body: { format, scope, filters: scope === 'all' ? {} : sent, keys: scope === 'selected' ? [...selected] : [] },
        signal: controller.signal,
      });
      downloadServerBlob(blob, `evexia-mr-report.${format}`);
    } catch (failure) {
      if (!controller.signal.aborted) setExportError(failure.message);
    } finally {
      if (!controller.signal.aborted) setExporting(false);
    }
  };

  const amount = (key, label) => ({ key, label, align: 'right', render: (row) => money(row[key]) });
  const columns = [
    { key: 'select', label: <input ref={headerCheck} type="checkbox" aria-label="Select this page" checked={rows.length > 0 && pageSelected === rows.length} disabled={!rows.length} onChange={(event) => toggle(rows.map((row) => row.key), event.target.checked)} />,
      render: (row) => <input type="checkbox" aria-label={`Select order ${row.number}`} checked={selected.has(row.key)} onChange={(event) => toggle([row.key], event.target.checked)} /> },
    serialColumn,
    { key: 'order', label: 'Order', render: (row) => <span className="report-stack mrr-stack"><strong>{row.number}</strong><span>{formatDate(row.date)}</span><span>{row.type}</span><span>{row.status}</span></span> },
    { key: 'mr', label: 'MR', render: (row) => <Person value={row.mr} /> },
    { key: 'patient', label: 'Patient', render: (row) => <People values={row.patients} /> },
    { key: 'doctor', label: 'Doctor', render: (row) => <Person value={row.doctor} /> },
    amount('gross', 'Gross Total'),
    amount('actual', 'Actual'),
    amount('paid', 'Paid'),
    amount('due', 'Due'),
    amount('creditTotal', 'Credit Notes'),
    { key: 'shipping', label: 'Shipping', render: (row) => <Shipping value={row.shipping} formatDate={formatDate} /> },
    { key: 'details', label: 'Details', render: (row) => <button type="button" className="admin-icon-button" aria-label={`View details of order ${row.number}`} title="Details" onClick={() => setDetails(row)} data-testid={`button-mr-report-${row.key}`}><Eye size={16} aria-hidden="true" /></button> },
  ];

  const summary = current?.summary;
  const cards = [
    ['count', 'Count', summary && (summary.orderCount == null ? 'Unavailable' : formatCount(summary.orderCount))],
    ['revenue', 'Revenue', summary && money(summary.revenue)],
    ['due', 'Due', summary && money(summary.due)],
    ['paid', 'Paid', summary && money(summary.paid)],
  ];
  const headquarters = options.headquarters.filter((item) => !filters.zone_id || item.zoneId === filters.zone_id);
  const areas = options.areas.filter((item) => (filters.hq_id ? item.hqId === filters.hq_id : headquarters.some((hq) => hq.id === item.hqId)));
  const select = (key, label, list, patch) => <div className="report-field">
    <label htmlFor={`mrr-${key}`}>{label}</label>
    <SearchableSelect id={`mrr-${key}`} label={label} value={filters[key]} options={list} placeholder="All" viewportMenu testId={`select-mr-report-${key}`}
      onChange={(value) => change(patch ? patch(value || '') : { [key]: value || '' })} />
  </div>;

  return <div className="report-page odr mrr">
    <ReportHeading title={REPORT_NAME} />
    <section className="odr-cards" aria-label="Totals" aria-busy={loading}>
      {cards.map(([key, label, value]) => <div className="order-count-summary__card" key={key} data-testid={`card-mr-report-${key}`}>
        <strong>{value ?? '—'}</strong><span>{label}</span>
      </div>)}
    </section>
    <section className="admin-panel report-panel">
        <ReportFilters onRefresh={() => setRevision((value) => value + 1)} refreshLabel="Refresh orders"
          onReset={() => { setSearch(''); change(EMPTY); }}
          search={search} onSearchChange={setSearch} searchLabel="Search order ID, patient, MR or doctor" searchPlaceholder="Search order, patient, MR or doctor" searchTestId="input-mr-report-search">
          {select('mr_id', 'MR', named(options.mrs))}
          {select('order_type', 'Order Type', TYPES)}
          {select('zone_id', 'Zone', named(options.zones), (value) => ({ zone_id: value, hq_id: '', area_id: '' }))}
          {select('hq_id', 'HQ', named(headquarters), (value) => ({ hq_id: value, area_id: '' }))}
          {select('area_id', 'Area', named(areas))}
          {select('doctor_id', 'Doctor', named(options.doctors))}
          <div className="report-field"><label htmlFor="mrr-from">From</label><input id="mrr-from" type="date" value={filters.date_from} max={filters.date_to || undefined} onChange={(event) => change({ date_from: event.target.value })} /></div>
          <div className="report-field"><label htmlFor="mrr-to">To</label><input id="mrr-to" type="date" value={filters.date_to} min={filters.date_from || undefined} onChange={(event) => change({ date_to: event.target.value })} /></div>
        </ReportFilters>
      <div className="report-extras">
        {optionsError && <p role="alert" className="report-error">{optionsError}</p>}
        <ReportExportGate slug="mr-report">
        <div className="report-export">
          <select className="admin-select" aria-label="Export rows" value={scope} onChange={(event) => setScope(event.target.value)}>
            {SCOPES.map(([value, label]) => <option key={value} value={value}>{value === 'selected' ? `${label} (${selected.size})` : label}</option>)}
          </select>
          <select className="admin-select" aria-label="Export format" value={format} onChange={(event) => setFormat(event.target.value)}>
            {['pdf', 'xlsx', 'csv'].map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}
          </select>
          <button type="button" className="admin-button" disabled={exportDisabled} onClick={download} data-testid="button-export-mr-report"><Download size={15} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export'}</button>
          {selected.size > 0 && <button type="button" className="admin-button admin-button--secondary" onClick={() => setSelected(new Set())}>Clear selection</button>}
        </div>
        </ReportExportGate>
        {exportError && <p role="alert" className="report-error">{exportError}</p>}
      </div>
      {error ? <div className="report-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((value) => value + 1)}>Retry</button></div> : <>
        <div className="report-table">
          <DataTable columns={columns} rows={rows} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(row) => row.key} label="MR Report orders" testIdPrefix="mr-report"
            empty={<p className="report-state">No orders</p>} />
        </div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label="orders" testId="mr-report-count" pending={loading}
          onPageChange={(next) => { if (!loading && next >= 1 && next <= pageCount) setPage(next); }} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </>}
    </section>
    {details && <Details order={details} formatDate={formatDate} onClose={() => setDetails(null)} />}
  </div>;
}

export default function MRReport() {
  const session = useAdminSession();
  const allowed = session.status === 'authenticated' && canReadResource(session.user, 'report_mr');
  return <AdminLayout title={REPORT_NAME}>{allowed
    ? <Report key={`${session.user.id}/${sessionEpoch()}`} />
    : <section className="admin-panel report-state" role="alert">Access denied</section>}</AdminLayout>;
}
