import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import OrderListingFilters from '../../components/admin/OrderListingFilters.jsx';
import { ReportHeading, serialColumn } from '../../components/admin/ReportLayout.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { canReadResource } from '../../auth/capabilities.js';
import ReportExportGate from '../../components/admin/ReportExportGate.jsx';
import { salesTargetReportRequest, sessionEpoch } from '../../auth/adminSession.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { formatCount } from '../../services/serverAdminDashboard.js';
import { money, named, Person, TYPES } from './OrderDetailsReport.jsx';
import { reportName } from '../../services/reportCatalogue.js';
import '../../components/admin/ReportLayout.css';
import '../../components/orders/orderCountSummary.css';
import './OrderDetailsReport.css';

const REPORT_NAME = reportName('sales-target-report');

const EMPTY = { mr_id: '', order_type: '', zone_id: '', hq_id: '', area_id: '', year: '', period: '', date_from: '', date_to: '' };
const QUARTERS = [['Q1', 'Q1 (Apr–Jun)'], ['Q2', 'Q2 (Jul–Sep)'], ['Q3', 'Q3 (Oct–Dec)'], ['Q4', 'Q4 (Jan–Mar)']].map(([value, label]) => ({ value, label }));
const SCOPES = [['all', 'All MRs'], ['filtered', 'Filtered result'], ['selected', 'Selected rows']];
const fy = (year) => `FY ${year}-${String(Number(year) + 1).slice(-2)}`;

// A date range applies only once both dates are chosen; it then replaces the year and quarter.
function applied(filters) {
  const range = filters.date_from && filters.date_to;
  const unused = range ? ['year', 'period'] : ['date_from', 'date_to'];
  return Object.fromEntries(Object.entries(filters).filter(([key, value]) => value !== '' && !unused.includes(key)));
}

