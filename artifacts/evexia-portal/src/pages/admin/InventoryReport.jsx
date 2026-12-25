import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import { ReportFilters, ReportHeading, serialColumn } from '../../components/admin/ReportLayout.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { canReadResource, isSuperAdminIdentity } from '../../auth/capabilities.js';
import { REPORT_SLUG_RESOURCES } from '../../auth/reportCapabilities.js';
import ReportExportGate from '../../components/admin/ReportExportGate.jsx';
import { inventoryReportRequest, sessionEpoch } from '../../auth/adminSession.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { INVENTORY_REPORTS } from '../../services/inventoryReports.js';
import { money } from './OrderDetailsReport.jsx';
import '../../components/orders/orderCountSummary.css';
import './OrderDetailsReport.css';
import './InventoryReport.css';

const SCOPES = [['all', 'All rows'], ['filtered', 'Filtered result'], ['selected', 'Selected rows']];
const BLOCK = 500; // Divisible by every page size.
// A saved PO rate may carry more than two decimals; it is shown as saved.
const amount = (value) => (value === 'Unavailable' || /^-?\d+\.\d{2}$/.test(value) ? money(value) : `₹${value}`);

function Report({ report, title }) {
  const { date: formatDate } = useAdminDateFormatters();
  const [filters, setFilters] = useState({});
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [fields, setFields] = useState([]);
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
    setFilters((current) => Object.fromEntries(Object.entries({ ...current, ...patch }).filter(([, value]) => value)));
    setPage(1); setSelected(new Set()); setExportError('');
  };
  useEffect(() => {
    const term = search.trim();
    if (term === (filters.search || '')) return undefined;
    const timer = window.setTimeout(() => change({ search: term }), 400);
    return () => window.clearTimeout(timer);
  }, [search, filters.search]);

  useEffect(() => {
    const controller = new AbortController();
    setOptionsError('');
    inventoryReportRequest(report, '/options', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setFields(data.filters); })
      .catch((failure) => { if (!controller.signal.aborted) setOptionsError(failure.message); });
    return () => controller.abort();
  }, [revision]);

  // Each request recalculates the whole report, so rows are fetched a block at a time.
  const first = (page - 1) * pageSize;
  const block = first - (first % BLOCK);
  const query = JSON.stringify([filters, block, revision]);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    inventoryReportRequest(report, '', { params: { ...filters, offset: block, limit: BLOCK }, signal: controller.signal })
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
  const pageSelected = rows.filter((row) => selected.has(row.key)).length;
  useEffect(() => {
    if (headerCheck.current) headerCheck.current.indeterminate = pageSelected > 0 && pageSelected < rows.length;
  });

  const toggle = (keys, on) => setSelected((previous) => {
    const next = new Set(previous);
    keys.forEach((key) => (on ? next.add(key) : next.delete(key)));
    return next;
  });
  const searchPending = search.trim() !== (filters.search || '');
  const exportDisabled = exporting || (scope !== 'all' && (searchPending || !current)) || (scope === 'selected' && !selected.size);
  const download = async () => {
    setExportError(''); setExporting(true);
    const controller = new AbortController();
    exportAbort.current = controller;
    try {
      const blob = await inventoryReportRequest(report, '/export', {
        body: { format, scope, filters: scope === 'all' ? {} : filters, keys: scope === 'selected' ? [...selected] : [] },
        signal: controller.signal,
      });
      downloadServerBlob(blob, `evexia-${report}-report.${format}`);
    } catch (failure) {
      if (!controller.signal.aborted) setExportError(failure.message);
    } finally {
      if (!controller.signal.aborted) setExporting(false);
    }
  };

  const cell = (column, value) => {
    if (value == null) return '—';
    if (column.type === 'date') return formatDate(value);
    return column.type === 'money' ? amount(value) : value;
  };
  const columns = [
    { key: 'select', label: <input ref={headerCheck} type="checkbox" aria-label="Select this page" checked={rows.length > 0 && pageSelected === rows.length} disabled={!rows.length} onChange={(event) => toggle(rows.map((row) => row.key), event.target.checked)} />,
      render: (row) => <input type="checkbox" aria-label={`Select row ${Object.values(row.cells)[0]}`} checked={selected.has(row.key)} onChange={(event) => toggle([row.key], event.target.checked)} /> },
    serialColumn,
    // Column definitions come with the data, so headings always match the export.
    ...(result?.columns || []).map((column) => ({
      key: column.key, label: column.label,
      align: column.type === 'money' || column.type === 'number' ? 'right' : undefined,
      render: (row) => cell(column, row.cells[column.key]),
    })),
  ];

  const field = (key, label, control) => <div className="report-field" key={key}>
    <label htmlFor={`invr-${key}`}>{label}</label>
    {control}
  </div>;
  const controls = fields.flatMap((item) => {
    if (item.type === 'date') {
      return [['from', 'from', { max: filters[`${item.key}_to`] }], ['to', 'to', { min: filters[`${item.key}_from`] }]].map(([suffix, word, limits]) => {
        const key = `${item.key}_${suffix}`;
        return field(key, `${item.label} ${word}`, <input id={`invr-${key}`} type="date" {...limits} value={filters[key] || ''} onChange={(event) => change({ [key]: event.target.value })} />);
      });
    }
    return [field(item.key, item.label, <SearchableSelect id={`invr-${item.key}`} label={item.label} value={filters[item.key] || ''} options={item.options} placeholder={item.type === 'period' ? '180 days' : item.options.find((option) => option.value === item.default)?.label || 'All'} viewportMenu testId={`select-inventory-report-${item.key}`}
      onChange={(value) => change({ [item.key]: value || '' })} />)];
  });

  return <div className="report-page odr invr">
    <ReportHeading title={title} />
    <section className="odr-cards" aria-label="Totals" aria-busy={loading}>
      {(current?.cards || []).map((card) => <div className="order-count-summary__card" key={card.label}>
        <strong>{card.type === 'money' ? money(card.value) : card.value}</strong>
        <span>{card.label}{card.note ? ` · ${card.note}` : ''}</span>
      </div>)}
    </section>
    {current?.totals?.length > 0 && <section className="admin-panel invr-totals" aria-label="Totals by allergen">
      <h2>Totals by allergen</h2>
      <DataTable columns={[{ key: 'allergen', label: 'Allergen', render: (row) => row.allergen }, { key: 'quantity', label: 'Quantity', render: (row) => row.quantity }]}
        rows={current.totals} rowKey={(row) => row.key} label="Totals by allergen" testIdPrefix="inventory-report-total" empty={null} />
    </section>}
    <section className="admin-panel report-panel">
      <ReportFilters onRefresh={() => setRevision((value) => value + 1)} refreshLabel="Refresh report"
        onReset={() => { setSearch(''); setFilters({}); setPage(1); setSelected(new Set()); setExportError(''); }}
        search={search} onSearchChange={setSearch} searchLabel={`Search ${title}`} searchPlaceholder="Search" searchTestId="input-inventory-report-search">
        {controls}
      </ReportFilters>
      <div className="report-extras">
        {optionsError && <p role="alert" className="report-error">{optionsError}</p>}
        <ReportExportGate slug={`inventory/${report}`}>
        <div className="report-export">
          <select className="admin-select" aria-label="Export rows" value={scope} onChange={(event) => setScope(event.target.value)}>
            {SCOPES.map(([value, label]) => <option key={value} value={value}>{value === 'selected' ? `${label} (${selected.size})` : label}</option>)}
          </select>
          <select className="admin-select" aria-label="Export format" value={format} onChange={(event) => setFormat(event.target.value)}>
            {['pdf', 'xlsx', 'csv'].map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}
          </select>
          <button type="button" className="admin-button" disabled={exportDisabled} onClick={download} data-testid="button-export-inventory-report"><Download size={15} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export'}</button>
          {selected.size > 0 && <button type="button" className="admin-button admin-button--secondary" onClick={() => setSelected(new Set())}>Clear selection</button>}
        </div>
        </ReportExportGate>
        {exportError && <p role="alert" className="report-error">{exportError}</p>}
      </div>
      {error ? <div className="report-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((value) => value + 1)}>Retry</button></div> : <>
        <div className="report-table">
          <DataTable columns={columns} rows={rows} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(row) => row.key} label={title} testIdPrefix="inventory-report"
            empty={<p className="report-state">No rows</p>} />
        </div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label="rows" testId="inventory-report-count" pending={loading}
          onPageChange={(next) => { if (!loading && next >= 1 && next <= pageCount) setPage(next); }} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </>}
    </section>
  </div>;
}

export default function InventoryReport({ params }) {
  const session = useAdminSession();
  const [report, title] = INVENTORY_REPORTS.find(([slug]) => slug === params.report) || [null, 'Inventory Reports'];
  const allowed = session.status === 'authenticated' && (isSuperAdminIdentity(session.user)
    || canReadResource(session.user, REPORT_SLUG_RESOURCES[`inventory/${report}`]));
  let body = <section className="admin-panel report-state" role="alert">Access denied</section>;
  if (allowed) {
    body = report ? <Report key={`${report}/${session.user.id}/${sessionEpoch()}`} report={report} title={title} />
      : <section className="admin-panel report-state" role="alert">Report not found</section>;
  }
  return <AdminLayout title={title}>{body}</AdminLayout>;
}
