import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import { ReportFilters, ReportHeading, serialColumn } from '../../components/admin/ReportLayout.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { canReadResource } from '../../auth/capabilities.js';
import ReportExportGate from '../../components/admin/ReportExportGate.jsx';
import { gstReportRequest, sessionEpoch } from '../../auth/adminSession.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { formatCount } from '../../services/serverAdminDashboard.js';
import { money, named, Person, SCOPES, TYPES } from './OrderDetailsReport.jsx';
import { reportName } from '../../services/reportCatalogue.js';
import '../../components/orders/orderCountSummary.css';
import './OrderDetailsReport.css';
import './GstReport.css';

const REPORT_NAME = reportName('gst');

const TABS = [['sales', 'Sales GST'], ['purchases', 'Purchase GST']];
const SALES_TYPES = TYPES.filter((type) => type.value === 'IT' || type.value === 'Kit');
const COMPONENTS = [['cgst', 'CGST'], ['sgst', 'SGST'], ['utgst', 'UTGST'], ['igst', 'IGST']];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const month = (value) => `${MONTHS[Number(value.slice(5, 7)) - 1]} ${value.slice(0, 4)}`;
const count = (value) => (value == null ? 'Unavailable' : formatCount(value));
const amount = (key, label) => ({ key, label, align: 'right', render: (row) => money(row[key]) });
const marked = (label, incomplete) => (incomplete ? `${label} (incomplete)` : label);

const VIEWS = {
  sales: {
    empty: { date_from: '', date_to: '', order_type: '', mr_id: '', doctor_id: '', zone_id: '', hq_id: '', area_id: '', search: '' },
    noun: 'orders',
    searchLabel: 'Search order ID, invoice number, IRN, doctor or MR',
    searchPlaceholder: 'Search order, invoice, IRN, doctor or MR',
    cards: (summary) => [
      ['orders', 'Orders', count(summary?.orderCount)],
      ['taxable', marked('Taxable amount', summary?.missing), money(summary?.taxable)],
      ['gst', marked('GST amount', summary?.missing), money(summary?.gst)],
      ['total', marked('Order total', summary?.missing), money(summary?.total)],
      ['missing', 'Orders without saved GST', count(summary?.missing)],
    ],
    monthly: [
      { key: 'month', label: 'Month', render: (row) => month(row.month) },
      { key: 'type', label: 'Order type', render: (row) => row.type },
      { key: 'orderCount', label: 'Orders', align: 'right', render: (row) => count(row.orderCount) },
      amount('taxable', 'Taxable amount'), amount('gst', 'GST amount'),
      { key: 'missing', label: 'Orders without saved GST', align: 'right', render: (row) => count(row.missing) },
    ],
    columns: (formatDate) => [
      { key: 'date', label: 'Order date', render: (row) => formatDate(row.date) },
      { key: 'number', label: 'Order ID', render: (row) => row.number },
      { key: 'invoice', label: 'Invoice number', render: (row) => row.invoice || '—' },
      { key: 'irn', label: 'IRN', render: (row) => row.irn || '—' },
      { key: 'type', label: 'Type', render: (row) => row.type },
      { key: 'billed', label: 'Doctor or MR billed', render: (row) => <Person value={row.billed} /> },
      { key: 'mr', label: 'MR', render: (row) => (row.mr || !row.readable ? <Person value={row.mr} /> : '—') },
      { key: 'status', label: 'Status', render: (row) => row.status },
      amount('taxable', 'Taxable amount'),
      { key: 'gstRate', label: 'GST %', align: 'right', render: (row) => (row.gstRate === 'Unavailable' ? row.gstRate : `${row.gstRate}%`) },
      amount('gst', 'GST amount'), amount('discount', 'Discount'), amount('total', 'Order total'),
    ],
  },
  purchases: {
    empty: { date_from: '', date_to: '', vendor_id: '', location_id: '', search: '' },
    noun: 'purchase orders',
    searchLabel: 'Search PO number, vendor, GSTIN or location',
    searchPlaceholder: 'Search PO, vendor, GSTIN or location',
    cards: (summary) => [
      ['orders', 'Purchase orders', count(summary?.orderCount)],
      ['taxable', 'Taxable amount', money(summary?.taxable)],
      ...COMPONENTS.map(([key, label]) => [key, marked(label, summary?.missingSplit), money(summary?.[key])]),
      ['gst', 'Total GST', money(summary?.gst)],
      ['total', 'Order total', money(summary?.total)],
    ],
    monthly: [
      { key: 'month', label: 'Month', render: (row) => month(row.month) },
      { key: 'orderCount', label: 'Purchase orders', align: 'right', render: (row) => count(row.orderCount) },
      amount('taxable', 'Taxable amount'), ...COMPONENTS.map(([key, label]) => amount(key, label)),
      amount('gst', 'Total GST'), amount('total', 'Order total'),
      { key: 'missingSplit', label: 'Without tax split', align: 'right', render: (row) => count(row.missingSplit) },
    ],
    columns: (formatDate) => [
      { key: 'date', label: 'PO date', render: (row) => formatDate(row.date) },
      { key: 'number', label: 'PO number', render: (row) => row.number },
      { key: 'vendor', label: 'Vendor', render: (row) => row.vendor },
      { key: 'gstin', label: 'Vendor GSTIN', render: (row) => row.gstin || 'Unavailable' },
      { key: 'place', label: 'Place of supply', render: (row) => row.place || 'Unavailable' },
      { key: 'location', label: 'Location', render: (row) => row.location },
      { key: 'receiving', label: 'Receiving status', render: (row) => row.receiving },
      amount('taxable', 'Taxable amount'), ...COMPONENTS.map(([key, label]) => amount(key, label)),
      amount('gst', 'Total GST'), amount('total', 'Order total'),
    ],
  },
};

