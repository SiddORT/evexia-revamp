import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FileDown, ShieldCheck, UsersRound, X } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { canReadResource } from '../../auth/capabilities.js';
import { useAdminDateFormatters, useAdminPreferences } from '../../components/admin/adminPreferences.js';
import DataTable from '../../components/admin/DataTable.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import { ReportFilters, ReportHeading, serialColumn } from '../../components/admin/ReportLayout.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import BoosterMRSelect from '../../components/admin/BoosterMRSelect.jsx';
import ReportExportGate from '../../components/admin/ReportExportGate.jsx';
import DashboardRemoteSelect from '../../components/admin/dashboard/DashboardRemoteSelect.jsx';
import { usePlatformConfirm } from '../../components/PlatformConfirmation.jsx';
import { NEXT_DOSES } from '../../services/serverUpcomingDosage.js';
import {
  CONVERSION_METRICS, EMPTY_BOOSTER_FILTERS, exportBoosterReport, listBoosterConversionEvidence,
  exportUpcomingDosageRows, listBoosterConversions, listBoosterNotifications, stopBooster,
} from '../../services/boosterReports.js';
import { reportName } from '../../services/reportCatalogue.js';
import '../../components/admin/dashboard/dashboard.css';
import './BoosterReports.css';

const number = (value) => value === null || value === undefined || value === '' ? '—'
  : Number.isFinite(Number(value)) ? Number(value).toLocaleString() : '—';
