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
import { mrDiscountReportRequest, sessionEpoch } from '../../auth/adminSession.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { formatCount } from '../../services/serverAdminDashboard.js';
import { money, named, Person, TYPES } from './OrderDetailsReport.jsx';
import { reportName } from '../../services/reportCatalogue.js';
import '../../components/orders/orderCountSummary.css';
import './OrderDetailsReport.css';
import './MRDiscountReport.css';

const REPORT_NAME = reportName('mr-discount-report');

const EMPTY = { mr_id: '', order_type: '', zone_id: '', hq_id: '', area_id: '', doctor_id: '', date_from: '', date_to: '', search: '' };
// SPT and Lupin have no order discount, so they are not choices.
const DISCOUNT_TYPES = TYPES.filter((type) => ['IT', 'Kit'].includes(type.value));
const SCOPES = [['all', 'All MRs'], ['filtered', 'Filtered result'], ['selected', 'Selected rows']];
const AMOUNTS = [['it', 'IT Order Discount'], ['kit', 'KIT Order Discount'], ['total', 'Total Discount']];

const title = (value) => (value.code ? `${value.name} (${value.code})` : value.name);

function Amounts({ value }) {
  return <dl className="odr-facts">
    {AMOUNTS.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{money(value[key])}</dd></div>)}
  </dl>;
}

function Amount({ value, note }) {
  return <td data-align="right"><span>{money(value)}</span>{note && <small>{note}</small>}</td>;
}

