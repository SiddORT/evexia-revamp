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
import { sessionEpoch, transactionReportRequest } from '../../auth/adminSession.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { money, named, People, Person, Sections, TYPES } from './OrderDetailsReport.jsx';
import { reportName } from '../../services/reportCatalogue.js';
import './OrderDetailsReport.css';
import './TransactionReport.css';

const REPORT_NAME = reportName('transaction-report');

const EMPTY = { date_from: '', date_to: '', order_from: '', order_to: '', transaction_type: '', order_type: '', mr_id: '', doctor_id: '', patient_id: '', zone_id: '', hq_id: '', area_id: '', mode: '', status: '', search: '' };
const asOptions = (values) => values.map((value) => ({ value, label: value }));
const TRANSACTION_TYPES = asOptions(['Payment', 'Credit note']);
const MODES = asOptions(['Cash', 'UPI', 'Bank transfer', 'Cheque', 'Card', 'Other']);
const STATUSES = asOptions(['Verified', 'Not verified', 'Active', 'Reverted']);
const SCOPES = [['all', 'All transactions'], ['filtered', 'Filtered result'], ['selected', 'Selected rows']];

// A missing value is a dash; an unreadable one stays "Unavailable".
const person = (value) => (value === 'Unavailable' ? value : value ? <Person value={value} /> : '—');
const people = (value) => (value === 'Unavailable' ? value : <People values={value} />);

function Facts({ facts, format }) {
  return <dl className="odr-facts">{facts.map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{format(fact.value, fact.kind)}</dd></div>)}</dl>;
}

function Details({ row, format, onClose }) {
  return <Dialog title={`${row.order.number} · ${row.type}`} onClose={onClose} className="report-drawer odr-dialog" keepFocusOnOutsideClick>
    <section className="odr-section">
      <h3>{row.type}</h3>
      <Facts facts={[...row.facts, { label: 'Status', value: row.status }]} format={format} />
    </section>
    <section className="odr-section">
      <h3>Order</h3>
      <Facts format={format} facts={[
        { label: 'Order ID', value: row.order.number }, { label: 'Order date', value: row.order.date, kind: 'date' },
        { label: 'Order type', value: row.order.type }, { label: 'Order status', value: row.order.status }, ...row.money]} />
    </section>
    {row.allocations && <section className="odr-section">
      <h3>Other orders in the same batch</h3>
      {!row.allocations.length ? <p>—</p> : <div className="admin-table-scroll txr-allocations" role="region" aria-label="Other orders in the same batch" tabIndex={0}>
        <table className="admin-table">
          <thead><tr><th scope="col">Order ID</th><th scope="col">Order type</th><th scope="col">Amount</th></tr></thead>
          <tbody>{row.allocations.map(([number, type, amount], index) => <tr key={index}><td>{number}</td><td>{type}</td><td>{money(amount)}</td></tr>)}</tbody>
        </table>
      </div>}
    </section>}
    <Sections details={row.people} />
  </Dialog>;
}

