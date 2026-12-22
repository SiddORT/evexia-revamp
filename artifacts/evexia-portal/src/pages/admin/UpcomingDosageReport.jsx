import { useEffect, useState } from 'react';
import { ChevronDown, FileDown, Search } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { isSuperAdminIdentity } from '../../auth/capabilities.js';
import { useAdminDateFormatters, useAdminPreferences } from '../../components/admin/adminPreferences.js';
import DataTable from '../../components/admin/DataTable.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import OrderListingFilters from '../../components/admin/OrderListingFilters.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import DashboardRemoteSelect from '../../components/admin/dashboard/DashboardRemoteSelect.jsx';
import { useOrderListFreshness } from '../../services/orderFreshness.js';
import { NEXT_DOSES, EMPTY_FILTERS, listUpcomingDosage, exportUpcomingDosage } from '../../services/serverUpcomingDosage.js';
import '../../kitsOrders.css';
import '../../components/admin/dashboard/dashboard.css';
import './UpcomingDosageReport.css';

const TITLE = 'Upcoming Dosage Notifications';

export default function UpcomingDosageReport() {
  const { user } = useAdminSession();
  if (!isSuperAdminIdentity(user)) {
    return <AdminLayout title={TITLE}><section className="admin-panel dosage-denied" role="alert"><strong>Super Admin access is required.</strong></section></AdminLayout>;
  }
  return <ReportPage owner={user.id} />;
}