function Drawer({ mr, filters, formatDate, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(''); setData(null);
    mrDiscountReportRequest(`/mr/${mr.key}`, { params: filters, signal: controller.signal })
      .then((next) => { if (!controller.signal.aborted) setData(next); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [mr.key, attempt]);

  return <Dialog title={title(mr)} eyebrow={REPORT_NAME} onClose={onClose} className="mrd-drawer">
    {error ? <div className="report-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setAttempt((value) => value + 1)}>Retry</button></div>
      : !data ? <p className="report-state" role="status">Loading…</p> : <>
        <Amounts value={data} />
        {data.doctors.map((doctor) => <section key={doctor.key} className="odr-section mrd-doctor">
          <h3>{title(doctor)}</h3>
          <Amounts value={doctor} />
          <div className="admin-table-scroll" role="region" aria-label={`Orders of ${title(doctor)}`} tabIndex={0}>
            <table className="admin-table">
              <thead><tr><th scope="col">Order ID</th><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col" data-align="right">Before discount</th><th scope="col" data-align="right">Discount</th><th scope="col" data-align="right">After discount</th></tr></thead>
              <tbody>{doctor.orders.map((order) => <tr key={order.key}>
                <td>{order.number}</td><td>{formatDate(order.date)}</td><td>{order.type}</td><td>{order.status}</td>
                <Amount value={order.before} note={order.beforeBasis} />
                <Amount value={order.discount} note={order.applied} />
                <Amount value={order.after} note={order.afterBasis} />
              </tr>)}</tbody>
            </table>
          </div>
        </section>)}
      </>}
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
  const [viewing, setViewing] = useState(null);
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
    mrDiscountReportRequest('/options', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOptions(data); })
      .catch((failure) => { if (!controller.signal.aborted) setOptionsError(failure.message); });
    return () => controller.abort();
  }, [revision]);

  const query = JSON.stringify([filters, page, pageSize, revision]);
  useEffect(() => {
    const controller = new AbortController();
    setError(''); setViewing(null);
    mrDiscountReportRequest('', { params: { ...filters, offset: (page - 1) * pageSize, limit: pageSize }, signal: controller.signal })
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
      const blob = await mrDiscountReportRequest('/export', {
        body: { format, scope, filters: scope === 'all' ? {} : sent, keys: scope === 'selected' ? [...selected] : [] },
        signal: controller.signal,
      });
      downloadServerBlob(blob, `evexia-mr-discount-report.${format}`);
    } catch (failure) {
      if (!controller.signal.aborted) setExportError(failure.message);
    } finally {
      if (!controller.signal.aborted) setExporting(false);
    }
  };

  const columns = [
    { key: 'select', label: <input ref={headerCheck} type="checkbox" aria-label="Select this page" checked={rows.length > 0 && pageSelected === rows.length} disabled={!rows.length} onChange={(event) => toggle(rows.map((row) => row.key), event.target.checked)} />,
      render: (row) => <input type="checkbox" aria-label={`Select ${title(row)}`} checked={selected.has(row.key)} onChange={(event) => toggle([row.key], event.target.checked)} /> },
    serialColumn,
    { key: 'mr', label: 'MR', render: (row) => <Person value={row} /> },
    ...[['zones', 'Zone'], ['headquarters', 'HQ'], ['areas', 'Area']].map(([key, label]) => ({ key, label, render: (row) => row[key].join(', ') || '—' })),
    ...AMOUNTS.map(([key, label]) => ({ key, label, align: 'right', render: (row) => money(row[key]) })),
    { key: 'view', label: 'View', render: (row) => <button type="button" className="admin-icon-button" aria-label={`View discounts of ${title(row)}`} title="View" onClick={() => setViewing(row)} data-testid={`button-mr-discount-report-${row.key}`}><Eye size={16} aria-hidden="true" /></button> },
  ];

  const summary = current?.summary;
  const count = (value) => (value == null ? 'Unavailable' : formatCount(value));
  const cards = [
    ['mrs', 'MRs', summary && count(summary.mrCount)],
    ['doctors', 'Doctors', summary && count(summary.doctorCount)],
    ['orders', 'Discounted orders', summary && count(summary.orderCount)],
    ['it', 'IT discount', summary && money(summary.it)],
    ['kit', 'KIT discount', summary && money(summary.kit)],
    ['total', 'Total discount', summary && money(summary.total)],
  ];
  const headquarters = options.headquarters.filter((item) => !filters.zone_id || item.zoneId === filters.zone_id);
  const areas = options.areas.filter((item) => (filters.hq_id ? item.hqId === filters.hq_id : headquarters.some((hq) => hq.id === item.hqId)));
  const select = (key, label, list, patch) => <div className="report-field">
    <label htmlFor={`mrd-${key}`}>{label}</label>
    <SearchableSelect id={`mrd-${key}`} label={label} value={filters[key]} options={list} placeholder="All" viewportMenu testId={`select-mr-discount-report-${key}`}
      onChange={(value) => change(patch ? patch(value || '') : { [key]: value || '' })} />
  </div>;

  return <div className="report-page odr mrd">
    <ReportHeading title={REPORT_NAME} />
    <section className="odr-cards" aria-label="Totals" aria-busy={loading}>
      {cards.map(([key, label, value]) => <div className="order-count-summary__card" key={key} data-testid={`card-mr-discount-report-${key}`}>
        <strong>{value ?? '—'}</strong><span>{label}</span>
      </div>)}
    </section>
    <section className="admin-panel report-panel">
        <ReportFilters onRefresh={() => setRevision((value) => value + 1)} refreshLabel="Refresh discounts"
          onReset={() => { setSearch(''); change(EMPTY); }}
          search={search} onSearchChange={setSearch} searchLabel="Search order ID, patient, MR or doctor" searchPlaceholder="Search order, patient, MR or doctor" searchTestId="input-mr-discount-report-search">
          {select('mr_id', 'MR', named(options.mrs))}
          {select('order_type', 'Order Type', DISCOUNT_TYPES)}
          {select('zone_id', 'Zone', named(options.zones), (value) => ({ zone_id: value, hq_id: '', area_id: '' }))}
          {select('hq_id', 'HQ', named(headquarters), (value) => ({ hq_id: value, area_id: '' }))}
          {select('area_id', 'Area', named(areas))}
          {select('doctor_id', 'Doctor', named(options.doctors))}
          <div className="report-field"><label htmlFor="mrd-from">From</label><input id="mrd-from" type="date" value={filters.date_from} max={filters.date_to || undefined} onChange={(event) => change({ date_from: event.target.value })} /></div>
          <div className="report-field"><label htmlFor="mrd-to">To</label><input id="mrd-to" type="date" value={filters.date_to} min={filters.date_from || undefined} onChange={(event) => change({ date_to: event.target.value })} /></div>
        </ReportFilters>
      <div className="report-extras">
        {optionsError && <p role="alert" className="report-error">{optionsError}</p>}
        <ReportExportGate slug="mr-discount-report">
        <div className="report-export">
          <select className="admin-select" aria-label="Export rows" value={scope} onChange={(event) => setScope(event.target.value)}>
            {SCOPES.map(([value, label]) => <option key={value} value={value}>{value === 'selected' ? `${label} (${selected.size})` : label}</option>)}
          </select>
          <select className="admin-select" aria-label="Export format" value={format} onChange={(event) => setFormat(event.target.value)}>
            {['pdf', 'xlsx', 'csv'].map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}
          </select>
          <button type="button" className="admin-button" disabled={exportDisabled} onClick={download} data-testid="button-export-mr-discount-report"><Download size={15} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export'}</button>
          {selected.size > 0 && <button type="button" className="admin-button admin-button--secondary" onClick={() => setSelected(new Set())}>Clear selection</button>}
        </div>
        </ReportExportGate>
        {exportError && <p role="alert" className="report-error">{exportError}</p>}
      </div>
      {error ? <div className="report-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((value) => value + 1)}>Retry</button></div> : <>
        <div className="report-table">
          <DataTable columns={columns} rows={rows} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(row) => row.key} label="Discounts by MR" testIdPrefix="mr-discount-report"
            empty={<p className="report-state">No discounts</p>} />
        </div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label="MRs" testId="mr-discount-report-count" pending={loading}
          onPageChange={(next) => { if (!loading && next >= 1 && next <= pageCount) setPage(next); }} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </>}
    </section>
    {viewing && <Drawer mr={viewing} filters={filters} formatDate={formatDate} onClose={() => setViewing(null)} />}
  </div>;
}

export default function MRDiscountReport() {
  const session = useAdminSession();
  const allowed = session.status === 'authenticated' && canReadResource(session.user, 'report_mr_discount');
  return <AdminLayout title={REPORT_NAME}>{allowed
    ? <Report key={`${session.user.id}/${sessionEpoch()}`} />
    : <section className="admin-panel report-state" role="alert">Access denied</section>}</AdminLayout>;
}