function Report() {
  const { date: formatDate, timestamp } = useAdminDateFormatters();
  const [filters, setFilters] = useState(EMPTY);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [options, setOptions] = useState({ mrs: [], doctors: [], patients: [], zones: [], headquarters: [], areas: [] });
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
    transactionReportRequest('/options', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOptions(data); })
      .catch((failure) => { if (!controller.signal.aborted) setOptionsError(failure.message); });
    return () => controller.abort();
  }, [revision]);

  const query = JSON.stringify([filters, page, pageSize, revision]);
  useEffect(() => {
    const controller = new AbortController();
    setError(''); setDetails(null);
    transactionReportRequest('', { params: { ...filters, offset: (page - 1) * pageSize, limit: pageSize }, signal: controller.signal })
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
      const blob = await transactionReportRequest('/export', {
        body: { format, scope, filters: scope === 'all' ? {} : sent, keys: scope === 'selected' ? [...selected] : [] },
        signal: controller.signal,
      });
      downloadServerBlob(blob, `evexia-transaction-report.${format}`);
    } catch (failure) {
      if (!controller.signal.aborted) setExportError(failure.message);
    } finally {
      if (!controller.signal.aborted) setExporting(false);
    }
  };

  const value = (content, kind) => {
    if (content == null || content === '') return '—';
    if (content === 'Unavailable') return content;
    if (kind === 'money') return money(content);
    if (kind === 'date') return formatDate(content);
    if (kind === 'instant') return timestamp(content);
    return content;
  };
  const columns = [
    { key: 'select', label: <input ref={headerCheck} type="checkbox" aria-label="Select this page" checked={rows.length > 0 && pageSelected === rows.length} disabled={!rows.length} onChange={(event) => toggle(rows.map((row) => row.key), event.target.checked)} />,
      render: (row) => <input type="checkbox" aria-label={`Select ${row.type.toLowerCase()} for order ${row.order.number}`} checked={selected.has(row.key)} onChange={(event) => toggle([row.key], event.target.checked)} /> },
    serialColumn,
    { key: 'date', label: 'Date', render: (row) => value(row.date, 'date') },
    { key: 'type', label: 'Type', render: (row) => row.type },
    { key: 'order', label: 'Order', render: (row) => <span className="report-stack"><strong>{row.order.number}</strong><span>{value(row.order.date, 'date')}</span><span>{row.order.type}</span><span>{row.order.status}</span></span> },
    { key: 'amount', label: 'Amount', align: 'right', render: (row) => value(row.amount, 'money') },
    { key: 'mode', label: 'Payment mode', render: (row) => value(row.mode) },
    { key: 'reference', label: 'Reference / Credit note no.', render: (row) => <span className="txr-reference">{value(row.reference)}</span> },
    { key: 'status', label: 'Status', render: (row) => row.status },
    { key: 'mr', label: 'MR', render: (row) => person(row.mr) },
    { key: 'patient', label: 'Patient', render: (row) => people(row.patients) },
    { key: 'doctor', label: 'Doctor', render: (row) => person(row.doctor) },
    { key: 'details', label: 'Details', render: (row) => <button type="button" className="admin-icon-button" aria-label={`View details of ${row.type.toLowerCase()} for order ${row.order.number}`} title="Details" onClick={() => setDetails(row)} data-testid={`button-transaction-report-${row.key}`}><Eye size={16} aria-hidden="true" /></button> },
  ];

  const headquarters = options.headquarters.filter((item) => !filters.zone_id || item.zoneId === filters.zone_id);
  const areas = options.areas.filter((item) => (filters.hq_id ? item.hqId === filters.hq_id : headquarters.some((hq) => hq.id === item.hqId)));
  const select = (key, label, list, patch) => <div className="report-field">
    <label htmlFor={`txr-${key}`}>{label}</label>
    <SearchableSelect id={`txr-${key}`} label={label} value={filters[key]} options={list} placeholder="All" viewportMenu testId={`select-transaction-report-${key}`}
      onChange={(next) => change(patch ? patch(next || '') : { [key]: next || '' })} />
  </div>;
  const date = (key, label, bounds) => <div className="report-field">
    <label htmlFor={`txr-${key}`}>{label}</label>
    <input id={`txr-${key}`} type="date" value={filters[key]} {...bounds} onChange={(event) => change({ [key]: event.target.value })} />
  </div>;

  return <div className="report-page odr txr">
    <ReportHeading title={REPORT_NAME} />
    <section className="admin-panel report-panel">
        <ReportFilters onRefresh={() => setRevision((next) => next + 1)} refreshLabel="Refresh transactions"
          onReset={() => { setSearch(''); change(EMPTY); }}
          search={search} onSearchChange={setSearch} searchLabel="Search order ID, reference, credit note number, name or ID" searchPlaceholder="Search order, reference, credit note or name" searchTestId="input-transaction-report-search">
          {date('date_from', 'Transaction From', { max: filters.date_to || undefined })}
          {date('date_to', 'Transaction To', { min: filters.date_from || undefined })}
          {date('order_from', 'Order From', { max: filters.order_to || undefined })}
          {date('order_to', 'Order To', { min: filters.order_from || undefined })}
          {select('transaction_type', 'Transaction Type', TRANSACTION_TYPES)}
          {select('order_type', 'Order Type', TYPES)}
          {select('mr_id', 'MR', named(options.mrs))}
          {select('doctor_id', 'Doctor', named(options.doctors))}
          {select('patient_id', 'Patient', named(options.patients))}
          {select('zone_id', 'Zone', named(options.zones), (next) => ({ zone_id: next, hq_id: '', area_id: '' }))}
          {select('hq_id', 'HQ', named(headquarters), (next) => ({ hq_id: next, area_id: '' }))}
          {select('area_id', 'Area', named(areas))}
          {select('mode', 'Payment Mode', MODES)}
          {select('status', 'Status', STATUSES)}
        </ReportFilters>
      <div className="report-extras">
        {optionsError && <p role="alert" className="report-error">{optionsError}</p>}
        <ReportExportGate slug="transaction-report">
        <div className="report-export">
          <select className="admin-select" aria-label="Export rows" value={scope} onChange={(event) => setScope(event.target.value)}>
            {SCOPES.map(([option, label]) => <option key={option} value={option}>{option === 'selected' ? `${label} (${selected.size})` : label}</option>)}
          </select>
          <select className="admin-select" aria-label="Export format" value={format} onChange={(event) => setFormat(event.target.value)}>
            {['pdf', 'xlsx', 'csv'].map((option) => <option key={option} value={option}>{option.toUpperCase()}</option>)}
          </select>
          <button type="button" className="admin-button" disabled={exportDisabled} onClick={download} data-testid="button-export-transaction-report"><Download size={15} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export'}</button>
          {selected.size > 0 && <button type="button" className="admin-button admin-button--secondary" onClick={() => setSelected(new Set())}>Clear selection</button>}
        </div>
        </ReportExportGate>
        {exportError && <p role="alert" className="report-error">{exportError}</p>}
      </div>
      {error ? <div className="report-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((next) => next + 1)}>Retry</button></div> : <>
        <div className="report-table">
          <DataTable columns={columns} rows={rows} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(row) => row.key} label="Transactions" testIdPrefix="transaction-report"
            empty={<p className="report-state">No transactions</p>} />
        </div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label="transactions" testId="transaction-report-count" pending={loading}
          onPageChange={(next) => { if (!loading && next >= 1 && next <= pageCount) setPage(next); }} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </>}
    </section>
    {details && <Details row={details} format={value} onClose={() => setDetails(null)} />}
  </div>;
}

export default function TransactionReport() {
  const session = useAdminSession();
  const allowed = session.status === 'authenticated' && canReadResource(session.user, 'report_transactions');
  return <AdminLayout title={REPORT_NAME}>{allowed
    ? <Report key={`${session.user.id}/${sessionEpoch()}`} />
    : <section className="admin-panel report-state" role="alert">Access denied</section>}</AdminLayout>;
}
