import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import { ReportFilters, ReportHeading, serialColumn } from '../../components/admin/ReportLayout.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { canReadResource } from '../../auth/capabilities.js';
import ReportExportGate from '../../components/admin/ReportExportGate.jsx';
import { sessionEpoch, territorySalesReportRequest } from '../../auth/adminSession.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { formatCount } from '../../services/serverAdminDashboard.js';
import { reportName } from '../../services/reportCatalogue.js';
import { money, named, TYPES } from './OrderDetailsReport.jsx';
import '../../components/orders/orderCountSummary.css';
import './OrderDetailsReport.css';
import './TerritorySalesSummary.css';

const LEVELS = [['zone', 'Zone'], ['hq', 'HQ'], ['area', 'Area']];
const FIGURES = [['orders', 'Order Count'], ['sales', 'Sales'], ['verified', 'Collected (Verified)'], ['unverified', 'Collected (Unverified)'], ['due', 'Due']];
const SORT = { sort: 'territory', direction: 'asc' };
const BLOCK = 500; // Divisible by every page size.
const special = (entries) => entries.map(([value, label]) => ({ value, label }));
const UNASSIGNED = ['unassigned', 'Unassigned'];
const TITLE = reportName('territory-sales-summary');

// April to March of today's date in India.
function financialYear() {
  const [year, month] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).split('-').map(Number);
  const start = month >= 4 ? year : year - 1;
  return { date_from: `${start}-04-01`, date_to: `${start + 1}-03-31` };
}
const empty = () => ({ ...financialYear(), order_type: '', zone_id: '', hq_id: '', area_id: '', mr_id: '', search: '' });
const shown = (figure, value) => (figure === 'orders' && typeof value === 'number' ? formatCount(value) : money(value));

function Split({ figure, value }) {
  return <div className="territory-figure">
    <strong>{shown(figure, value.total)}</strong>
    <dl>{TYPES.filter((type) => type.value in value.byType).map((type) => <div key={type.value}><dt>{type.label}</dt><dd>{shown(figure, value.byType[type.value])}</dd></div>)}</dl>
  </div>;
}

