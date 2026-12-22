import { useEffect, useRef, useState } from 'react';
import { Download, Search } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import OrderListingFilters from '../../components/admin/OrderListingFilters.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { isSuperAdminIdentity } from '../../auth/capabilities.js';
import { doctorsReportRequest, sessionEpoch } from '../../auth/adminSession.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { formatCount } from '../../services/serverAdminDashboard.js';
import { money, named, Person, TYPES } from './OrderDetailsReport.jsx';
import './OrderDetailsReport.css';
import './DoctorsReport.css';

const EMPTY = { mr_id: '', doctor_id: '', order_type: '', zone_id: '', hq_id: '', area_id: '', date_from: '', date_to: '', search: '' };
const SCOPES = [['all', 'All doctors'], ['filtered', 'Filtered result'], ['selected', 'Selected rows']];
const FIGURES = [...TYPES, { value: 'total', label: 'Total' }];

function Report() {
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
    doctorsReportRequest('/options', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOptions(data); })
      .catch((failure) => { if (!controller.signal.aborted) setOptionsError(failure.message); });
    return () => controller.abort();
  }, [revision]);

  const query = JSON.stringify([filters, page, pageSize, revision]);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    doctorsReportRequest('', { params: { ...filters, offset: (page - 1) * pageSize, limit: pageSize }, signal: controller.signal })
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
      const blob = await doctorsReportRequest('/export', {
        body: { format, scope, filters: scope === 'all' ? {} : sent, keys: scope === 'selected' ? [...selected] : [] },
        signal: controller.signal,
      });
      downloadServerBlob(blob, `evexia-doctors-report.${format}`);
    } catch (failure) {
      if (!controller.signal.aborted) setExportError(failure.message);
    } finally {
      if (!controller.signal.aborted) setExporting(false);
    }
  };

  const figures = (field, group, render) => FIGURES.map(({ value, label }) => ({
    key: `${field}-${value}`, label, group, align: 'right', render: (row) => render(row[field][value]),
  }));
  const columns = [
    { key: 'select', label: <input ref={headerCheck} type="checkbox" aria-label="Select this page" checked={rows.length > 0 && pageSelected === rows.length} disabled={!rows.length} onChange={(event) => toggle(rows.map((row) => row.key), event.target.checked)} />,
      render: (row) => <input type="checkbox" aria-label={`Select doctor ${row.doctor.code}`} checked={selected.has(row.key)} onChange={(event) => toggle([row.key], event.target.checked)} /> },
    { key: 'doctor', label: 'Doctor', render: (row) => <Person value={row.doctor} /> },
    { key: 'mr', label: 'MR', render: (row) => <Person value={row.mr} /> },
    ...figures('counts', 'Order count', (value) => (value == null ? '—' : formatCount(value))),
    ...figures('revenue', 'Revenue', money),
  ];

  const headquarters = options.headquarters.filter((item) => !filters.zone_id || item.zoneId === filters.zone_id);
  const areas = options.areas.filter((item) => (filters.hq_id ? item.hqId === filters.hq_id : headquarters.some((hq) => hq.id === item.hqId)));
  const select = (key, label, list, patch) => <div className="odr-field">
    <label htmlFor={`drr-${key}`}>{label}</label>
    <SearchableSelect id={`drr-${key}`} label={label} value={filters[key]} options={list} placeholder="All" viewportMenu testId={`select-doctors-report-${key}`}
      onChange={(value) => change(patch ? patch(value || '') : { [key]: value || '' })} />
  </div>;

  return <div className="odr drr">
    <div className="admin-page-head"><div><h1>Doctors Report</h1></div></div>
    <section className="admin-panel odr-panel">
      <div className="odr-filters">
        <OrderListingFilters compactToolbar onRefresh={() => setRevision((value) => value + 1)} refreshLabel="Refresh doctors"
          onReset={() => { setSearch(''); change(EMPTY); }}
          search={<label className="admin-search odr-search"><Search size={15} aria-hidden="true" /><input type="search" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search doctor or MR name or ID" placeholder="Search doctor or MR" data-testid="input-doctors-report-search" /></label>}>
          {select('mr_id', 'MR', named(options.mrs))}
          {select('doctor_id', 'Doctor', named(options.doctors))}
          {select('order_type', 'Order Type', TYPES)}
          {select('zone_id', 'Zone', named(options.zones), (value) => ({ zone_id: value, hq_id: '', area_id: '' }))}
          {select('hq_id', 'HQ', named(headquarters), (value) => ({ hq_id: value, area_id: '' }))}
          {select('area_id', 'Area', named(areas))}
          <div className="odr-field"><label htmlFor="drr-from">From</label><input id="drr-from" type="date" value={filters.date_from} max={filters.date_to || undefined} onChange={(event) => change({ date_from: event.target.value })} /></div>
          <div className="odr-field"><label htmlFor="drr-to">To</label><input id="drr-to" type="date" value={filters.date_to} min={filters.date_from || undefined} onChange={(event) => change({ date_to: event.target.value })} /></div>
        </OrderListingFilters>
        {optionsError && <p role="alert" className="odr-error">{optionsError}</p>}
        <div className="odr-export">
          <select className="admin-select" aria-label="Export rows" value={scope} onChange={(event) => setScope(event.target.value)}>
            {SCOPES.map(([value, label]) => <option key={value} value={value}>{value === 'selected' ? `${label} (${selected.size})` : label}</option>)}
          </select>
          <select className="admin-select" aria-label="Export format" value={format} onChange={(event) => setFormat(event.target.value)}>
            {['pdf', 'xlsx', 'csv'].map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}
          </select>
          <button type="button" className="admin-button" disabled={exportDisabled} onClick={download} data-testid="button-export-doctors-report"><Download size={15} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export'}</button>
          {selected.size > 0 && <button type="button" className="admin-button admin-button--secondary" onClick={() => setSelected(new Set())}>Clear selection</button>}
        </div>
        {exportError && <p role="alert" className="odr-error">{exportError}</p>}
      </div>
      {error ? <div className="odr-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((value) => value + 1)}>Retry</button></div> : <>
        <div className="odr-table">
          <DataTable columns={columns} rows={rows} loading={loading} rowKey={(row) => row.key} label="Doctors Report" testIdPrefix="doctors-report"
            empty={<p className="odr-state">No doctors</p>} />
        </div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label="doctors" testId="doctors-report-count" pending={loading}
          onPageChange={(next) => { if (!loading && next >= 1 && next <= pageCount) setPage(next); }} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </>}
    </section>
  </div>;
}

export default function DoctorsReport() {
  const session = useAdminSession();
  const allowed = session.status === 'authenticated' && isSuperAdminIdentity(session.user);
  return <AdminLayout title="Doctors Report">{allowed
    ? <Report key={`${session.user.id}/${sessionEpoch()}`} />
    : <section className="admin-panel odr-state" role="alert">Access denied</section>}</AdminLayout>;
}