function ReportPage({ owner }) {
  const { date, timestampDate } = useAdminDateFormatters();
  const { theme, appearance } = useAdminPreferences();
  const [draft, setDraft] = useState(EMPTY_FILTERS), [applied, setApplied] = useState(EMPTY_FILTERS);
  const [result, setResult] = useState({ items: [], total: 0 });
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(25);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  const [dateError, setDateError] = useState(''), [resetKey, setResetKey] = useState(0);
  const [exporting, setExporting] = useState(false), [exportMsg, setExportMsg] = useState(null);
  const refresh = () => setRevision((n) => n + 1);
  useOrderListFreshness('immunotherapy', refresh);
  useOrderListFreshness('shipments', refresh);
  const set = (key) => (value) => { setDraft((v) => ({ ...v, [key]: value })); setDateError(''); };

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    listUpcomingDosage(applied, { offset: (page - 1) * pageSize, limit: pageSize, signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        // A refresh can shrink the result below the current page.
        if (!data.items.length && data.total && page > 1) setPage(Math.ceil(data.total / pageSize));
        setResult(data);
      })
      .catch((e) => { if (!controller.signal.aborted) { setError(e.message); setResult({ items: [], total: 0 }); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [applied, page, pageSize, revision]);

  function apply(event) {
    event.preventDefault();
    if (draft.from_date && draft.to_date && draft.from_date > draft.to_date) { setDateError('From date must be on or before To date.'); return; }
    setApplied({ ...draft, search: draft.search.trim() }); setPage(1); setExportMsg(null);
  }
  function reset() {
    setDraft(EMPTY_FILTERS); setApplied(EMPTY_FILTERS); setDateError(''); setExportMsg(null); setPage(1); setResetKey((n) => n + 1);
  }
  async function runExport(format) {
    if (exporting) return;
    setExporting(true); setExportMsg(null);
    try {
      const count = await exportUpcomingDosage(applied, format);
      setExportMsg({ ok: true, text: `${format.toUpperCase()} prepared with ${count} patients.` });
    } catch (e) { setExportMsg({ ok: false, text: e.message }); }
    finally { setExporting(false); }
  }

  const person = (p) => <><strong>{p.name || '—'}</strong>{p.phone && <span className="dosage-sub">{p.phone}</span>}</>;
  const fact = (label, value) => <span className="dosage-fact"><span>{label}</span> {value || '—'}</span>;
  const columns = [
    { key: 'serial', label: 'Sr. No.', render: (_r, index) => index + 1 },
    { key: 'patient', label: 'Patient', render: (r) => <div>{person(r.patient)}</div> },
    { key: 'last', label: 'Last Dosage Details', render: (r) => <div>
      {fact('Order ID', <strong>{r.orderNumber}</strong>)}{fact('Order date', date(r.orderDate))}{fact('Dosage', r.dosage)}
      {fact('MR', [r.mr.name, r.mr.phone].filter(Boolean).join(' · '))}
      {fact('Doctor', [r.doctor.name, r.doctor.phone].filter(Boolean).join(' · '))}
    </div> },
    { key: 'status', label: 'Order Status', render: (r) => <div>
      <strong>{r.orderStatus}</strong>{fact('Shipped', r.shippedAt ? timestampDate(r.shippedAt) : '')}{fact('Delivered', date(r.deliveryDate))}
    </div> },
    { key: 'payment', label: 'Payment Status', render: (r) => r.paymentStatus },
    { key: 'next', label: 'Next Dosage', render: (r) => <div><strong>{r.nextDosage || '—'}</strong>{fact('Due', date(r.dueDate))}</div> },
  ];
  const pageCount = Math.max(1, Math.ceil(result.total / pageSize));
  const field = (key, label, control) => <div className="kits-field"><label htmlFor={key}>{label}</label>{control}</div>;

  return <AdminLayout title={TITLE}><div className="kits kits-listing dosage-report">
    <div className="admin-page-head">
      <div><h1>{TITLE}</h1></div>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild><button type="button" className="admin-button admin-button--secondary" disabled={exporting} data-testid="button-export-dosage"><FileDown size={16} aria-hidden="true" />{exporting ? 'Preparing…' : 'Export'}<ChevronDown size={14} aria-hidden="true" /></button></DropdownMenu.Trigger>
        <DropdownMenu.Portal><DropdownMenu.Content className="admin-dropdown__menu" data-admin-theme={theme} data-admin-appearance={appearance} align="end" sideOffset={6} collisionPadding={12}>
          <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => runExport('xlsx')} data-testid="menu-export-xlsx">Download Excel</DropdownMenu.Item>
          <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => runExport('pdf')} data-testid="menu-export-pdf">Download PDF</DropdownMenu.Item>
        </DropdownMenu.Content></DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
    {exportMsg && <div className={`admin-feedback ${exportMsg.ok ? 'admin-feedback--success' : 'admin-feedback--error'}`} role={exportMsg.ok ? 'status' : 'alert'} data-testid="status-export">{exportMsg.text}</div>}
    <section className="admin-panel kits-panel kits-listing__panel" aria-label={TITLE}>
      <OrderListingFilters masterDisclosure disclosureLabel="Filters" refreshLabel="Refresh report" onRefresh={refresh} onReset={reset} onApply={apply}
        applyTestId="button-apply-dosage-filters" resetTestId="button-reset-dosage-filters"
        search={<label className="kits-field"><span className="kits-listing__search-control"><Search size={16} aria-hidden="true" /><input aria-label="Search" maxLength={200} value={draft.search} onChange={(e) => set('search')(e.target.value)} placeholder="Patient, order, MR or doctor" data-testid="input-dosage-search" /></span></label>}>
        {field('dash-zones', 'Zone', <DashboardRemoteSelect key={`zones-${resetKey}`} resource="zones" label="Zone" value={draft.zone_id} onChange={set('zone_id')} placeholder="All" owner={owner} showPageCount={false} />)}
        {field('dosage-next', 'Next Dosage', <SearchableSelect id="dosage-next" label="Next Dosage" value={draft.next_dosage} options={NEXT_DOSES.map((d) => ({ value: d, label: d }))} onChange={set('next_dosage')} placeholder="All" viewportMenu />)}
        {field('dash-mrs', 'MR', <DashboardRemoteSelect key={`mrs-${resetKey}`} resource="mrs" label="MR" value={draft.mr_id} onChange={set('mr_id')} placeholder="All" owner={owner} showPageCount={false} />)}
        <label className="kits-field">Due from<input type="date" value={draft.from_date} max={draft.to_date || undefined} onChange={(e) => set('from_date')(e.target.value)} data-testid="input-from-date" /></label>
        <label className="kits-field">Due to<input type="date" value={draft.to_date} min={draft.from_date || undefined} onChange={(e) => set('to_date')(e.target.value)} data-testid="input-to-date" /></label>
        {dateError && <p className="dosage-error" role="alert">{dateError}</p>}
      </OrderListingFilters>
      {error ? <div className="kits-listing__state kits-listing__state--error" role="alert"><strong>Report unavailable</strong><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={refresh}>Retry</button></div>
        : <>
          <DataTable columns={columns} rows={result.items} loading={loading} rowOffset={(page - 1) * pageSize} rowKey={(r) => r.id} label={TITLE} testIdPrefix="dosage"
            tableClassName="dosage-table" empty={<div className="kits-listing__state"><strong>No matching patients</strong></div>} />
          <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={result.total} total={result.total} label="patients" testId="dosage-count"
            onPageChange={(n) => { if (!loading && n >= 1 && n <= pageCount) setPage(n); }} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />
        </>}
    </section>
  </div></AdminLayout>;
}