function Report() {
  const [view, setView] = useState('zone');
  const [filters, setFilters] = useState(empty);
  const [sorting, setSorting] = useState(SORT);
  const [trail, setTrail] = useState([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [options, setOptions] = useState({ mrs: [], zones: [], headquarters: [], areas: [] });
  const [optionsError, setOptionsError] = useState('');
  const [format, setFormat] = useState('xlsx');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const exportAbort = useRef(null);

  const restart = () => { setPage(1); setExportError(''); };
  const change = (patch) => { setFilters((current) => ({ ...current, ...patch })); restart(); };
  useEffect(() => {
    const term = search.trim();
    if (term === filters.search) return undefined;
    const timer = window.setTimeout(() => change({ search: term }), 400);
    return () => window.clearTimeout(timer);
  }, [search, filters.search]);

  useEffect(() => {
    const controller = new AbortController();
    setOptionsError('');
    territorySalesReportRequest('/options', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOptions(data); })
      .catch((failure) => { if (!controller.signal.aborted) setOptionsError(failure.message); });
    return () => controller.abort();
  }, [revision]);

  const sent = Object.fromEntries(Object.entries({ view, ...filters, ...sorting }).filter(([, value]) => value !== ''));
  // Each request recalculates the whole report, so rows are fetched a block at a time.
  const first = (page - 1) * pageSize;
  const block = first - (first % BLOCK);
  const query = JSON.stringify([sent, block, revision]);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    territorySalesReportRequest('', { params: { ...sent, offset: block, limit: BLOCK }, signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult({ ...data, query }); })
      .catch((failure) => { if (!controller.signal.aborted) { setResult(null); setError(failure.message); } });
    return () => controller.abort();
  }, [query]);
  useEffect(() => () => exportAbort.current?.abort(), []);

  const current = result?.query === query ? result : null;
  const loading = !current && !error;
  const rows = current?.items.slice(first - block, first - block + pageSize) || [];
  const total = current?.total || 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  useEffect(() => { if (current && page > pageCount) setPage(pageCount); }, [current, page, pageCount]);
  const searchPending = search.trim() !== filters.search;
  const download = async () => {
    setExportError(''); setExporting(true);
    const controller = new AbortController();
    exportAbort.current = controller;
    try {
      const blob = await territorySalesReportRequest('/export', { body: { format, filters: sent }, signal: controller.signal });
      downloadServerBlob(blob, `evexia-territory-sales-summary.${format}`);
    } catch (failure) {
      if (!controller.signal.aborted) setExportError(failure.message);
    } finally {
      if (!controller.signal.aborted) setExporting(false);
    }
  };

  const showLevel = (next) => { setTrail([]); setView(next); restart(); };
  // Zone opens its HQs and an HQ its Areas; Back returns to the previous view.
  const drill = (row) => {
    setTrail((steps) => [...steps, { view, filters }]);
    setView(view === 'zone' ? 'hq' : 'area');
    setSearch('');
    change({ search: '', zone_id: row.zone.key, ...(view === 'hq' ? { hq_id: row.hq.key } : {}) });
  };
  const back = () => {
    const step = trail[trail.length - 1];
    setTrail(trail.slice(0, -1)); setView(step.view); setFilters(step.filters); setSearch(step.filters.search); restart();
  };
  // Manual territory changes leave the drill-down path.
  const narrow = (patch) => { setTrail([]); change(patch); };

  const sortBy = (key, label) => {
    const active = sorting.sort === key;
    return <button type="button" className="territory-sort" data-testid={`button-sort-territory-${key}`}
      aria-label={`Sort by ${label}${active ? `, currently ${sorting.direction === 'asc' ? 'ascending' : 'descending'}` : ''}`}
      onClick={() => { setSorting({ sort: key, direction: active ? (sorting.direction === 'asc' ? 'desc' : 'asc') : (key === 'territory' ? 'asc' : 'desc') }); restart(); }}>
      {label}{active && <span aria-hidden="true">{sorting.direction === 'asc' ? ' ▲' : ' ▼'}</span>}
    </button>;
  };
  const levels = LEVELS.slice(0, LEVELS.findIndex(([key]) => key === view) + 1);
  const columns = [
    serialColumn,
    ...levels.map(([key, label]) => ({
      key, label: key === view ? sortBy('territory', label) : label,
      render: (row) => (key === view && view !== 'area'
        ? <button type="button" className="territory-drill" onClick={() => drill(row)} data-testid={`button-drill-territory-${row.key}`}>{row[key].name}</button>
        : row[key].name),
    })),
    ...FIGURES.map(([key, label]) => ({ key, label: sortBy(key, label), align: 'right', render: (row) => <Split figure={key} value={row[key]} /> })),
  ];

  const summary = current?.summary;
  const { zone_id: zone, hq_id: hq } = filters;
  const realZone = zone && zone !== 'multiple' && zone !== 'unassigned';
  const headquarters = options.headquarters.filter((item) => !realZone || item.zoneId === zone);
  const zoneOptions = [...named(options.zones), ...special([['multiple', 'Multiple Zones'], UNASSIGNED])];
  const hqOptions = zone === 'unassigned' ? special([UNASSIGNED])
    : [...named(headquarters), ...special([['multiple', 'Multiple HQs'], ['zone-wide', 'Zone-wide'], ...(zone ? [] : [UNASSIGNED])])];
  const areas = options.areas.filter((item) => (hq && hq !== 'multiple' ? item.hqId === hq : headquarters.some((entry) => entry.id === item.hqId)));
  const areaOptions = zone === 'unassigned' || hq === 'unassigned' ? special([UNASSIGNED])
    : hq === 'zone-wide' ? special([['zone-wide', 'Zone-wide']])
      : [...named(areas), ...special([['multiple', 'Multiple Areas'], ['hq-wide', 'HQ-wide'], ...(hq ? [] : [['zone-wide', 'Zone-wide']]), ...(zone || hq ? [] : [UNASSIGNED])])];
  const select = (key, label, choices, apply) => <div className="report-field">
    <label htmlFor={`territory-${key}`}>{label}</label>
    <SearchableSelect id={`territory-${key}`} label={label} value={filters[key]} options={choices} placeholder="All" viewportMenu testId={`select-territory-sales-${key}`}
      onChange={(value) => apply(value || '')} />
  </div>;

  return <div className="report-page odr territory">
    <ReportHeading title={TITLE}>
      {trail.length > 0 && <button type="button" className="admin-button admin-button--secondary" onClick={back} data-testid="button-back-territory"><ArrowLeft size={15} aria-hidden="true" />Back</button>}
      <div className="territory-levels" role="group" aria-label="Territory level">
        {LEVELS.map(([key, label]) => <button type="button" key={key} className={`admin-button${view === key ? '' : ' admin-button--secondary'}`} aria-pressed={view === key} onClick={() => showLevel(key)} data-testid={`button-territory-level-${key}`}>{label}</button>)}
      </div>
    </ReportHeading>
    <section className="odr-cards territory-cards" aria-label="Totals" aria-busy={loading}>
      {FIGURES.map(([key, label]) => <div className="order-count-summary__card" key={key} data-testid={`card-territory-sales-${key}`}>
        {summary ? <Split figure={key} value={summary[key]} /> : <div className="territory-figure"><strong>—</strong></div>}
        <span>{label}</span>
      </div>)}
    </section>
    <section className="admin-panel report-panel">
      <ReportFilters onRefresh={() => setRevision((value) => value + 1)} refreshLabel="Refresh report"
        onReset={() => { setSearch(''); setSorting(SORT); narrow(empty()); }}
        search={search} onSearchChange={setSearch} searchLabel="Search Zone, HQ or Area" searchPlaceholder="Search territory" searchTestId="input-territory-sales-search">
        <div className="report-field"><label htmlFor="territory-from">From</label><input id="territory-from" type="date" value={filters.date_from} max={filters.date_to || undefined} onChange={(event) => change({ date_from: event.target.value })} /></div>
        <div className="report-field"><label htmlFor="territory-to">To</label><input id="territory-to" type="date" value={filters.date_to} min={filters.date_from || undefined} onChange={(event) => change({ date_to: event.target.value })} /></div>
        {select('order_type', 'Order Type', TYPES, (value) => change({ order_type: value }))}
        {select('zone_id', 'Zone', zoneOptions, (value) => narrow({ zone_id: value, hq_id: '', area_id: '' }))}
        {select('hq_id', 'HQ', hqOptions, (value) => narrow({ hq_id: value, area_id: '' }))}
        {select('area_id', 'Area', areaOptions, (value) => narrow({ area_id: value }))}
        {select('mr_id', 'MR', named(options.mrs), (value) => change({ mr_id: value }))}
      </ReportFilters>
      <div className="report-extras">
        {optionsError && <p role="alert" className="report-error">{optionsError}</p>}
        <ReportExportGate slug="territory-sales-summary">
        <div className="report-export">
          <select className="admin-select" aria-label="Export format" value={format} onChange={(event) => setFormat(event.target.value)}>
            {['pdf', 'xlsx', 'csv'].map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}
          </select>
          <button type="button" className="admin-button" disabled={exporting || searchPending || !current || !total} onClick={download} data-testid="button-export-territory-sales"><Download size={15} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export'}</button>
        </div>
        </ReportExportGate>
        {exportError && <p role="alert" className="report-error">{exportError}</p>}
      </div>
      {error ? <div className="report-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((value) => value + 1)}>Retry</button></div> : <>
        <div className="report-table">
          <DataTable columns={columns} rows={rows} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(row) => row.key} label={TITLE} testIdPrefix="territory-sales"
            empty={<p className="report-state">No territories</p>} />
        </div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label="territories" testId="territory-sales-count" pending={loading}
          onPageChange={(next) => { if (!loading && next >= 1 && next <= pageCount) setPage(next); }} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </>}
    </section>
  </div>;
}

export default function TerritorySalesSummary() {
  const session = useAdminSession();
  const allowed = session.status === 'authenticated' && canReadResource(session.user, 'report_territory_sales');
  return <AdminLayout title={TITLE}>{allowed
    ? <Report key={`${session.user.id}/${sessionEpoch()}`} />
    : <section className="admin-panel report-state" role="alert">Access denied</section>}</AdminLayout>;
}
