import { useEffect, useState } from 'react';
import { ChevronDown, FileDown, RefreshCw, Search, ShieldCheck, UsersRound, X } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { isSuperAdminIdentity } from '../../auth/capabilities.js';
import { useAdminDateFormatters, useAdminPreferences } from '../../components/admin/adminPreferences.js';
import DataTable from '../../components/admin/DataTable.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import BoosterMRSelect from '../../components/admin/BoosterMRSelect.jsx';
import DashboardRemoteSelect from '../../components/admin/dashboard/DashboardRemoteSelect.jsx';
import { usePlatformConfirm } from '../../components/PlatformConfirmation.jsx';
import { NEXT_DOSES } from '../../services/serverUpcomingDosage.js';
import {
  CONVERSION_METRICS, EMPTY_BOOSTER_FILTERS, exportBoosterReport, listBoosterConversionEvidence,
  listBoosterConversions, listBoosterNotifications, stopBooster,
} from '../../services/boosterReports.js';
import '../../kitsOrders.css';
import '../../components/admin/dashboard/dashboard.css';
import './BoosterReports.css';

const number = (value) => value === null || value === undefined || value === '' ? '—'
  : Number.isFinite(Number(value)) ? Number(value).toLocaleString() : '—';
const monthLabel = (value) => {
  if (!/^\d{4}-\d{2}$/.test(value || '')) return value || '—';
  return new Date(`${value}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
};
const asIds = (items) => (items || []).map((item) => typeof item === 'object' ? item.value : item);

export function UpcomingDosageReport() {
  const { user } = useAdminSession();
  if (!isSuperAdminIdentity(user)) return <AdminLayout title="Upcoming Dosage Notifications"><section className="admin-panel booster-denied" role="alert"><ShieldCheck size={20} />Super Admin access is required.</section></AdminLayout>;
  return <AdminLayout title="Upcoming Dosage Notifications"><NotificationReport admin /></AdminLayout>;
}

export function MRBoosterNotifications() { return <NotificationReport />; }

function NotificationReport({ admin = false }) {
  const title = admin ? 'Upcoming Dosage Notifications' : 'Booster Notifications';
  const { user } = useAdminSession();
  const { date, timestampDate } = useAdminDateFormatters();
  const { theme, appearance } = useAdminPreferences();
  const confirm = usePlatformConfirm();
  const [draft, setDraft] = useState({ ...EMPTY_BOOSTER_FILTERS });
  const [applied, setApplied] = useState({ ...EMPTY_BOOSTER_FILTERS });
  const [result, setResult] = useState({ items: [], total: 0, scope: {} });
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  const [exporting, setExporting] = useState(false), [exportNotice, setExportNotice] = useState(null);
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
    setApplied({ ...draft, search: draft.search.trim() }); setPage(1); setDateError(''); setExportNotice(null);
  }
  function reset() {
    const mr_id = !admin && result.scope?.manager && !teamView && result.scope.mrId ? [String(result.scope.mrId)] : [];
    const next = { ...EMPTY_BOOSTER_FILTERS, mr_id };
    setDraft(next); setApplied(next); setPage(1); setDateError(''); setExportNotice(null);
  }
  async function doExport(format) {
    if (exporting) return;
    setExporting(true); setExportNotice(null);
    try {
      const filters = { ...applied, mr_id: admin ? asIds(applied.mr_id) : result.scope?.manager
        ? (teamView ? asIds(applied.mr_id) : result.scope.mrId ? [String(result.scope.mrId)] : [])
        : [] };
      const count = await exportBoosterReport('/api/v1/admin/reports/upcoming-dosage', filters, format, `upcoming-dosage-notifications.${format}`);
      setExportNotice({ ok: true, message: `${format.toUpperCase()} prepared${Number.isFinite(count) ? ` with ${count} records` : ''}.` });
    } catch (cause) { setExportNotice({ ok: false, message: cause.message }); }
    finally { setExporting(false); }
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
  const columns = [
    { key: 'patient', label: 'Patient', render: (r) => <div className="booster-person"><strong>{r.patient?.name || '—'}</strong>{!masked && r.patient?.phone && <small>{r.patient.phone}</small>}</div> },
    { key: 'order', label: 'Previous order', render: (r) => <div className="booster-facts">{fact('Order', r.orderNumber)}{fact('Date', date(r.orderDate))}{fact('Dosage', r.dosage)}</div> },
    { key: 'team', label: 'MR / Doctor', render: (r) => <div className="booster-facts">{fact('MR', [r.mr?.name, !masked && r.mr?.phone].filter(Boolean).join(' · '))}{fact('Doctor', [r.doctor?.name, !masked && r.doctor?.phone].filter(Boolean).join(' · '))}</div> },
    { key: 'fulfillment', label: 'Order progress', render: (r) => <div className="booster-facts">{fact('Status', r.orderStatus)}{fact('Shipped', r.shippedAt ? timestampDate(r.shippedAt) : '')}{fact('Payment', r.paymentStatus)}</div> },
    { key: 'due', label: 'Booster due', render: (r) => <div className="booster-due"><strong>{r.nextDosage || '—'}</strong><span>{date(r.dueDate)}</span><em className={`booster-status booster-status--${r.state || 'open'}`}>{String(r.state || 'open').replaceAll('_', ' ')}</em></div> },
    ...(!admin ? [{ key: 'action', label: 'Action', render: (r) => {
      return r.canStop ? <button type="button" className="admin-button admin-button--secondary booster-stop" disabled={busyStop === String(r.id)} onClick={() => stop(r)}>{busyStop === String(r.id) ? 'Stopping…' : 'Stop'}</button> : <span className="booster-muted">{r.state === 'stopped' ? 'Stopped' : '—'}</span>;
    } }] : []),
  ];
  const pageCount = Math.max(1, Math.ceil(result.total / pageSize));

  return <div className="kits kits-listing booster-page">
    <div className="booster-heading">
      <div><p className="booster-eyebrow">{admin ? 'Immunotherapy · Super Admin' : 'Immunotherapy · MR workspace'}</p><h1>{title}</h1>
        <p>{admin ? 'Review submitted follow-up due dates by MR. This report does not open patient or order records.' : result.scope?.manager ? 'Your roster and direct reports, kept within this workspace.' : 'Your submitted follow-up work, with patient and doctor contacts protected.'}</p>
      </div>
      <div className="booster-heading__actions">
        <button type="button" className="admin-button admin-button--secondary" onClick={refresh} disabled={loading}><RefreshCw size={15} aria-hidden="true" />Refresh</button>
        {admin && <DropdownMenu.Root><DropdownMenu.Trigger asChild><button type="button" className="admin-button admin-button--secondary" disabled={exporting}><FileDown size={15} />{exporting ? 'Preparing…' : 'Export'}<ChevronDown size={14} /></button></DropdownMenu.Trigger>
          <DropdownMenu.Portal><DropdownMenu.Content className="admin-dropdown__menu" data-admin-theme={theme} data-admin-appearance={appearance} align="end" sideOffset={6}>
            <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => doExport('xlsx')}>Download Excel</DropdownMenu.Item>
            <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => doExport('pdf')}>Download PDF</DropdownMenu.Item>
          </DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>}
      </div>
    </div>
    {!admin && <div className="booster-privacy"><ShieldCheck size={17} aria-hidden="true" /><span>Patient and doctor contact details are hidden in MR views.</span><span className="booster-privacy__divider" />No patient or order screens are linked from this report.</div>}
    {result.scope?.manager && <section className="booster-scope" aria-label="Manager scope">
      <span className="booster-scope__icon"><UsersRound size={17} /></span><div><strong>Team scope</strong><small>Self and direct reports only</small></div>
      <label className="booster-toggle"><input type="checkbox" checked={teamView} onChange={(event) => { const next = event.target.checked; setTeamView(next); if (!next) { const own = result.scope.mrId ? [{ value: String(result.scope.mrId), label: 'My notifications' }] : []; setDraft((v) => ({ ...v, mr_id: own })); setApplied((v) => ({ ...v, mr_id: own })); } else { setDraft((v) => ({ ...v, mr_id: [] })); setApplied((v) => ({ ...v, mr_id: [] })); } setPage(1); }} /><span>Team view</span></label>
    </section>}
    {exportNotice && <div className={`admin-feedback ${exportNotice.ok ? 'admin-feedback--success' : 'admin-feedback--error'}`} role={exportNotice.ok ? 'status' : 'alert'}>{exportNotice.message}</div>}
    <section className="admin-panel booster-panel">
      <form className="booster-filters" onSubmit={apply}>
        <label className="kits-field booster-search"><span>Search</span><span className="booster-search__control"><Search size={15} /><input maxLength={200} value={draft.search} onChange={(e) => setDraft((v) => ({ ...v, search: e.target.value }))} placeholder="Patient, order, MR or doctor" /></span></label>
        {(admin || (result.scope?.manager && teamView)) && <label className="kits-field"><span>MR</span><BoosterMRSelect id="booster-mrs" admin={admin} value={draft.mr_id} onChange={(mr_id) => setDraft((v) => ({ ...v, mr_id }))} /></label>}
        {admin && <label className="kits-field"><span>Zone</span><DashboardRemoteSelect resource="zones" label="Zone" value={draft.zone_id} onChange={(zone_id) => setDraft((v) => ({ ...v, zone_id }))} placeholder="All zones" owner={user?.id} showPageCount={false} /></label>}
        {(admin || result.scope?.manager) && <label className="kits-field"><span>Category</span><SearchableSelect id="booster-category" label="Category" value={draft.category} options={[{ value: 'active', label: 'Active' }, { value: 'reengagement', label: 'Re-engagement Due' }]} onChange={(category) => setDraft((v) => ({ ...v, category }))} placeholder="All categories" viewportMenu /></label>}
        <label className="kits-field"><span>Next dosage</span><SearchableSelect id="booster-dose" label="Next Dosage" value={draft.next_dosage} options={NEXT_DOSES.map((dose) => ({ value: dose, label: dose }))} onChange={(next_dosage) => setDraft((v) => ({ ...v, next_dosage }))} placeholder="All dosages" viewportMenu /></label>
        <label className="kits-field"><span>Due from</span><input type="date" value={draft.from_date} max={draft.to_date || undefined} onChange={(e) => setDraft((v) => ({ ...v, from_date: e.target.value }))} /></label>
        <label className="kits-field"><span>Due to</span><input type="date" value={draft.to_date} min={draft.from_date || undefined} onChange={(e) => setDraft((v) => ({ ...v, to_date: e.target.value }))} /></label>
        {dateError && <p className="booster-form-error" role="alert">{dateError}</p>}
        <div className="booster-filter-actions"><button type="submit" className="admin-button admin-button--primary">Apply filters</button><button type="button" className="admin-button admin-button--secondary" onClick={reset}><X size={14} />Reset</button></div>
      </form>
      <div className="booster-table-caption"><strong>{loading ? 'Refreshing due work' : `${number(result.total)} records`}</strong><span>Order-level booster follow-up · status is maintained by the server</span></div>
      {error ? <div className="kits-listing__state kits-listing__state--error" role="alert"><strong>Report unavailable</strong><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={refresh}>Retry</button></div> : <>
        <DataTable columns={columns} rows={result.items} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(r) => r.id} label={title} testIdPrefix="booster" tableClassName="booster-table" empty={<div className="booster-empty"><span className="booster-empty__mark"><ShieldCheck size={22} /></span><strong>No booster work matches these filters</strong><p>Try a wider due-date range or clear one of the filters.</p></div>} />
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={result.total} total={result.total} label="notifications" disabled={loading} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} testId="booster-count" />
      </>}
    </section>
  </div>;
}

export function AdminBoosterConversions() {
  const { user } = useAdminSession();
  if (!isSuperAdminIdentity(user)) return <AdminLayout title="Booster Conversions"><section className="admin-panel booster-denied" role="alert"><ShieldCheck size={20} />Super Admin access is required.</section></AdminLayout>;
  return <AdminLayout title="Booster Conversions"><ConversionReport admin /></AdminLayout>;
}
export function MRBoosterConversions() { return <ConversionReport />; }

function ConversionReport({ admin = false }) {
  const title = 'Booster Conversions';
  const { date } = useAdminDateFormatters();
  const { theme, appearance } = useAdminPreferences();
  const [draft, setDraft] = useState({ month_from: '', month_to: '', mr_id: [] });
  const [applied, setApplied] = useState({ month_from: '', month_to: '', mr_id: [] });
  const [result, setResult] = useState({ items: [], total: 0, scope: {} });
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(25);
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
  const metrics = Object.fromEntries(CONVERSION_METRICS);
  const columns = [
    { key: 'month', label: 'Due month', render: (r) => <strong>{monthLabel(r.month)}</strong> },
    { key: 'mr', label: 'Medical representative', render: (r) => r.mrName || '—' },
    ...CONVERSION_METRICS.map(([key, label]) => ({ key, label, className: 'booster-number-cell', render: (r) => r[key] == null ? '—' : <button type="button" className="booster-metric-link" aria-label={`View ${number(r[key])} ${label.toLowerCase()} records for ${r.mrName}, ${monthLabel(r.month)}`} onClick={() => setDrill({ month: r.month, mrId: r.mrId, metric: key, mrName: r.mrName })}>{number(r[key])}</button> })),
    { key: 'dueMonthPercent', label: 'Due-month conversion', className: 'booster-number-cell', render: (r) => <button type="button" className="booster-percent" aria-label={`View due-month conversions for ${r.mrName}, ${monthLabel(r.month)}`} onClick={() => setDrill({ month: r.month, mrId: r.mrId, metric: 'convertedDueMonth', mrName: r.mrName })}>{r.dueMonthPercent == null ? '—' : `${Number(r.dueMonthPercent).toFixed(1)}%`}</button> },
    { key: 'overallPercent', label: 'Overall conversion', className: 'booster-number-cell', render: (r) => <button type="button" className="booster-percent booster-percent--overall" aria-label={`View all conversions for ${r.mrName}, ${monthLabel(r.month)}`} onClick={() => setDrill({ month: r.month, mrId: r.mrId, metric: 'converted', mrName: r.mrName })}>{r.overallPercent == null ? '—' : `${Number(r.overallPercent).toFixed(1)}%`}</button> },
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
  return <div className="kits kits-listing booster-page">
    <div className="booster-heading"><div><p className="booster-eyebrow">{admin ? 'Immunotherapy · Super Admin' : 'Immunotherapy · Manager report'}</p><h1>{title}</h1><p>Track whether booster-due follow-up converted in its due month or later.</p></div>
      <div className="booster-heading__actions"><button type="button" className="admin-button admin-button--secondary" onClick={refresh} disabled={loading}><RefreshCw size={15} />Refresh</button>
        <DropdownMenu.Root><DropdownMenu.Trigger asChild><button type="button" className="admin-button admin-button--secondary" disabled={exporting}><FileDown size={15} />{exporting ? 'Preparing…' : 'Export'}<ChevronDown size={14} /></button></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content className="admin-dropdown__menu" data-admin-theme={theme} data-admin-appearance={appearance} align="end">
          <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => doExport('xlsx')}>Download Excel</DropdownMenu.Item><DropdownMenu.Item className="admin-dropdown__item" onSelect={() => doExport('pdf')}>Download PDF</DropdownMenu.Item>
        </DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root></div>
    </div>
    {!admin && <div className="booster-privacy"><ShieldCheck size={17} /><span>Patient contact details are hidden. Figures include only your server-authorized team.</span></div>}
    <section className="admin-panel booster-panel">
      <form className="booster-conversion-filters" onSubmit={(event) => { event.preventDefault(); if (draft.month_from && draft.month_to && draft.month_from > draft.month_to) { setFilterError('From month must be on or before To month.'); return; } setFilterError(''); setApplied({ ...draft, mr_id: asIds(draft.mr_id) }); setPage(1); setMessage(''); }}>
        <label className="kits-field"><span>Due month from</span><input type="month" value={draft.month_from} max={draft.month_to || undefined} onChange={(e) => setDraft((v) => ({ ...v, month_from: e.target.value }))} /></label>
        <label className="kits-field"><span>Due month to</span><input type="month" value={draft.month_to} min={draft.month_from || undefined} onChange={(e) => setDraft((v) => ({ ...v, month_to: e.target.value }))} /></label>
        <label className="kits-field"><span>MR</span><BoosterMRSelect id="conversion-mrs" admin={admin} value={draft.mr_id} onChange={(mr_id) => setDraft((v) => ({ ...v, mr_id }))} /></label>
        {filterError && <p className="booster-form-error" role="alert">{filterError}</p>}
        <div className="booster-filter-actions"><button className="admin-button admin-button--primary" type="submit">Apply filters</button><button className="admin-button admin-button--secondary" type="button" onClick={() => { const empty = { month_from: '', month_to: '', mr_id: [] }; setDraft(empty); setApplied(empty); setPage(1); setMessage(''); setFilterError(''); }}>Reset</button></div>
      </form>
      {message && <div className={`admin-feedback ${message.ok ? 'admin-feedback--success' : 'admin-feedback--error'}`} role={message.ok ? 'status' : 'alert'}>{message.text}</div>}
      <div className="booster-table-caption"><strong>{loading ? 'Refreshing conversion figures' : `${number(result.total)} month / MR rows`}</strong><span>Choose a figure to inspect its patient and order evidence.</span></div>
      {error ? <div className="kits-listing__state kits-listing__state--error" role="alert"><strong>Conversion report unavailable</strong><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={refresh}>Retry</button></div> : <>
        <DataTable columns={columns} rows={result.items} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(r) => `${r.month}-${r.mrId}`} label={title} testIdPrefix="booster-conversion" tableClassName="booster-conversion-table" empty={<div className="booster-empty"><span className="booster-empty__mark"><UsersRound size={22} /></span><strong>No conversion figures for this range</strong><p>Adjust the month range or MR selection to review another period.</p></div>} />
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={result.total} total={result.total} label="month / MR rows" disabled={loading} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} testId="booster-conversion-count" />
      </>}
    </section>
    {drill && <div className="booster-drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDrill(null); }}>
      <section className="booster-drawer" role="dialog" aria-modal="true" aria-labelledby="booster-drill-title">
        <header><div><p className="booster-eyebrow">Conversion evidence</p><h2 id="booster-drill-title">{metrics[drill.metric]} · {monthLabel(drill.month)}</h2><span>{drill.mrName || 'Authorized MR'}{drill.mrId ? ` · ${drill.mrId}` : ''}</span></div><button type="button" aria-label="Close evidence" onClick={() => setDrill(null)}><X size={18} /></button></header>
        <div className="booster-drawer__body">
          {evidenceError ? <div className="kits-listing__state kits-listing__state--error" role="alert"><strong>Evidence unavailable</strong><p>{evidenceError}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setEvidenceRevision((n) => n + 1)}>Retry evidence</button></div>
            : <DataTable columns={evidenceColumns} rows={evidence.items} loading={evidenceLoading} rowKey={(r, i) => r.id || `${r.orderNumber}-${i}`} label="Patient and order evidence" testIdPrefix="booster-evidence" tableClassName="booster-evidence-table" empty={<div className="booster-empty"><strong>No evidence returned</strong><p>The selected figure has no visible records.</p></div>} />}
          <TablePagination page={drillPage} pageCount={evidenceCount} pageSize={drillSize} filtered={evidence.total} total={evidence.total} label="patients" disabled={evidenceLoading} onPageChange={setDrillPage} onPageSizeChange={(size) => { setDrillSize(size); setDrillPage(1); }} testId="booster-evidence-count" />
        </div>
      </section>
    </div>}
  </div>;
}