function View({ kind, options, optionsError, onRefresh, revision }) {
  const view = VIEWS[kind];
  const { date: formatDate } = useAdminDateFormatters();
  const [filters, setFilters] = useState(view.empty);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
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

  const query = JSON.stringify([filters, page, pageSize, revision]);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    gstReportRequest(`/${kind}`, { params: { ...filters, offset: (page - 1) * pageSize, limit: pageSize }, signal: controller.signal })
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
      const blob = await gstReportRequest('/export', {
        body: { report: kind, format, scope, filters: scope === 'all' ? {} : sent, keys: scope === 'selected' ? [...selected] : [] },
        signal: controller.signal,
      });
      downloadServerBlob(blob, `evexia-${kind}-gst.${format}`);
    } catch (failure) {
      if (!controller.signal.aborted) setExportError(failure.message);
    } finally {
      if (!controller.signal.aborted) setExporting(false);
    }
  };

  const columns = [
    { key: 'select', label: <input ref={headerCheck} type="checkbox" aria-label="Select this page" checked={rows.length > 0 && pageSelected === rows.length} disabled={!rows.length} onChange={(event) => toggle(rows.map((row) => row.key), event.target.checked)} />,
      render: (row) => <input type="checkbox" aria-label={`Select ${row.number}`} checked={selected.has(row.key)} onChange={(event) => toggle([row.key], event.target.checked)} /> },
    serialColumn,
    ...view.columns(formatDate),
  ];

  const summary = current?.summary;
  const id = (key) => `gst-${kind}-${key}`;
  const select = (key, label, list, patch) => <div className="report-field">
    <label htmlFor={id(key)}>{label}</label>
    <SearchableSelect id={id(key)} label={label} value={filters[key]} options={list} placeholder="All" viewportMenu testId={`select-${id(key)}`}
      onChange={(value) => change(patch ? patch(value || '') : { [key]: value || '' })} />
  </div>;
  const dateField = (key, label, limits) => <div className="report-field">
    <label htmlFor={id(key)}>{label}</label>
    <input id={id(key)} type="date" value={filters[key]} {...limits} onChange={(event) => change({ [key]: event.target.value })} />
  </div>;
  const headquarters = options.headquarters.filter((item) => !filters.zone_id || item.zoneId === filters.zone_id);
  const areas = options.areas.filter((item) => (filters.hq_id ? item.hqId === filters.hq_id : headquarters.some((hq) => hq.id === item.hqId)));

  return <>
    <section className="odr-cards" aria-label="Totals" aria-busy={loading}>
      {view.cards(summary).map(([key, label, value]) => <div className="order-count-summary__card" key={key} data-testid={`card-${id(key)}`}>
        <strong>{summary ? value : '—'}</strong><span>{label}</span>
      </div>)}
    </section>
    <section className="admin-panel report-panel">
      <ReportFilters onRefresh={onRefresh} refreshLabel="Refresh GST report"
        onReset={() => { setSearch(''); change(view.empty); }}
        search={search} onSearchChange={setSearch} searchLabel={view.searchLabel} searchPlaceholder={view.searchPlaceholder} searchTestId={`input-${id('search')}`}>
        {dateField('date_from', 'From', { max: filters.date_to || undefined })}
        {dateField('date_to', 'To', { min: filters.date_from || undefined })}
        {kind === 'sales' ? <>
          {select('order_type', 'Order Type', SALES_TYPES)}
          {select('mr_id', 'MR', named(options.mrs))}
          {select('doctor_id', 'Doctor', named(options.doctors))}
          {select('zone_id', 'Zone', named(options.zones), (value) => ({ zone_id: value, hq_id: '', area_id: '' }))}
          {select('hq_id', 'HQ', named(headquarters), (value) => ({ hq_id: value, area_id: '' }))}
          {select('area_id', 'Area', named(areas))}
        </> : <>
          {select('vendor_id', 'Vendor', named(options.vendors))}
          {select('location_id', 'Location', named(options.locations))}
        </>}
      </ReportFilters>
      <div className="report-extras">
        {optionsError && <p role="alert" className="report-error">{optionsError}</p>}
        <ReportExportGate slug="gst">
        <div className="report-export">
          <select className="admin-select" aria-label="Export rows" value={scope} onChange={(event) => setScope(event.target.value)}>
            {SCOPES.map(([value, label]) => <option key={value} value={value}>{value === 'selected' ? `${label} (${selected.size})` : label}</option>)}
          </select>
          <select className="admin-select" aria-label="Export format" value={format} onChange={(event) => setFormat(event.target.value)}>
            {['pdf', 'xlsx', 'csv'].map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}
          </select>
          <button type="button" className="admin-button" disabled={exportDisabled} onClick={download} data-testid={`button-export-${id('report')}`}><Download size={15} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export'}</button>
          {selected.size > 0 && <button type="button" className="admin-button admin-button--secondary" onClick={() => setSelected(new Set())}>Clear selection</button>}
        </div>
        </ReportExportGate>
        {exportError && <p role="alert" className="report-error">{exportError}</p>}
      </div>
      {error ? <div className="report-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={onRefresh}>Retry</button></div> : <>
        {current?.monthly.length > 0 && <div className="gst-monthly report-table">
          <h2>Monthly summary</h2>
          <DataTable columns={view.monthly} rows={current.monthly} rowKey={(row) => `${row.month}-${row.type || ''}`} label="Monthly GST summary" testIdPrefix={id('month')} />
        </div>}
        <div className="report-table">
          <DataTable columns={columns} rows={rows} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(row) => row.key} label={`GST by ${view.noun}`} testIdPrefix={id('row')}
            empty={<p className="report-state">No {view.noun}</p>} />
        </div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label={view.noun} testId={id('count')} pending={loading}
          onPageChange={(next) => { if (!loading && next >= 1 && next <= pageCount) setPage(next); }} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </>}
    </section>
  </>;
}

