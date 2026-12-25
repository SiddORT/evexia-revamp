import { useEffect, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown, Download } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import MasterFilterReset from '../../components/admin/MasterFilterReset.jsx';
import { ReportHeading, serialColumn } from '../../components/admin/ReportLayout.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import { useAdminDateFormatters, useAdminPreferences } from '../../components/admin/adminPreferences.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { canReadResource } from '../../auth/capabilities.js';
import ReportExportGate from '../../components/admin/ReportExportGate.jsx';
import { doctorLedgerRequest, sessionEpoch } from '../../auth/adminSession.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { money, named, TYPES } from './OrderDetailsReport.jsx';
import { reportName } from '../../services/reportCatalogue.js';
import '../../components/orders/orderCountSummary.css';
import './OrderDetailsReport.css';
import './DoctorLedgerReport.css';

const REPORT_NAME = reportName('doctor-ledger');

// Lupin is never due, so it has no ledger.
const LEDGER_TYPES = TYPES.filter((type) => type.value !== 'Lupin');
const CARDS = [['opening', 'Opening Bal'], ['debits', 'Debits'], ['credits', 'Credits'], ['due', 'Due Bal'], ['unverified', 'Unverified']];

// The default range is the last 30 days, ending today in India.
function defaults() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const from = new Date(`${today}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 29);
  return { date_from: from.toISOString().slice(0, 10), date_to: today, doctor_id: '', order_type: '' };
}

function Report() {
  const { date: formatDate } = useAdminDateFormatters();
  const { theme, appearance } = useAdminPreferences();
  const [draft, setDraft] = useState(defaults);
  const [applied, setApplied] = useState(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [doctors, setDoctors] = useState([]);
  const [optionsError, setOptionsError] = useState('');
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const [exporting, setExporting] = useState('');
  const [exportError, setExportError] = useState('');
  const exportAbort = useRef(null);

  const change = (patch) => setDraft((current) => ({ ...current, ...patch }));
  const cancelExport = () => { exportAbort.current?.abort(); setExporting(''); setExportError(''); };

  useEffect(() => {
    const controller = new AbortController();
    setOptionsError('');
    doctorLedgerRequest('/options', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setDoctors(data.doctors); })
      .catch((failure) => { if (!controller.signal.aborted) setOptionsError(failure.message); });
    return () => controller.abort();
  }, [optionsAttempt]);

  const query = JSON.stringify([applied, page, pageSize, revision]);
  useEffect(() => {
    if (!applied) return undefined;
    const controller = new AbortController();
    setError('');
    doctorLedgerRequest('', { params: { ...applied, offset: (page - 1) * pageSize, limit: pageSize }, signal: controller.signal })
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

  const current = applied && result?.query === query ? result : null;
  const loading = Boolean(applied) && !current && !error;
  const rows = current?.items || [];
  const total = current?.total || 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const valid = draft.doctor_id && draft.date_from && draft.date_to && draft.date_from <= draft.date_to;

  const apply = (event) => {
    event.preventDefault();
    if (!valid) return;
    cancelExport();
    setApplied({ ...draft }); setPage(1); setError(''); setRevision((value) => value + 1);
  };
  const reset = () => {
    cancelExport();
    setDraft(defaults()); setApplied(null); setResult(null); setError(''); setPage(1);
  };

  const download = async (report, format) => {
    setExportError(''); setExporting(`${report}-${format}`);
    const controller = new AbortController();
    exportAbort.current = controller;
    try {
      const filters = Object.fromEntries(Object.entries(applied).filter(([, value]) => value !== ''));
      const blob = await doctorLedgerRequest('/export', { body: { format, report, filters }, signal: controller.signal });
      downloadServerBlob(blob, `evexia-${report === 'ledger' ? 'doctor-ledger' : 'doctor-outstanding'}.${format}`);
    } catch (failure) {
      if (!controller.signal.aborted) setExportError(failure.message);
    } finally {
      if (!controller.signal.aborted) setExporting('');
    }
  };
  const exportDisabled = !applied || Boolean(exporting);
  const label = (key, idle) => (exporting === key ? 'Exporting…' : idle);

  const amount = (value) => (value == null ? '—' : money(value));
  const columns = [
    { ...serialColumn, label: 'Sr. No.' },
    { key: 'date', label: 'Date', render: (row) => formatDate(row.date) },
    { key: 'particulars', label: 'Particulars', render: (row) => <span className="dlr-particulars">{row.particulars}{row.unverified && <span className="dlr-unverified">Unverified</span>}</span> },
    { key: 'debit', label: 'Debit Amount (₹)', align: 'right', render: (row) => amount(row.debit) },
    { key: 'credit', label: 'Credit Amount (₹)', align: 'right', render: (row) => amount(row.credit) },
    { key: 'balance', label: 'Due Balance (₹)', align: 'right', render: (row) => amount(row.balance) },
  ];

  return <div className="report-page odr dlr">
    <ReportHeading title={REPORT_NAME}>
      <ReportExportGate slug="doctor-ledger">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button type="button" className="admin-button admin-button--secondary" disabled={exportDisabled} data-testid="button-doctor-ledger-outstanding">
            {exporting.startsWith('outstanding') ? 'Exporting…' : 'Outstanding Report'}<ChevronDown size={15} aria-hidden="true" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="admin-dropdown__menu" data-admin-theme={theme} data-admin-appearance={appearance} align="end" sideOffset={6} collisionPadding={12}>
            <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => void download('outstanding', 'pdf')}>PDF</DropdownMenu.Item>
            <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => void download('outstanding', 'xlsx')}>Excel</DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <button type="button" className="admin-button" disabled={exportDisabled} onClick={() => download('ledger', 'xlsx')} data-testid="button-doctor-ledger-excel"><Download size={15} aria-hidden="true" />{label('ledger-xlsx', 'Excel report')}</button>
      <button type="button" className="admin-button" disabled={exportDisabled} onClick={() => download('ledger', 'pdf')} data-testid="button-doctor-ledger-pdf"><Download size={15} aria-hidden="true" />{label('ledger-pdf', 'PDF report')}</button>
      </ReportExportGate>
    </ReportHeading>
    <section className="odr-cards" aria-label="Totals" aria-busy={loading}>
      {CARDS.map(([key, title]) => <div className="order-count-summary__card" key={key} data-testid={`card-doctor-ledger-${key}`}>
        <strong>{current ? money(current.summary[key]) : '—'}</strong><span>{title}</span>
      </div>)}
    </section>
    <section className="admin-panel report-panel">
      <form className="report-extras dlr-filters" onSubmit={apply} aria-label="Ledger filters">
        <div className="report-field">
          <label htmlFor="dlr-from">Date from *</label>
          <input id="dlr-from" type="date" required value={draft.date_from} max={draft.date_to || undefined} onChange={(event) => change({ date_from: event.target.value })} />
        </div>
        <div className="report-field">
          <label htmlFor="dlr-to">Date to *</label>
          <input id="dlr-to" type="date" required value={draft.date_to} min={draft.date_from || undefined} onChange={(event) => change({ date_to: event.target.value })} />
        </div>
        <div className="report-field">
          <label htmlFor="dlr-doctor">Doctor *</label>
          <SearchableSelect id="dlr-doctor" label="Doctor" value={draft.doctor_id} options={named(doctors)} placeholder="Select doctor" viewportMenu testId="select-doctor-ledger-doctor"
            onChange={(value) => change({ doctor_id: value || '' })} />
        </div>
        <div className="report-field">
          <label htmlFor="dlr-type">Order Type</label>
          <SearchableSelect id="dlr-type" label="Order Type" value={draft.order_type} options={LEDGER_TYPES} placeholder="All" viewportMenu testId="select-doctor-ledger-order-type"
            onChange={(value) => change({ order_type: value || '' })} />
        </div>
        <div className="dlr-filters__actions">
          <button type="submit" className="admin-button" disabled={!valid} data-testid="button-doctor-ledger-apply">Apply</button>
          <MasterFilterReset onClick={reset} testId="button-doctor-ledger-reset" />
        </div>
        {optionsError && <div className="dlr-filters__message" role="alert"><p className="report-error">{optionsError}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setOptionsAttempt((value) => value + 1)}>Retry</button></div>}
        {exportError && <p role="alert" className="report-error">{exportError}</p>}
      </form>
      {!applied ? null : error ? <div className="report-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => { setError(''); setRevision((value) => value + 1); }}>Retry</button></div> : <>
        <div className="report-table">
          <DataTable columns={columns} rows={rows} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(row) => row.key} label="Doctor ledger" testIdPrefix="doctor-ledger"
            empty={<p className="report-state">No transactions</p>} />
        </div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label="entries" testId="doctor-ledger-count" pending={loading}
          onPageChange={(next) => { if (!loading && next >= 1 && next <= pageCount) setPage(next); }} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
      </>}
    </section>
  </div>;
}

export default function DoctorLedgerReport() {
  const session = useAdminSession();
  const allowed = session.status === 'authenticated' && canReadResource(session.user, 'report_doctor_ledger');
  return <AdminLayout title={REPORT_NAME}>{allowed
    ? <Report key={`${session.user.id}/${sessionEpoch()}`} />
    : <section className="admin-panel report-state" role="alert">Access denied</section>}</AdminLayout>;
}