const monthLabel = (value) => {
  if (!/^\d{4}-\d{2}$/.test(value || '')) return value || '—';
  return new Date(`${value}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
};
const asIds = (items) => (items || []).map((item) => typeof item === 'object' ? item.value : item);
const NOTIFICATION_SCOPES = [['all', 'All notifications'], ['filtered', 'Filtered result'], ['selected', 'Selected rows']];
const filterKey = (filters) => JSON.stringify({ ...filters, mr_id: asIds(filters.mr_id).map(String).sort() });

const UPCOMING_DOSAGE_NAME = reportName('upcoming-dosage');
const BOOSTER_CONVERSIONS_NAME = reportName('booster-conversions');

export function UpcomingDosageReport() {
  const { user } = useAdminSession();
  if (!canReadResource(user, 'report_upcoming_dosage')) return <AdminLayout title={UPCOMING_DOSAGE_NAME}><section className="admin-panel booster-denied" role="alert"><ShieldCheck size={20} />Report permission is required.</section></AdminLayout>;
  return <AdminLayout title={UPCOMING_DOSAGE_NAME}><NotificationReport admin /></AdminLayout>;
}

export function MRBoosterNotifications() { return <NotificationReport />; }

function NotificationReport({ admin = false }) {
  const title = admin ? UPCOMING_DOSAGE_NAME : 'Booster Notifications';
  const { user } = useAdminSession();
  const { date, timestampDate } = useAdminDateFormatters();
  const confirm = usePlatformConfirm();
  const [draft, setDraft] = useState({ ...EMPTY_BOOSTER_FILTERS });
  const [applied, setApplied] = useState({ ...EMPTY_BOOSTER_FILTERS });
  const [result, setResult] = useState({ items: [], total: 0, scope: {} });
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(10);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState(() => new Set());
  const [exportScope, setExportScope] = useState('filtered'), [format, setFormat] = useState('xlsx');
  const [exporting, setExporting] = useState(false), [exportError, setExportError] = useState('');
  const headerCheck = useRef(null), exportAbort = useRef(null);
  const [dateError, setDateError] = useState(''), [teamView, setTeamView] = useState(false);
  const [busyStop, setBusyStop] = useState('');
  const refresh = () => setRevision((n) => n + 1);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    const filters = { ...applied, mr_id: admin ? asIds(applied.mr_id) : result.scope?.manager
      ? (teamView ? asIds(applied.mr_id) : result.scope.mrId ? [String(result.scope.mrId)] : [])
      : [] };
    listBoosterNotifications(filters, { admin, offset: (page - 1) * pageSize, limit: pageSize, signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setResult(data);
        if (!admin && data.scope?.manager && !teamView) {
          const own = data.scope.mrId ? [String(data.scope.mrId)] : [];
          setApplied((v) => asIds(v.mr_id).join('|') === own.join('|') ? v : ({ ...v, mr_id: own }));
          setDraft((v) => asIds(v.mr_id).join('|') === own.join('|') ? v : ({ ...v, mr_id: own }));
        }
        if (!data.items.length && data.total && page > 1) setPage(Math.ceil(data.total / pageSize));
      }).catch((cause) => {
        if (!controller.signal.aborted) { setError(cause.message); setResult((v) => ({ ...v, items: [], total: 0 })); }
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [admin, applied, page, pageSize, revision, teamView]);

  function apply(event) {
    event.preventDefault();
    if (draft.from_date && draft.to_date && draft.from_date > draft.to_date) { setDateError('From date must be on or before To date.'); return; }
    const next = { ...draft, search: draft.search.trim() };
    if (filterKey(next) !== filterKey(applied)) setSelected(new Set());
    setApplied(next); setPage(1); setDateError(''); setExportError('');
  }
  function reset() {
    const mr_id = !admin && result.scope?.manager && !teamView && result.scope.mrId ? [String(result.scope.mrId)] : [];
    const next = { ...EMPTY_BOOSTER_FILTERS, mr_id };
    if (filterKey(next) !== filterKey(applied)) setSelected(new Set());
    setDraft(next); setApplied(next); setPage(1); setDateError(''); setExportError('');
  }
  useEffect(() => () => exportAbort.current?.abort(), []);
  const pageSelected = result.items.filter((row) => selected.has(row.id)).length;
  useEffect(() => {
    if (headerCheck.current) headerCheck.current.indeterminate = pageSelected > 0 && pageSelected < result.items.length;
  });
  const toggle = (ids, on) => setSelected((previous) => {
    const next = new Set(previous);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    return next;
  });
  const exportDisabled = exporting || (exportScope !== 'all' && (loading || Boolean(error))) || (exportScope === 'selected' && !selected.size);
  async function download() {
    setExporting(true); setExportError('');
    const controller = new AbortController();
    exportAbort.current = controller;
    try {
      await exportUpcomingDosageRows({ format, scope: exportScope,
        filters: exportScope === 'all' ? {} : { ...applied, mr_id: asIds(applied.mr_id) },
        keys: exportScope === 'selected' ? [...selected] : [] }, { signal: controller.signal });
    } catch (cause) { if (!controller.signal.aborted) setExportError(cause.message); }
    finally { if (!controller.signal.aborted) setExporting(false); }
  }
  async function stop(row) {
    if (!row.canStop || busyStop) return;
    const accepted = await confirm(`Stop the booster notification for ${row.patient?.name || 'this patient'}? The patient record will not change.`, {
      title: 'Stop booster notification', actionLabel: 'Stop notification', cancelLabel: 'Keep active', destructive: true,
    });
    if (!accepted) return;
    setBusyStop(String(row.id));
    try { await stopBooster(row.patientId, row.id); refresh(); }
    catch (cause) { setError(cause.message); }
    finally { setBusyStop(''); }
  }
  const fact = (label, value) => value ? <span className="booster-fact"><small>{label}</small>{value}</span> : null;
  const masked = !admin;
  const column = (key, group, label, render) => ({ key, group, label, render: (r) => render(r) || '—' });
  const stateBadge = (r) => <em className={`booster-status booster-status--${r.state || 'open'}`}>{String(r.state || 'open').replaceAll('_', ' ')}</em>;
  // The server blanks the MR number for patients with a current MR, so the column appears only when a row has one.
  const hasMrContact = result.items.some((r) => r.mr?.phone);
  const adminColumns = [
    { key: 'select', label: <input ref={headerCheck} type="checkbox" aria-label="Select this page" checked={result.items.length > 0 && pageSelected === result.items.length} disabled={loading || !result.items.length} onChange={(event) => toggle(result.items.map((r) => r.id), event.target.checked)} />,
      render: (r) => <input type="checkbox" aria-label={`Select notification for ${r.patient?.name || r.orderNumber}`} checked={selected.has(r.id)} onChange={(event) => toggle([r.id], event.target.checked)} /> },
    serialColumn,
    column('patient-name', 'Patient', 'Name', (r) => r.patient?.name),
    column('patient-contact', 'Patient', 'Contact', (r) => r.patient?.phone),
    column('order-id', 'Previous order', 'Order ID', (r) => r.orderNumber),
    column('order-date', 'Previous order', 'Date', (r) => date(r.orderDate)),
    column('order-dosage', 'Previous order', 'Dosage', (r) => r.dosage),
    column('mr-name', 'MR', 'Name', (r) => r.mr?.name),
    ...(hasMrContact ? [column('mr-contact', 'MR', 'Contact', (r) => r.mr?.phone)] : []),
    column('doctor-name', 'Doctor', 'Name', (r) => r.doctor?.name),
    column('doctor-contact', 'Doctor', 'Contact', (r) => r.doctor?.phone),
    column('progress-status', 'Order progress', 'Status', (r) => r.orderStatus),
    column('progress-shipped', 'Order progress', 'Shipped', (r) => r.shippedAt && timestampDate(r.shippedAt)),
    column('progress-payment', 'Order progress', 'Payment', (r) => r.paymentStatus),
    column('due-dosage', 'Booster due', 'Next dosage', (r) => r.nextDosage),
    column('due-date', 'Booster due', 'Due date', (r) => date(r.dueDate)),
    column('due-state', 'Booster due', 'State', stateBadge),
  ];
  const columns = admin ? adminColumns : [
    serialColumn,
    { key: 'patient', label: 'Patient', render: (r) => <div className="booster-person"><strong>{r.patient?.name || '—'}</strong>{!masked && r.patient?.phone && <small>{r.patient.phone}</small>}</div> },
    { key: 'order', label: 'Previous order', render: (r) => <div className="booster-facts">{fact('Order', r.orderNumber)}{fact('Date', date(r.orderDate))}{fact('Dosage', r.dosage)}</div> },
    { key: 'team', label: 'MR / Doctor', render: (r) => <div className="booster-facts">{fact('MR', [r.mr?.name, !masked && r.mr?.phone].filter(Boolean).join(' · '))}{fact('Doctor', [r.doctor?.name, !masked && r.doctor?.phone].filter(Boolean).join(' · '))}</div> },
    { key: 'fulfillment', label: 'Order progress', render: (r) => <div className="booster-facts">{fact('Status', r.orderStatus)}{fact('Shipped', r.shippedAt ? timestampDate(r.shippedAt) : '')}{fact('Payment', r.paymentStatus)}</div> },
    { key: 'due', label: 'Booster due', render: (r) => <div className="booster-due"><strong>{r.nextDosage || '—'}</strong><span>{date(r.dueDate)}</span>{stateBadge(r)}</div> },
    ...(!admin ? [{ key: 'action', label: 'Action', render: (r) => {
      return r.canStop ? <button type="button" className="admin-button admin-button--secondary booster-stop" disabled={busyStop === String(r.id)} onClick={() => stop(r)}>{busyStop === String(r.id) ? 'Stopping…' : 'Stop'}</button> : <span className="booster-muted">{r.state === 'stopped' ? 'Stopped' : '—'}</span>;
    } }] : []),
  ];
  const pageCount = Math.max(1, Math.ceil(result.total / pageSize));

  return <div className="report-page booster-page">
    <ReportHeading title={title} />
    {!admin && <div className="booster-privacy"><ShieldCheck size={17} aria-hidden="true" /><span>Patient and doctor contact details are hidden in MR views.</span><span className="booster-privacy__divider" />No patient or order screens are linked from this report.</div>}
    {result.scope?.manager && <section className="booster-scope" aria-label="Manager scope">
      <span className="booster-scope__icon"><UsersRound size={17} /></span><div><strong>Team scope</strong><small>Self and direct reports only</small></div>
      <label className="booster-toggle"><input type="checkbox" checked={teamView} onChange={(event) => { const next = event.target.checked; setTeamView(next); if (!next) { const own = result.scope.mrId ? [{ value: String(result.scope.mrId), label: 'My notifications' }] : []; setDraft((v) => ({ ...v, mr_id: own })); setApplied((v) => ({ ...v, mr_id: own })); } else { setDraft((v) => ({ ...v, mr_id: [] })); setApplied((v) => ({ ...v, mr_id: [] })); } setPage(1); }} /><span>Team view</span></label>
    </section>}
    <section className="admin-panel report-panel">
      <ReportFilters refreshLabel="Refresh notifications" onRefresh={refresh} onReset={reset} onApply={apply}
        search={draft.search} onSearchChange={(search) => setDraft((v) => ({ ...v, search }))} searchMaxLength={200} searchLabel="Search patient, order, MR or doctor" searchPlaceholder="Search patient, order, MR or doctor" searchTestId="input-booster-search">
        {(admin || (result.scope?.manager && teamView)) && <div className="report-field"><span>MR</span><BoosterMRSelect id="booster-mrs" admin={admin} value={draft.mr_id} onChange={(mr_id) => setDraft((v) => ({ ...v, mr_id }))} /></div>}
        {admin && <div className="report-field"><span>Zone</span><DashboardRemoteSelect resource="zones" label="Zone" value={draft.zone_id} onChange={(zone_id) => setDraft((v) => ({ ...v, zone_id }))} placeholder="All zones" owner={user?.id} showPageCount={false} /></div>}
        {(admin || result.scope?.manager) && <div className="report-field"><span>Category</span><SearchableSelect id="booster-category" label="Category" value={draft.category} options={[{ value: 'active', label: 'Active' }, { value: 'reengagement', label: 'Re-engagement Due' }]} onChange={(category) => setDraft((v) => ({ ...v, category }))} placeholder="All categories" viewportMenu /></div>}
        <div className="report-field"><span>Next dosage</span><SearchableSelect id="booster-dose" label="Next Dosage" value={draft.next_dosage} options={NEXT_DOSES.map((dose) => ({ value: dose, label: dose }))} onChange={(next_dosage) => setDraft((v) => ({ ...v, next_dosage }))} placeholder="All dosages" viewportMenu /></div>
        <label className="report-field"><span>Due from</span><input type="date" value={draft.from_date} max={draft.to_date || undefined} onChange={(e) => setDraft((v) => ({ ...v, from_date: e.target.value }))} /></label>
        <label className="report-field"><span>Due to</span><input type="date" value={draft.to_date} min={draft.from_date || undefined} onChange={(e) => setDraft((v) => ({ ...v, to_date: e.target.value }))} /></label>
        {dateError && <p className="report-error" role="alert">{dateError}</p>}
      </ReportFilters>
      {admin && <div className="report-extras">
        <ReportExportGate slug="upcoming-dosage">
        <div className="report-export">
          <select className="admin-select" aria-label="Export rows" value={exportScope} onChange={(event) => setExportScope(event.target.value)}>
            {NOTIFICATION_SCOPES.map(([value, label]) => <option key={value} value={value}>{value === 'selected' ? `${label} (${selected.size})` : label}</option>)}
          </select>
          <select className="admin-select" aria-label="Export format" value={format} onChange={(event) => setFormat(event.target.value)}>
            {['pdf', 'xlsx', 'csv'].map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}
          </select>
          <button type="button" className="admin-button" disabled={exportDisabled} onClick={download} data-testid="button-export-booster"><Download size={15} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export'}</button>
          {selected.size > 0 && <button type="button" className="admin-button admin-button--secondary" onClick={() => setSelected(new Set())}>Clear selection</button>}
        </div>
        </ReportExportGate>
        {exportError && <p role="alert" className="report-error">{exportError}</p>}
      </div>}
      {error ? <div className="report-state" role="alert"><strong>Report unavailable</strong><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={refresh}>Retry</button></div> : <>
        <div className="report-table"><DataTable columns={columns} rows={result.items} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(r) => r.id} label={title} testIdPrefix="booster" tableClassName={admin ? 'booster-admin-table' : 'booster-table'} empty={<div className="report-state"><ShieldCheck size={28} aria-hidden="true" /><strong>No booster work matches these filters</strong><p>Try a wider due-date range or clear one of the filters.</p></div>} /></div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={result.total} total={result.total} label="notifications" disabled={loading} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} testId="booster-count" />
      </>}
    </section>
  </div>;
}

export function AdminBoosterConversions() {
  const { user } = useAdminSession();
  if (!canReadResource(user, 'report_booster')) return <AdminLayout title={BOOSTER_CONVERSIONS_NAME}><section className="admin-panel booster-denied" role="alert"><ShieldCheck size={20} />Report permission is required.</section></AdminLayout>;
  return <AdminLayout title={BOOSTER_CONVERSIONS_NAME}><ConversionReport admin /></AdminLayout>;
}
export function MRBoosterConversions() { return <ConversionReport />; }

const EMPTY_CONVERSION_FILTERS = Object.freeze({ search: '', month_from: '', month_to: '', mr_id: [] });

// MR team exports keep their existing rule; only the Admin report needs Export.
function ExportAccess({ admin, children }) {
  return admin ? <ReportExportGate slug="booster-conversions">{children}</ReportExportGate> : children;
}

function ConversionReport({ admin = false }) {
  const title = admin ? BOOSTER_CONVERSIONS_NAME : 'Booster Conversions';
  const { date } = useAdminDateFormatters();
  const { theme, appearance } = useAdminPreferences();
  const [draft, setDraft] = useState({ ...EMPTY_CONVERSION_FILTERS });
  const [applied, setApplied] = useState({ ...EMPTY_CONVERSION_FILTERS });
  const [result, setResult] = useState({ items: [], total: 0, scope: {} });
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(10);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  const [exporting, setExporting] = useState(false), [message, setMessage] = useState('');
  const [filterError, setFilterError] = useState('');
  const [drill, setDrill] = useState(null);
  const [drillPage, setDrillPage] = useState(1), [drillSize, setDrillSize] = useState(10);
  const refresh = () => setRevision((n) => n + 1);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    listBoosterConversions({ ...applied, mr_id: asIds(applied.mr_id), offset: (page - 1) * pageSize, limit: pageSize }, { admin, signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult(data); })
      .catch((cause) => { if (!controller.signal.aborted) { setError(cause.message); setResult((v) => ({ ...v, items: [], total: 0 })); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [admin, applied, page, pageSize, revision]);
  useEffect(() => { setDrillPage(1); }, [drill?.month, drill?.mrId, drill?.metric]);
  const [evidence, setEvidence] = useState({ items: [], total: 0 });
  const [evidenceLoading, setEvidenceLoading] = useState(false), [evidenceError, setEvidenceError] = useState('');
  const [evidenceRevision, setEvidenceRevision] = useState(0);
  useEffect(() => {
    if (!drill) return undefined;
    const controller = new AbortController(); setEvidenceLoading(true); setEvidenceError('');
    listBoosterConversionEvidence({ ...drill, offset: (drillPage - 1) * drillSize, limit: drillSize }, { admin, signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setEvidence(data); })
      .catch((cause) => { if (!controller.signal.aborted) { setEvidenceError(cause.message); setEvidence({ items: [], total: 0 }); } })
      .finally(() => { if (!controller.signal.aborted) setEvidenceLoading(false); });
    return () => controller.abort();
  }, [admin, drill, drillPage, drillSize, evidenceRevision]);
  async function doExport(format) {
    setExporting(true); setMessage('');
    const path = admin ? '/api/v1/admin/reports/booster-conversions' : '/api/v1/mr/booster-notifications/conversions';
    try { const count = await exportBoosterReport(path, { ...applied, mr_id: asIds(applied.mr_id) }, format, `booster-conversions.${format}`); setMessage({ ok: true, text: `${format.toUpperCase()} prepared${Number.isFinite(count) ? ` with ${count} rows` : ''}.` }); }
    catch (cause) { setMessage({ ok: false, text: cause.message }); }
    finally { setExporting(false); }
  }
  function apply(event) {
    event.preventDefault();
    if (draft.month_from && draft.month_to && draft.month_from > draft.month_to) { setFilterError('From month must be on or before To month.'); return; }
    setFilterError(''); setApplied({ ...draft, search: draft.search.trim(), mr_id: asIds(draft.mr_id) }); setPage(1); setMessage('');
  }
  function reset() {
    setDraft({ ...EMPTY_CONVERSION_FILTERS }); setApplied({ ...EMPTY_CONVERSION_FILTERS }); setPage(1); setMessage(''); setFilterError('');
  }
  const metrics = Object.fromEntries(CONVERSION_METRICS);
  const columns = [
    serialColumn,
    { key: 'month', label: 'Due month', render: (r) => <strong>{monthLabel(r.month)}</strong> },
    { key: 'mr', label: 'Medical representative', render: (r) => <div className="booster-person"><span>{r.mrName || '—'}</span>{r.mrCode && <small>{r.mrCode}</small>}</div> },
    ...CONVERSION_METRICS.map(([key, label]) => ({ key, label, align: 'right', render: (r) => r[key] == null ? '—' : <button type="button" className="booster-metric-link" aria-label={`View ${number(r[key])} ${label.toLowerCase()} records for ${r.mrName}, ${monthLabel(r.month)}`} onClick={() => setDrill({ month: r.month, mrId: r.mrId, metric: key, mrName: r.mrName, mrCode: r.mrCode })}>{number(r[key])}</button> })),
    { key: 'dueMonthPercent', label: 'Due-month conversion', align: 'right', render: (r) => <button type="button" className="booster-percent" aria-label={`View due-month conversions for ${r.mrName}, ${monthLabel(r.month)}`} onClick={() => setDrill({ month: r.month, mrId: r.mrId, metric: 'convertedDueMonth', mrName: r.mrName, mrCode: r.mrCode })}>{r.dueMonthPercent == null ? '—' : `${Number(r.dueMonthPercent).toFixed(1)}%`}</button> },
    { key: 'overallPercent', label: 'Overall conversion', align: 'right', render: (r) => <button type="button" className="booster-percent booster-percent--overall" aria-label={`View all conversions for ${r.mrName}, ${monthLabel(r.month)}`} onClick={() => setDrill({ month: r.month, mrId: r.mrId, metric: 'converted', mrName: r.mrName, mrCode: r.mrCode })}>{r.overallPercent == null ? '—' : `${Number(r.overallPercent).toFixed(1)}%`}</button> },
  ];
  const evidenceColumns = [
    { key: 'patient', label: 'Patient', render: (r) => <div className="booster-person"><strong>{r.patient?.name || r.patientName || '—'}</strong>{admin && r.patient?.phone && <small>{r.patient.phone}</small>}</div> },
    { key: 'order', label: 'Order evidence', render: (r) => <div className="booster-facts">
      <span className="booster-fact"><small>Due order</small>{r.sourceOrder?.number || r.orderNumber || '—'}</span>
      <span className="booster-fact"><small>Due date</small>{date(r.dueDate || r.sourceOrder?.date)}</span>
      {r.conversionOrder && <span className="booster-fact"><small>Booster order</small>{r.conversionOrder.number || '—'} · {date(r.conversionOrder.date)}</span>}
      {r.conversionOrder?.dosage && <span className="booster-fact"><small>Dosage</small>{r.conversionOrder.dosage}</span>}
    </div> },
    { key: 'status', label: 'Outcome', render: (r) => r.state || r.outcome || '—' },
    ...(admin ? [{ key: 'mr', label: 'MR', render: (r) => r.mr?.name || r.mrName || '—' }] : []),
  ];
  const pageCount = Math.max(1, Math.ceil(result.total / pageSize));
  const evidenceCount = Math.max(1, Math.ceil(evidence.total / drillSize));
  return <div className="report-page booster-page">
    <ReportHeading title={title}>
      <ExportAccess admin={admin}>
      <DropdownMenu.Root><DropdownMenu.Trigger asChild><button type="button" className="admin-button admin-button--secondary" disabled={exporting}><FileDown size={15} />{exporting ? 'Preparing…' : 'Export'}<ChevronDown size={14} /></button></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content className="admin-dropdown__menu" data-admin-theme={theme} data-admin-appearance={appearance} align="end">
          <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => doExport('xlsx')}>Download Excel</DropdownMenu.Item><DropdownMenu.Item className="admin-dropdown__item" onSelect={() => doExport('pdf')}>Download PDF</DropdownMenu.Item>
        </DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>
      </ExportAccess>
    </ReportHeading>
    {!admin && <div className="booster-privacy"><ShieldCheck size={17} /><span>Patient contact details are hidden. Figures include only your server-authorized team.</span></div>}
    {message && <div className={`admin-feedback ${message.ok ? 'admin-feedback--success' : 'admin-feedback--error'}`} role={message.ok ? 'status' : 'alert'}>{message.text}</div>}
    <section className="admin-panel report-panel">
      <ReportFilters refreshLabel="Refresh conversions" onRefresh={refresh} onReset={reset} onApply={apply}
        search={draft.search} onSearchChange={(search) => setDraft((v) => ({ ...v, search }))} searchMaxLength={200} searchLabel="Search MR name or ID" searchPlaceholder="Search MR name or ID" searchTestId="input-booster-conversion-search">
        <label className="report-field"><span>Due month from</span><input type="month" value={draft.month_from} max={draft.month_to || undefined} onChange={(e) => setDraft((v) => ({ ...v, month_from: e.target.value }))} /></label>
        <label className="report-field"><span>Due month to</span><input type="month" value={draft.month_to} min={draft.month_from || undefined} onChange={(e) => setDraft((v) => ({ ...v, month_to: e.target.value }))} /></label>
        <div className="report-field"><span>MR</span><BoosterMRSelect id="conversion-mrs" admin={admin} value={draft.mr_id} onChange={(mr_id) => setDraft((v) => ({ ...v, mr_id }))} /></div>
        {filterError && <p className="report-error" role="alert">{filterError}</p>}
      </ReportFilters>
      {error ? <div className="report-state" role="alert"><strong>Conversion report unavailable</strong><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={refresh}>Retry</button></div> : <>
        <div className="report-table"><DataTable columns={columns} rows={result.items} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(r) => `${r.month}-${r.mrId}`} label={title} testIdPrefix="booster-conversion" tableClassName="booster-conversion-table" empty={<div className="report-state"><UsersRound size={28} aria-hidden="true" /><strong>No conversion figures for this range</strong><p>Adjust the month range or MR selection to review another period.</p></div>} /></div>
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={result.total} total={result.total} label="month / MR rows" disabled={loading} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} testId="booster-conversion-count" />
      </>}
    </section>
    {drill && <div className="booster-drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDrill(null); }}>
      <section className="booster-drawer" role="dialog" aria-modal="true" aria-labelledby="booster-drill-title">
        <header><div><p className="booster-eyebrow">Conversion evidence</p><h2 id="booster-drill-title">{metrics[drill.metric]} · {monthLabel(drill.month)}</h2><span>{drill.mrName || 'Authorized MR'}{drill.mrCode ? ` · ${drill.mrCode}` : ''}</span></div><button type="button" aria-label="Close evidence" onClick={() => setDrill(null)}><X size={18} /></button></header>
        <div className="booster-drawer__body">
          {evidenceError ? <div className="report-state" role="alert"><strong>Evidence unavailable</strong><p>{evidenceError}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setEvidenceRevision((n) => n + 1)}>Retry evidence</button></div>
            : <DataTable columns={evidenceColumns} rows={evidence.items} loading={evidenceLoading} rowKey={(r, i) => r.id || `${r.orderNumber}-${i}`} label="Patient and order evidence" testIdPrefix="booster-evidence" tableClassName="booster-evidence-table" empty={<div className="report-state"><strong>No evidence returned</strong><p>The selected figure has no visible records.</p></div>} />}
          <TablePagination page={drillPage} pageCount={evidenceCount} pageSize={drillSize} filtered={evidence.total} total={evidence.total} label="patients" disabled={evidenceLoading} onPageChange={setDrillPage} onPageSizeChange={(size) => { setDrillSize(size); setDrillPage(1); }} testId="booster-evidence-count" />
        </div>
      </section>
    </div>}
  </div>;
}