const NO_OPTIONS = { mrs: [], doctors: [], zones: [], headquarters: [], areas: [], vendors: [], locations: [] };

function Report() {
  const [tab, setTab] = useState('sales');
  // A tab keeps its own filters and selection once opened.
  const [opened, setOpened] = useState(['sales']);
  const [revision, setRevision] = useState(0);
  const [options, setOptions] = useState(NO_OPTIONS);
  const [optionsError, setOptionsError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setOptionsError('');
    gstReportRequest('/options', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOptions(data); })
      .catch((failure) => { if (!controller.signal.aborted) setOptionsError(failure.message); });
    return () => controller.abort();
  }, [revision]);

  const open = (key) => { setTab(key); setOpened((keys) => (keys.includes(key) ? keys : [...keys, key])); };
  const move = (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const next = TABS[1 - TABS.findIndex(([key]) => key === tab)][0];
    open(next);
    document.getElementById(`gst-tab-${next}`)?.focus();
  };

  return <div className="report-page odr gst">
    <ReportHeading title={REPORT_NAME} />
    <div className="gst-tabs" role="tablist" aria-label="GST report views">
      {TABS.map(([key, label]) => <button key={key} id={`gst-tab-${key}`} type="button" role="tab" aria-selected={tab === key} aria-controls={`gst-panel-${key}`} tabIndex={tab === key ? 0 : -1} className="gst-tab" onClick={() => open(key)} onKeyDown={move} data-testid={`tab-gst-${key}`}>{label}</button>)}
    </div>
    {TABS.map(([key]) => <div key={key} id={`gst-panel-${key}`} role="tabpanel" aria-labelledby={`gst-tab-${key}`} hidden={tab !== key}>
      {opened.includes(key) && <View kind={key} options={options} optionsError={optionsError} revision={revision} onRefresh={() => setRevision((value) => value + 1)} />}
    </div>)}
  </div>;
}

export default function GstReport() {
  const session = useAdminSession();
  const allowed = session.status === 'authenticated' && canReadResource(session.user, 'report_gst');
  return <AdminLayout title={REPORT_NAME}>{allowed
    ? <Report key={`${session.user.id}/${sessionEpoch()}`} />
    : <section className="admin-panel report-state" role="alert">Access denied</section>}</AdminLayout>;
}
