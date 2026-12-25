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
import { allergenDemandReportRequest, sessionEpoch } from '../../auth/adminSession.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { formatCount } from '../../services/serverAdminDashboard.js';
import '../../components/orders/orderCountSummary.css';
import './OrderDetailsReport.css';
import { reportName } from '../../services/reportCatalogue.js';
import './AllergenDemandReport.css';

const TITLE = reportName('allergen-demand');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (value) => `${MONTHS[Number(value.slice(5, 7)) - 1]} ${value.slice(0, 4)}`;
const VIEWS = [
  { key: 'allergen', label: 'Allergen', noun: 'allergens', columns: [['name', 'Allergen'], ['category', 'Category']] },
  { key: 'category', label: 'Category', noun: 'categories', columns: [['name', 'Category']] },
  { key: 'territory', label: 'Territory', noun: 'territory groups', columns: [['zone', 'Zone'], ['hq', 'HQ'], ['area', 'Area']] },
];

// The default, and what Reset returns to: the last 12 months, India time.
function defaults() {
  const today = new Date(Date.now() + 330 * 60000);
  const month = (back) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
  return { month_from: month(11), month_to: month(0), category_id: '', allergen_id: '', zone: '', hq: '', area: '', search: '' };
}

// One choice per saved group; equal names of different records show their parent.
function choices(territories, level, parent) {
  const found = [...new Map(territories.map((item) => [item[level].value, { ...item[level], parent: parent ? item[parent].label : '' }])).values()];
  return found
    .map((item) => ({ value: item.value, label: item.parent && found.filter((other) => other.label === item.label).length > 1 ? `${item.label} (${item.parent})` : item.label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

function Report() {
  const [view, setView] = useState('allergen');
  const [filters, setFilters] = useState(defaults);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [options, setOptions] = useState({ allergens: [], categories: [], territories: [] });
  // A chosen filter stays readable when a new period no longer lists it.
  const [chosen, setChosen] = useState({});
  const [format, setFormat] = useState('xlsx');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const exportAbort = useRef(null);
  const layout = VIEWS.find((item) => item.key === view);

  // Any filter change restarts paging.
  const change = (patch) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1); setExportError('');
  };
  useEffect(() => {
    const term = search.trim();
    if (term === filters.search) return undefined;
    const timer = window.setTimeout(() => change({ search: term }), 400);
    return () => window.clearTimeout(timer);
  }, [search, filters.search]);

  const query = JSON.stringify([view, filters, page, pageSize, revision]);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    allergenDemandReportRequest('', { params: { ...filters, view, offset: (page - 1) * pageSize, limit: pageSize }, signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setOptions(data.options);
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
  const exportDisabled = exporting || search.trim() !== filters.search || !current || !total;
  const download = async () => {
    setExportError(''); setExporting(true);
    const controller = new AbortController();
    exportAbort.current = controller;
    try {
      const sent = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== ''));
      const blob = await allergenDemandReportRequest('/export', { body: { format, view, filters: sent }, signal: controller.signal });
      downloadServerBlob(blob, `evexia-allergen-demand-report.${format}`);
    } catch (failure) {
      if (!controller.signal.aborted) setExportError(failure.message);
    } finally {
      if (!controller.signal.aborted) setExporting(false);
    }
  };

  const open = (key) => { setView(key); setPage(1); setExportError(''); };
  const move = (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : VIEWS.length - 1;
    const next = VIEWS[(VIEWS.indexOf(layout) + step) % VIEWS.length].key;
    open(next);
    document.getElementById(`demand-tab-${next}`)?.focus();
  };

  const columns = [
    serialColumn,
    ...layout.columns.map(([key, label]) => ({ key, label, render: (row) => row[key] })),
    // Months show as soon as a result exists; loading keeps the label columns only.
    ...(current?.months || []).map((value, index) => ({ key: `m-${value}`, label: monthLabel(value), align: 'right', className: 'demand-count', render: (row) => formatCount(row.counts[index]) })),
    { key: 'total', label: 'Period total', align: 'right', className: 'demand-count', render: (row) => formatCount(row.total) },
  ];

  const summary = current?.summary;
  const select = (key, label, list, patch) => {
    const value = filters[key];
    const kept = value && !list.some((item) => item.value === value) && chosen[key]?.value === value ? [chosen[key], ...list] : list;
    return <div className="report-field">
      <label htmlFor={`demand-${key}`}>{label}</label>
      <SearchableSelect id={`demand-${key}`} label={label} value={value} options={kept} placeholder="All" viewportMenu testId={`select-allergen-demand-${key}`}
        onChange={(next) => {
          setChosen((previous) => ({ ...previous, [key]: kept.find((item) => item.value === next) }));
          change(patch ? patch(next || '') : { [key]: next || '' });
        }} />
    </div>;
  };
  const inZone = options.territories.filter((item) => !filters.zone || item.zone.value === filters.zone);
  const inHq = inZone.filter((item) => !filters.hq || item.hq.value === filters.hq);
  const monthField = (key, label, limits) => <div className="report-field">
    <label htmlFor={`demand-${key}`}>{label}</label>
    <input id={`demand-${key}`} type="month" value={filters[key]} {...limits} onChange={(event) => change({ [key]: event.target.value })} />
  </div>;

  return <div className="report-page odr demand">
    <ReportHeading title={TITLE}><span className="report-sub">Immunotherapy orders</span></ReportHeading>
    <section className="odr-cards" aria-label="Totals" aria-busy={loading}>
      {[['orders', 'Distinct orders'], ['allergens', 'Allergens'], ['categories', 'Categories']].map(([key, label]) => <div className="order-count-summary__card" key={key} data-testid={`card-allergen-demand-${key}`}>
        <strong>{summary ? formatCount(summary[key]) : '—'}</strong><span>{label}</span>
      </div>)}
    </section>
    <div className="demand-tabs" role="tablist" aria-label="Report views">
      {VIEWS.map(({ key, label }) => <button key={key} id={`demand-tab-${key}`} type="button" role="tab" aria-selected={view === key} aria-controls="demand-panel" tabIndex={view === key ? 0 : -1} className="demand-tab" onClick={() => open(key)} onKeyDown={move} data-testid={`tab-allergen-demand-${key}`}>{label}</button>)}
    </div>
    <section id="demand-panel" role="tabpanel" aria-labelledby={`demand-tab-${view}`} className="admin-panel report-panel">
      <ReportFilters onRefresh={() => setRevision((value) => value + 1)} refreshLabel="Refresh report"
        onReset={() => { setSearch(''); change(defaults()); }}
        search={search} onSearchChange={setSearch} searchLabel="Search allergen or category" searchPlaceholder="Search allergen or category" searchTestId="input-allergen-demand-search">
        {monthField('month_from', 'From month', { max: filters.month_to || undefined })}
        {monthField('month_to', 'To month', { min: filters.month_from || undefined })}
        {select('category_id', 'Category', options.categories)}
        {select('allergen_id', 'Allergen', options.allergens)}
        {select('zone', 'Zone', choices(options.territories, 'zone'), (value) => ({ zone: value, hq: '', area: '' }))}
        {select('hq', 'HQ', choices(inZone, 'hq', 'zone'), (value) => ({ hq: value, area: '' }))}
        {select('area', 'Area', choices(inHq, 'area', 'hq'))}
      </ReportFilters>
      <div className="report-extras">
        <ReportExportGate slug="allergen-demand">
        <div className="report-export">
          <select className="admin-select" aria-label="Export format" value={format} onChange={(event) => setFormat(event.target.value)}>
            {['pdf', 'xlsx', 'csv'].map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}
          </select>
          <button type="button" className="admin-button" disabled={exportDisabled} onClick={download} data-testid="button-export-allergen-demand"><Download size={15} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export'}</button>
        </div>
        </ReportExportGate>
        {exportError && <p role="alert" className="report-error">{exportError}</p>}
      </div>
      {error ? <div className="report-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((value) => value + 1)}>Retry</button></div> : <>
        <div className="report-table">
          <DataTable columns={columns} rows={rows} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(row) => row.key} label={TITLE} testIdPrefix="allergen-demand"
            empty={<p className="report-state">No orders</p>} />
        </div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label={layout.noun} testId="allergen-demand-count" pending={loading}
          onPageChange={(next) => { if (!loading && next >= 1 && next <= pageCount) setPage(next); }} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </>}
    </section>
  </div>;
}

export default function AllergenDemandReport() {
  const session = useAdminSession();
  const allowed = session.status === 'authenticated' && canReadResource(session.user, 'report_allergen_demand');
  return <AdminLayout title={TITLE}>{allowed
    ? <Report key={`${session.user.id}/${sessionEpoch()}`} />
    : <section className="admin-panel report-state" role="alert">Access denied</section>}</AdminLayout>;
}
