import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import { ReportFilters, ReportHeading, serialColumn } from '../../components/admin/ReportLayout.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { canReadResource } from '../../auth/capabilities.js';
import ReportExportGate from '../../components/admin/ReportExportGate.jsx';
import { kitReportRequest, sessionEpoch } from '../../auth/adminSession.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { formatCount } from '../../services/serverAdminDashboard.js';
import { money, named, Person, SCOPES } from './OrderDetailsReport.jsx';
import { reportName } from '../../services/reportCatalogue.js';
import '../../components/orders/orderCountSummary.css';
import './OrderDetailsReport.css';
import './KitReport.css';

const REPORT_NAME = reportName('kit-report');

// The default, and what Reset returns to: approved orders.
const APPROVED = ['In process', 'Shipped', 'Delivered'];
const STATUSES = ['Confirmed', ...APPROVED, 'Rejected', 'Returned'].map((value) => ({ value, label: value }));
const EMPTY = { date_from: '', date_to: '', state: '', city: '', doctor_id: '', status: APPROVED, search: '' };
const plain = (value) => value || '—';
const same = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

function Facts({ items }) {
  return <dl className="kit-facts">{items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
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
  const [options, setOptions] = useState({ doctors: [], states: [], cities: [] });
  const [optionsError, setOptionsError] = useState('');
  const [selected, setSelected] = useState(() => new Set());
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
    kitReportRequest('/options', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOptions(data); })
      .catch((failure) => { if (!controller.signal.aborted) setOptionsError(failure.message); });
    return () => controller.abort();
  }, [revision]);

  const query = JSON.stringify([filters, page, pageSize, revision]);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    kitReportRequest('', { params: { ...filters, offset: (page - 1) * pageSize, limit: pageSize }, signal: controller.signal })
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
      const sent = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== '' && !(Array.isArray(value) && !value.length)));
      const blob = await kitReportRequest('/export', {
        body: { format, scope, filters: scope === 'all' ? {} : sent, keys: scope === 'selected' ? [...selected] : [] },
        signal: controller.signal,
      });
      downloadServerBlob(blob, `evexia-kit-report.${format}`);
    } catch (failure) {
      if (!controller.signal.aborted) setExportError(failure.message);
    } finally {
      if (!controller.signal.aborted) setExporting(false);
    }
  };

  const columns = [
    { key: 'select', label: <input ref={headerCheck} type="checkbox" aria-label="Select this page" checked={rows.length > 0 && pageSelected === rows.length} disabled={!rows.length} onChange={(event) => toggle(rows.map((row) => row.key), event.target.checked)} />,
      render: (row) => <input type="checkbox" aria-label={`Select order ${row.number}`} checked={selected.has(row.key)} onChange={(event) => toggle([row.key], event.target.checked)} /> },
    serialColumn,
    { key: 'order', label: 'Order Details', render: (row) => <div className="report-stack"><strong>{row.number}</strong><span>{formatDate(row.date)}</span><Facts items={[['Order for', row.orderFor]]} /></div> },
    { key: 'kit', label: 'KIT Details', render: (row) => <Facts items={[['Kit', plain(row.product)], ['Volume', plain(row.volume)], ['Quantity', plain(row.quantity)], ['Lancets', plain(row.lancets)], ['Applicators', plain(row.applicators)], ['Tray', plain(row.tray)], ['Order amount', money(row.amount)]]} /> },
    { key: 'mr', label: 'MR Details', render: (row) => <Person value={row.mr} /> },
    { key: 'doctor', label: 'Doctor Details', render: (row) => <><Person value={row.doctor} /><Facts items={[['City', plain(row.city)], ['State', plain(row.state)]]} /></> },
    { key: 'status', label: 'Order Status', render: (row) => row.status },
    { key: 'paymentStatus', label: 'Payment Status', render: (row) => row.paymentStatus },
    { key: 'payments', label: 'Payment Details', render: (row) => <div className="report-stack">
      <Facts items={[['Paid', money(row.paid)], ['Credited', money(row.credited)], ['Balance', money(row.balance)]]} />
      {!row.payments ? <span>Payments: Unavailable</span> : row.payments.map((payment, index) => <div className="kit-payment" key={index}>
        <Facts items={[['Date', formatDate(payment.date)], ['Amount', money(payment.amount)], ['Mode', plain(payment.mode)], ['Reference', plain(payment.reference)], ['Verification', payment.verification]]} />
      </div>)}
    </div> },
  ];

  const summary = current?.summary;
  const cards = [
    ['Order Count', summary && (summary.orderCount == null ? 'Unavailable' : formatCount(summary.orderCount))],
    ['Revenue', summary && money(summary.revenue)],
    ['Paid', summary && money(summary.paid)],
    ['Due', summary && money(summary.due)],
  ];
  // One entry per city name; State narrows the list.
  const cities = [...new Map(options.cities.filter((item) => !filters.state || same(item.state, filters.state))
    .map((item) => [item.city.toLocaleLowerCase(), { value: item.city, label: item.city }])).values()];
  const states = options.states.map((value) => ({ value, label: value }));
  const select = (key, label, list, patch) => <div className="report-field">
    <label htmlFor={`kit-${key}`}>{label}</label>
    <SearchableSelect id={`kit-${key}`} label={label} value={filters[key]} options={list} placeholder="All" viewportMenu testId={`select-kit-report-${key}`}
      onChange={(value) => change(patch ? patch(value || '') : { [key]: value || '' })} />
  </div>;

  return <div className="report-page odr kit">
    <ReportHeading title={REPORT_NAME} />
    <section className="odr-cards" aria-label="Totals" aria-busy={loading}>
      {cards.map(([label, value]) => <div className="order-count-summary__card" key={label} data-testid={`card-kit-report-${label.split(' ').pop().toLowerCase()}`}>
        <strong>{value ?? '—'}</strong><span>{label}</span>
      </div>)}
    </section>
    <section className="admin-panel report-panel">
        <ReportFilters onRefresh={() => setRevision((value) => value + 1)} refreshLabel="Refresh orders"
          onReset={() => { setSearch(''); change(EMPTY); }}
          search={search} onSearchChange={setSearch} searchLabel="Search order ID, doctor or MR name or ID" searchPlaceholder="Search order, doctor or MR" searchTestId="input-kit-report-search">
          <div className="report-field"><label htmlFor="kit-from">From</label><input id="kit-from" type="date" value={filters.date_from} max={filters.date_to || undefined} onChange={(event) => change({ date_from: event.target.value })} /></div>
          <div className="report-field"><label htmlFor="kit-to">To</label><input id="kit-to" type="date" value={filters.date_to} min={filters.date_from || undefined} onChange={(event) => change({ date_to: event.target.value })} /></div>
          {select('state', 'State', states, (value) => ({ state: value, city: '' }))}
          {select('city', 'City', cities)}
          {select('doctor_id', 'Doctor', named(options.doctors))}
          <div className="report-field">
            <label htmlFor="kit-status">Order Status</label>
            <SearchableSelect id="kit-status" label="Order Status" multiple values={filters.status} options={STATUSES} placeholder="All" viewportMenu testId="select-kit-report-status"
              onChange={(value) => change({ status: STATUSES.map((item) => item.value).filter((item) => (item === value) !== filters.status.includes(item)) })} />
          </div>
        </ReportFilters>
      <div className="report-extras">
        {optionsError && <p role="alert" className="report-error">{optionsError}</p>}
        <ReportExportGate slug="kit-report">
        <div className="report-export">
          <select className="admin-select" aria-label="Export rows" value={scope} onChange={(event) => setScope(event.target.value)}>
            {SCOPES.map(([value, label]) => <option key={value} value={value}>{value === 'selected' ? `${label} (${selected.size})` : label}</option>)}
          </select>
          <select className="admin-select" aria-label="Export format" value={format} onChange={(event) => setFormat(event.target.value)}>
            {['pdf', 'xlsx', 'csv'].map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}
          </select>
          <button type="button" className="admin-button" disabled={exportDisabled} onClick={download} data-testid="button-export-kit-report"><Download size={15} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export'}</button>
          {selected.size > 0 && <button type="button" className="admin-button admin-button--secondary" onClick={() => setSelected(new Set())}>Clear selection</button>}
        </div>
        </ReportExportGate>
        {exportError && <p role="alert" className="report-error">{exportError}</p>}
      </div>
      {error ? <div className="report-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((value) => value + 1)}>Retry</button></div> : <>
        <div className="report-table">
          <DataTable columns={columns} rows={rows} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(row) => row.key} label="KIT Report" testIdPrefix="kit-report"
            empty={<p className="report-state">No orders</p>} />
        </div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label="orders" testId="kit-report-count" pending={loading}
          onPageChange={(next) => { if (!loading && next >= 1 && next <= pageCount) setPage(next); }} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </>}
    </section>
  </div>;
}

export default function KitReport() {
  const session = useAdminSession();
  const allowed = session.status === 'authenticated' && canReadResource(session.user, 'report_kit');
  return <AdminLayout title={REPORT_NAME}>{allowed
    ? <Report key={`${session.user.id}/${sessionEpoch()}`} />
    : <section className="admin-panel report-state" role="alert">Access denied</section>}</AdminLayout>;
}