function Report() {
  const { date: formatDate } = useAdminDateFormatters();
  const [filters, setFilters] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [options, setOptions] = useState({ mrs: [], zones: [], headquarters: [], areas: [], years: [], currentYear: null });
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
    const controller = new AbortController();
    setOptionsError('');
    salesTargetReportRequest('/options', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOptions(data); })
      .catch((failure) => { if (!controller.signal.aborted) setOptionsError(failure.message); });
    return () => controller.abort();
  }, [revision]);

  const sent = applied(filters);
  const query = JSON.stringify([sent, page, pageSize, revision]);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    salesTargetReportRequest('', { params: { ...sent, offset: (page - 1) * pageSize, limit: pageSize }, signal: controller.signal })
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
  const exportDisabled = exporting || (scope !== 'all' && !current) || (scope === 'selected' && !selected.size);
  const download = async () => {
    setExportError(''); setExporting(true);
    const controller = new AbortController();
    exportAbort.current = controller;
    try {
      const blob = await salesTargetReportRequest('/export', {
        body: { format, scope, filters: scope === 'all' ? {} : sent, keys: scope === 'selected' ? [...selected] : [] },
        signal: controller.signal,
      });
      downloadServerBlob(blob, `evexia-sales-target-report.${format}`);
    } catch (failure) {
      if (!controller.signal.aborted) setExportError(failure.message);
    } finally {
      if (!controller.signal.aborted) setExporting(false);
    }
  };

  const list = (key, label) => ({ key, label, render: (row) => row[key].join(', ') || '—' });
  const amount = (key, label, empty) => ({ key, label, align: 'right', render: (row) => (row[key] == null && empty ? empty : money(row[key])) });
  const columns = [
    { key: 'select', label: <input ref={headerCheck} type="checkbox" aria-label="Select this page" checked={rows.length > 0 && pageSelected === rows.length} disabled={!rows.length} onChange={(event) => toggle(rows.map((row) => row.key), event.target.checked)} />,
      render: (row) => <input type="checkbox" aria-label={`Select MR ${row.mr.name}`} checked={selected.has(row.key)} onChange={(event) => toggle([row.key], event.target.checked)} /> },
    serialColumn,
    { key: 'mr', label: 'MR', render: (row) => <Person value={row.mr} /> },
    list('zones', 'Zone'),
    list('headquarters', 'HQ'),
    list('areas', 'Areas'),
    amount('target', 'Target set', 'No target'),
    amount('achieved', 'Achieved'),
    amount('totalSales', 'Total sales'),
  ];

  const summary = current?.summary;
  const cards = [
    ['mrs', 'Number of MRs', summary && formatCount(summary.mrCount)],
    ['target', 'Target', summary && (summary.target == null ? 'No target' : money(summary.target))],
    ['achieved', 'Achieved', summary && money(summary.achieved)],
    ['orders', 'Orders count', summary && formatCount(summary.orderCount)],
  ];
  const headquarters = options.headquarters.filter((item) => !filters.zone_id || item.zoneId === filters.zone_id);
  const areas = options.areas.filter((item) => (filters.hq_id ? item.hqId === filters.hq_id : headquarters.some((hq) => hq.id === item.hqId)));
  const years = options.years.filter((year) => year !== options.currentYear).map((year) => ({ value: String(year), label: fy(year) }));
  const currentYearLabel = options.currentYear ? `${fy(options.currentYear)} (current)` : 'Current financial year';
  const range = Boolean(filters.date_from && filters.date_to);
  const yearLabel = filters.year ? fy(filters.year) : currentYearLabel;
  const periodNotice = range
    ? `Date range in effect: ${formatDate(filters.date_from)} to ${formatDate(filters.date_to)}. Financial year and quarter are not applied. Target covers every quarter the range touches.`
    : `In effect: ${yearLabel}, ${filters.period || 'Full year'}.${filters.date_from || filters.date_to ? ' Choose both From and To to apply a date range.' : ''}`;
  const select = (key, label, choices, patch, placeholder = 'All') => <div className="report-field">
    <label htmlFor={`str-${key}`}>{label}</label>
    <SearchableSelect id={`str-${key}`} label={label} value={filters[key]} options={choices} placeholder={placeholder} viewportMenu testId={`select-sales-target-report-${key}`}
      onChange={(value) => change(patch ? patch(value || '') : { [key]: value || '' })} />
  </div>;

  return <div className="report-page odr">
    <ReportHeading title={REPORT_NAME} />
    <section className="odr-cards" aria-label="Totals" aria-busy={loading}>
      {cards.map(([key, label, value]) => <div className="order-count-summary__card" key={key} data-testid={`card-sales-target-report-${key}`}>
        <strong>{value ?? '—'}</strong><span>{label}</span>
      </div>)}
    </section>
    <section className="admin-panel report-panel">
      <OrderListingFilters compactToolbar onRefresh={() => setRevision((value) => value + 1)} refreshLabel="Refresh report" onReset={() => change(EMPTY)}>
        {select('mr_id', 'MR', named(options.mrs))}
        {select('order_type', 'Order Type', TYPES)}
        {select('zone_id', 'Zone', named(options.zones), (value) => ({ zone_id: value, hq_id: '', area_id: '' }))}
        {select('hq_id', 'HQ', named(headquarters), (value) => ({ hq_id: value, area_id: '' }))}
        {select('area_id', 'Area', named(areas))}
        {select('year', 'Financial year', years, (value) => ({ year: value, date_from: '', date_to: '' }), currentYearLabel)}
        {select('period', 'Quarter', QUARTERS, (value) => ({ period: value, date_from: '', date_to: '' }), 'Full year')}
        <div className="report-field"><label htmlFor="str-from">From</label><input id="str-from" type="date" value={filters.date_from} max={filters.date_to || undefined} onChange={(event) => change({ date_from: event.target.value })} /></div>
        <div className="report-field"><label htmlFor="str-to">To</label><input id="str-to" type="date" value={filters.date_to} min={filters.date_from || undefined} onChange={(event) => change({ date_to: event.target.value })} /></div>
      </OrderListingFilters>
      <div className="report-extras">
        <p role="status">{periodNotice}</p>
        {current?.historyNote && <p role="note">{current.historyNote}</p>}
        {optionsError && <p role="alert" className="report-error">{optionsError}</p>}
        <ReportExportGate slug="sales-target-report">
        <div className="report-export">
          <select className="admin-select" aria-label="Export rows" value={scope} onChange={(event) => setScope(event.target.value)}>
            {SCOPES.map(([value, label]) => <option key={value} value={value}>{value === 'selected' ? `${label} (${selected.size})` : label}</option>)}
          </select>
          <select className="admin-select" aria-label="Export format" value={format} onChange={(event) => setFormat(event.target.value)}>
            {['pdf', 'xlsx', 'csv'].map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}
          </select>
          <button type="button" className="admin-button" disabled={exportDisabled} onClick={download} data-testid="button-export-sales-target-report"><Download size={15} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export'}</button>
          {selected.size > 0 && <button type="button" className="admin-button admin-button--secondary" onClick={() => setSelected(new Set())}>Clear selection</button>}
        </div>
        </ReportExportGate>
        {scope === 'all' && <p>All MRs ignores the filters and uses the current financial year, full year, all order types.</p>}
        {exportError && <p role="alert" className="report-error">{exportError}</p>}
      </div>
      {error ? <div className="report-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((value) => value + 1)}>Retry</button></div> : <>
        <div className="report-table">
          <DataTable columns={columns} rows={rows} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(row) => row.key} label="Sales Target Report MRs" testIdPrefix="sales-target-report"
            empty={<p className="report-state">No MRs</p>} />
        </div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label="MRs" testId="sales-target-report-count" pending={loading}
          onPageChange={(next) => { if (!loading && next >= 1 && next <= pageCount) setPage(next); }} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </>}
    </section>
  </div>;
}

export default function SalesTargetReport() {
  const session = useAdminSession();
  const allowed = session.status === 'authenticated' && canReadResource(session.user, 'report_sales_target');
  return <AdminLayout title={REPORT_NAME}>{allowed
    ? <Report key={`${session.user.id}/${sessionEpoch()}`} />
    : <section className="admin-panel report-state" role="alert">Access denied</section>}</AdminLayout>;
}
