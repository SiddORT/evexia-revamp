import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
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
import { profitLossReportRequest, sessionEpoch } from '../../auth/adminSession.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { formatCount } from '../../services/serverAdminDashboard.js';
import { money, named, SCOPES } from './OrderDetailsReport.jsx';
import { reportName } from '../../services/reportCatalogue.js';
import '../../components/orders/orderCountSummary.css';
import './OrderDetailsReport.css';
import './ProfitLossReport.css';

const REPORT_NAME = reportName('profit-loss');

const EMPTY = { mr_id: '', zone_id: '', state: '', date_from: '', date_to: '', search: '' };

// A loss carries its own word and colour, so it never relies on the sign alone.
const outcome = (value) => (value === 'Unavailable' ? ['', 'Profit'] : value.startsWith('-') ? ['plr-loss', 'Loss'] : ['plr-profit', 'Profit']);

function Contact({ value }) {
  if (!value) return 'Unavailable';
  return <span className="odr-person"><span>{value.name || '—'}</span><small>{value.phone || '—'}</small></span>;
}

function Facts({ items }) {
  return <dl className="plr-lines">{items.map(([label, value, className]) => <div key={label} className={className}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

const count = (value) => (value == null ? 'Unavailable' : formatCount(value));
const leftOut = (excluded) => (excluded ? `${formatCount(excluded)} ${excluded === 1 ? 'order' : 'orders'} left out: Sale or Purchase unavailable` : '');

function Summary({ summary, onClose }) {
  const [className] = outcome(summary.profit);
  return <Dialog title="Summary" onClose={onClose} className="report-drawer" keepFocusOnOutsideClick>
    <dl className="odr-facts">
      <div><dt>Order count</dt><dd>{count(summary.orderCount)}</dd></div>
      <div><dt>Total Sale</dt><dd>{money(summary.sale)}</dd></div>
      <div><dt>Total Purchase</dt><dd>{money(summary.purchase)}</dd></div>
      <div><dt>Total Profit</dt><dd className={className}>{money(summary.profit)}</dd></div>
      <div><dt>Orders left out of totals</dt><dd>{count(summary.excluded)}</dd></div>
    </dl>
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
  const [options, setOptions] = useState({ mrs: [], zones: [], states: [] });
  const [optionsError, setOptionsError] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [summaryOpen, setSummaryOpen] = useState(false);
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
    profitLossReportRequest('/options', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOptions(data); })
      .catch((failure) => { if (!controller.signal.aborted) setOptionsError(failure.message); });
    return () => controller.abort();
  }, [revision]);

  const query = JSON.stringify([filters, page, pageSize, revision]);
  useEffect(() => {
    const controller = new AbortController();
    setError(''); setSummaryOpen(false);
    profitLossReportRequest('', { params: { ...filters, offset: (page - 1) * pageSize, limit: pageSize }, signal: controller.signal })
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
      const blob = await profitLossReportRequest('/export', {
        body: { format, scope, filters: scope === 'all' ? {} : sent, keys: scope === 'selected' ? [...selected] : [] },
        signal: controller.signal,
      });
      downloadServerBlob(blob, `evexia-profit-loss-report.${format}`);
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
    { key: 'order', label: 'Order Details', render: (row) => <Facts items={[
      ['Order ID', <strong>{row.number}</strong>],
      ['Order date', formatDate(row.date)],
      ['Order value', money(row.orderValue)],
      ['Doctor', <Contact value={row.doctor} />],
      ['Dosage', row.dosage],
      ['Boxes', row.boxes == null ? 'Unavailable' : formatCount(row.boxes)],
    ]} /> },
    { key: 'mr', label: 'MR Details', render: (row) => <Contact value={row.mr} /> },
    { key: 'patient', label: 'Patient Details', render: (row) => <Contact value={row.patient} /> },
    { key: 'status', label: 'Order Status', render: (row) => row.status },
    { key: 'payment', label: 'Payment Status', render: (row) => row.paymentStatus },
    { key: 'profit', label: 'Profit/Loss', render: (row) => {
      const [className, label] = outcome(row.profit);
      return <Facts items={[
        ['Sale', money(row.sale)],
        ['Purchase', money(row.purchase)],
        [label, money(row.profit), className],
      ]} />;
    } },
  ];

  const summary = current?.summary;
  const [profitClass, profitLabel] = outcome(summary?.profit ?? 'Unavailable');
  const select = (key, label, list) => <div className="report-field">
    <label htmlFor={`plr-${key}`}>{label}</label>
    <SearchableSelect id={`plr-${key}`} label={label} value={filters[key]} options={list} placeholder="All" viewportMenu testId={`select-profit-loss-${key}`}
      onChange={(value) => change({ [key]: value || '' })} />
  </div>;

  return <div className="report-page odr plr">
    <ReportHeading title={REPORT_NAME}>
      <button type="button" className="admin-button admin-button--secondary" disabled={!summary} onClick={() => setSummaryOpen(true)} data-testid="button-profit-loss-summary">Summary</button>
    </ReportHeading>
    <section className="odr-cards" aria-label="Totals" aria-busy={loading}>
      <div className="order-count-summary__card" data-testid="card-profit-loss-total">
        <strong className={profitClass}>{summary ? money(summary.profit) : '—'}</strong>
        <span>Total {profitLabel}{summary?.excluded ? ` · ${leftOut(summary.excluded)}` : ''}</span>
      </div>
    </section>
    <section className="admin-panel report-panel">
        <ReportFilters onRefresh={() => setRevision((value) => value + 1)} refreshLabel="Refresh orders"
          onReset={() => { setSearch(''); change(EMPTY); }}
          search={search} onSearchChange={setSearch} searchLabel="Search order ID, patient, MR or doctor" searchPlaceholder="Search order, patient, MR or doctor" searchTestId="input-profit-loss-search">
          {select('mr_id', 'MR', named(options.mrs))}
          {select('zone_id', 'Zone', named(options.zones))}
          {select('state', 'State', options.states.map((value) => ({ value, label: value })))}
          <div className="report-field"><label htmlFor="plr-from">From</label><input id="plr-from" type="date" value={filters.date_from} max={filters.date_to || undefined} onChange={(event) => change({ date_from: event.target.value })} /></div>
          <div className="report-field"><label htmlFor="plr-to">To</label><input id="plr-to" type="date" value={filters.date_to} min={filters.date_from || undefined} onChange={(event) => change({ date_to: event.target.value })} /></div>
        </ReportFilters>
      <div className="report-extras">
        {optionsError && <p role="alert" className="report-error">{optionsError}</p>}
        <ReportExportGate slug="profit-loss">
        <div className="report-export">
          <select className="admin-select" aria-label="Export rows" value={scope} onChange={(event) => setScope(event.target.value)}>
            {SCOPES.map(([value, label]) => <option key={value} value={value}>{value === 'selected' ? `${label} (${selected.size})` : label}</option>)}
          </select>
          <select className="admin-select" aria-label="Export format" value={format} onChange={(event) => setFormat(event.target.value)}>
            {['pdf', 'xlsx', 'csv'].map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}
          </select>
          <button type="button" className="admin-button" disabled={exportDisabled} onClick={download} data-testid="button-export-profit-loss"><Download size={15} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export'}</button>
          {selected.size > 0 && <button type="button" className="admin-button admin-button--secondary" onClick={() => setSelected(new Set())}>Clear selection</button>}
        </div>
        </ReportExportGate>
        {exportError && <p role="alert" className="report-error">{exportError}</p>}
      </div>
      {error ? <div className="report-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((value) => value + 1)}>Retry</button></div> : <>
        <div className="report-table">
          <DataTable columns={columns} rows={rows} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(row) => row.key} label="Profit and Loss Report" testIdPrefix="profit-loss"
            empty={<p className="report-state">No orders</p>} />
        </div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label="orders" testId="profit-loss-count" pending={loading}
          onPageChange={(next) => { if (!loading && next >= 1 && next <= pageCount) setPage(next); }} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </>}
    </section>
    {summaryOpen && summary && <Summary summary={summary} onClose={() => setSummaryOpen(false)} />}
  </div>;
}

export default function ProfitLossReport() {
  const session = useAdminSession();
  const allowed = session.status === 'authenticated' && canReadResource(session.user, 'report_profit_loss');
  return <AdminLayout title={REPORT_NAME}>{allowed
    ? <Report key={`${session.user.id}/${sessionEpoch()}`} />
    : <section className="admin-panel report-state" role="alert">Access denied</section>}</AdminLayout>;
}
