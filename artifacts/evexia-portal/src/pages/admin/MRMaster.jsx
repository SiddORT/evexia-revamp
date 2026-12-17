import { updatedDetails } from '../../services/recordUpdate.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useLocation } from 'wouter';
import { ChevronDown, CirclePower, Download, Filter, KeyRound, Pencil, Plus, Search, Upload, UsersRound } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import MasterFilterReset from '../../components/admin/MasterFilterReset.jsx';
import InviteAccountButton from '../../components/admin/InviteAccountButton.jsx';
import SendMRResetLinkButton from '../../components/admin/SendMRResetLinkButton.jsx';
import { formatAdminDate, formatAdminTimestamp, useAdminPreferences } from '../../components/admin/adminPreferences.js';
import ConfirmationDialog from '../../components/admin/ConfirmationDialog.jsx';
import CredentialReveal from '../../components/admin/CredentialReveal.jsx';
import MRListFilter from '../../components/admin/MRListFilter.jsx';
import MRZoneMultiSelect from '../../components/admin/MRZoneMultiSelect.jsx';
import Dialog from '../../components/admin/Dialog.jsx';
import MRDoctorAssignments from '../../components/admin/MRDoctorAssignments.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import RowActions from '../../components/admin/RowActions.jsx';
import RecordDetails from '../../components/admin/RecordDetails.jsx';
import StatusBadge from '../../components/admin/StatusBadge.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import DirectorySearchStatus from '../../components/admin/DirectorySearchStatus.jsx';
import useDirectoryContinuation from '../../hooks/useDirectoryContinuation.js';
import { downloadMRFile, exportMRs, listMRs, mrAssignmentWarnings, mrReportingFilterChoices, resetMRPassword, statusMR } from '../../services/serverMRs.js';
import { getSession, reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import { useMasterActions } from '../../auth/useMasterActions.js';
import '../../mr.css';

import { internationalPhone } from '../../services/phoneCountries.js';
const STATUS_OPTIONS = [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }];
const reportingChoiceLabel = (item) => {
  const role = item.kind === 'admin' ? 'Admin' : item.kind === 'staff' ? 'saved Staff' : 'MR';
  const idPart = item.kind === 'mr' && item.userId ? ` (${item.userId})` : '';
  const state = `${item.status === 'inactive' ? ' (inactive)' : ''}${item.deleted ? ' (deleted)' : ''}`;
  return `${item.name}${idPart} (${role})${state}`;
};
const zoneLabels = (record) => record.assignedZones?.length
  ? record.assignedZones.map((zone) => `${zone.name}${zone.id === record.zoneId ? ' (primary)' : ''}${zone.deleted ? ' (deleted)' : zone.status === 'inactive' ? ' (inactive)' : ''}`).join(', ')
  : record.zoneName;
const names = (rows = []) => rows.map((row) => `${row.name}${row.deleted ? ' (deleted)' : row.status === 'inactive' ? ' (inactive)' : ''}`).join(', ');
const managerLabel = (record) => record.reportingAdminId
  ? `${record.reportingAdminName || 'Unavailable saved Admin account reference'} (Admin)`
  : record.reportingManagerId
  ? `${record.reportingManagerName || 'Unavailable saved reference'} (MR)`
  : record.reportingStaffId ? `${record.reportingStaffName || 'Unavailable saved reference'} (saved Staff)` : '—';
const coverage = (record) => record.coverageScope == null ? `Saved Zones: ${zoneLabels(record) || 'none'} · Saved HQs: ${names(record.assignedHeadquarters) || record.hqName || 'none'} · Saved Areas: ${names(record.assignedAreas) || 'none'} · Scope not reviewed`
  : record.coverageScope === 'zone' ? `${record.zoneName} · Entire Zone`
    : record.coverageScope === 'hq' ? `${record.zoneName} · Entire HQs: ${names(record.assignedHeadquarters)}`
      : `${record.zoneName} · HQs: ${names(record.assignedHeadquarters)} · Selected Areas only: ${names(record.assignedAreas)}`;
function auditDetails(name, value) {
  return <span className="admin-mr-audit"><strong>{name}</strong><time dateTime={value}>{formatAdminTimestamp(value)}</time></span>;
}

export default function MRMaster() {
  const can = useMasterActions('mr');
  const { theme, appearance } = useAdminPreferences();
  const [, navigate] = useLocation();
  const [saveFeedback] = useState(() => {
    const saved = new URLSearchParams(window.location.search).get('saved');
    return saved === 'added' ? 'MR added with a login account.' : saved === 'updated' ? 'MR updated successfully.' : '';
  });
  useEffect(() => { if (saveFeedback) window.history.replaceState(window.history.state, '', '/admin/masters/mrs'); }, [saveFeedback]);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [zoneFilter, setZoneFilter] = useState([]);
  const [hqFilter, setHqFilter] = useState('');
  const [designationFilter, setDesignationFilter] = useState('');
  const [reportingFilter, setReportingFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [data, setData] = useState({ items: [], total: 0, filtered: 0 });
  const continuation = useDirectoryContinuation({
    query: debounced,
    status: statusFilter,
    zone_ids: [...zoneFilter].sort().join(','),
    hq_id: hqFilter,
    designation_id: designationFilter,
    reporting_to: reportingFilter,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  const searchKey = JSON.stringify(continuation.params);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [confirming, setConfirming] = useState(null);
  const [pending, setPending] = useState(false);
  const actionBusy = useRef(false);
  const [blocked, setBlocked] = useState(false);
  const [actionError, setActionError] = useState('');
  const [credentials, setCredentials] = useState(null);
  const [doctorView, setDoctorView] = useState(null);
  const [exporting, setExporting] = useState(false);
  const exportBusy = useRef(false);
  const mounted = useRef(true);
  const exportController = useRef(null);
  const retry = useCallback(() => setRevision((n) => n + 1), []);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; exportController.current?.abort(); }; }, []);
  useEffect(() => { const t = setTimeout(() => { setDebounced(search.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [search]);
  useEffect(() => {
    const owner = getSession().user?.id;
    return subscribeSession(() => {
      if (getSession().user?.id !== owner) {
        setData({ items: [], total: 0, filtered: 0 });
        setZoneFilter([]); setHqFilter(''); setDesignationFilter(''); setReportingFilter(''); setStatusFilter('all');
        setCredentials(null); setConfirming(null);
      }
    });
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    listMRs(JSON.parse(searchKey), controller.signal)
      .then((result) => { if (!controller.signal.aborted) { setData(result); setError(''); } })
      .catch((cause) => { if (!controller.signal.aborted) { setData({ items: [], total: 0, filtered: 0 }); setError(cause.message || 'MR records could not be loaded.'); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [searchKey, revision]);
  const pageCount = Math.max(1, Math.ceil(data.filtered / pageSize));
  useEffect(() => { if (!loading && !error && page > pageCount) setPage(pageCount); }, [loading, error, page, pageCount]);
  const pagination = { page, pageSize, pageCount, pageRows: data.items, startIndex: (page - 1) * pageSize, setPage, setPageSize: (size) => { setPageSize(size); setPage(1); }, resetPage: () => setPage(1) };

  function request(record, type) { setFeedback(''); setActionError(''); setBlocked(false); setConfirming({ record, type }); }
  async function confirmAction() {
    if (actionBusy.current) return;
    actionBusy.current = true;
    const { record, type } = confirming;
    setPending(true);
    const owner = getSession().user?.id;
    try {
      let result = null;
      if (type === 'reset') result = await resetMRPassword(record);
      else await statusMR(record, record.status === 'active' ? 'inactive' : 'active');
      if (!mounted.current || getSession().user?.id !== owner) return;
      if (result?.credentials) setCredentials([result.credentials]);
      setConfirming(null);
      setFeedback({ reset: 'Password reset. Existing sessions were revoked.' }[type] || 'MR status updated.');
      retry();
    } catch (cause) {
      if (!mounted.current) return;
      const stale = /stale|version|conflict/i.test(`${cause.code || ''}`) || cause.status === 409;
      setActionError(cause.message + (cause.ambiguous && type === 'reset' ? ' A lost reset password cannot be recovered; reset again after refreshing.' : ''));
      setBlocked(stale || Boolean(cause.ambiguous));
    } finally { actionBusy.current = false; if (mounted.current) setPending(false); }
  }
  async function exportFile(format) {
    if (error || loading || exportBusy.current) return;
    exportBusy.current = true; setExporting(true); setActionError('');
    const guard = reportingIdentityGuard();
    const controller = new AbortController();
    exportController.current = controller;
    try {
      const blob = await exportMRs({
        query: debounced,
        status: statusFilter,
        zone_ids: [...zoneFilter].sort().join(','),
        hq_id: hqFilter,
        designation_id: designationFilter,
        reporting_to: reportingFilter,
      }, format, controller.signal);
      guard();
      if (mounted.current) downloadMRFile(blob, format);
    } catch (cause) {
      try { guard(); } catch { return; }
      if (mounted.current) setActionError(`Export failed (${format === 'xlsx' ? 'Excel' : 'CSV'}). ${cause.message || 'Try again.'}`);
    } finally { exportBusy.current = false; if (mounted.current) setExporting(false); }
  }

  function actions(record, compact = false) {
    const cls = compact ? 'admin-mr-card__action' : 'admin-icon-button';
    const toggle = record.status === 'active' ? 'Inactivate' : 'Activate';
    const render = (invite, resetLink) => <RowActions recordLabel={record.name} disabled={pending}
      className={compact ? 'admin-mr-card__actions' : 'admin-table__actions'} actions={[
        invite,
        resetLink,
        { key: 'doctors', label: `View doctors for ${record.name}`, menuLabel: 'View doctors', title: 'View doctors', icon: UsersRound, className: cls, disabled: pending, inlineText: compact && 'Doctors', onSelect: () => setDoctorView(record), testId: `button-doctors-mr-${record.id}` },
        can.edit && { key: 'edit', label: `Edit ${record.name}`, menuLabel: 'Edit', title: 'Edit', icon: Pencil, className: cls, disabled: pending, inlineText: compact && 'Edit', onSelect: () => { setFeedback(''); navigate(`/admin/masters/mrs/${encodeURIComponent(record.id)}`); }, testId: `button-edit-mr-${record.id}` },
        can.edit && { key: 'status', label: `${toggle} ${record.name}`, menuLabel: toggle, title: toggle, icon: CirclePower, className: cls, disabled: pending, inlineText: compact && toggle, onSelect: () => request(record, 'status'), testId: `button-toggle-mr-${record.id}` },
        can.protected && { key: 'reset', label: `Reset password for ${record.name}`, menuLabel: 'Reset password', title: 'Reset password', icon: KeyRound, className: cls, disabled: pending, inlineText: compact && 'Reset password', onSelect: () => request(record, 'reset'), testId: `button-reset-mr-${record.id}` },
      ]} />;
    return can.protected
      ? <InviteAccountButton kind="mr" record={record} disabled={pending} className={cls} renderAction={(invite) =>
          <SendMRResetLinkButton record={record} disabled={pending} className={cls} compact={compact} renderAction={(resetLink) => render(invite, resetLink)} />} />
      : render(null, null);
  }
  function details(record, showName = true) {
    return <RecordDetails name={record.name} showName={showName} testId={`text-mr-details-${record.id}`} rows={[
      { label: 'User ID', icon: 'id', value: record.userId },
      { label: 'Employee code', icon: 'id', value: record.employeeCode },
      { label: 'Phone', icon: 'phone', value: internationalPhone(record), href: record.phone ? `tel:${internationalPhone(record)}` : undefined, testId: `link-phone-mr-${record.id}` },
      { label: 'Email', icon: 'email', value: record.email, href: record.email ? `mailto:${record.email}` : undefined, testId: `link-email-mr-${record.id}` },
      { label: 'Date of joining', icon: 'date', value: formatAdminDate(record.dateOfJoining) },
    ]} />;
  }
  const address = (r) => <span className="admin-mr-address">{[r.addressLine1, r.addressLine2, r.landmark, `${r.city}, ${r.state} ${r.pincode}`, r.country].filter(Boolean).join(' · ')}</span>;
  const warn = (r) => {
    const warnings = mrAssignmentWarnings(r);
    return warnings.length ? <small className="admin-record-missing">{warnings.map((w) => String(w?.message || w)).join(' ')}</small> : null;
  };
  const columns = [
    { key: 'serial', label: 'Sr No.', render: (_, index) => (page - 1) * pageSize + index + 1 },
    { key: 'details', label: 'Employee details', render: (r) => details(r) },
    { key: 'address', label: 'Address', render: address },
    { key: 'designationName', label: 'Designation', render: (r) => r.designationName },
    { key: 'manager', label: 'Reporting manager', render: managerLabel },
    { key: 'zone', label: 'Coverage', render: (r) => <span>{coverage(r)}{warn(r)}</span> },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} id={r.id} kind="mr" /> },
    { key: 'created', label: 'Created details', render: (r) => auditDetails(r.createdBy, r.createdAt) },
    { key: 'updated', label: 'Updated details', render: (r) => updatedDetails(r, auditDetails) },
    { key: 'actions', label: 'Actions', render: (r) => actions(r) },
  ];
  const activeFilters = [
    search.trim() && 'search',
    zoneFilter.length > 0 && 'zone',
    hqFilter && 'headquarter',
    designationFilter && 'designation',
    reportingFilter && 'reporting to',
    statusFilter !== 'all' && 'status',
  ].filter(Boolean);
  const hasFilters = activeFilters.length > 0;
  function resetFilters() {
    setSearch(''); setDebounced(''); setZoneFilter([]); setHqFilter('');
    setDesignationFilter(''); setReportingFilter(''); setStatusFilter('all'); setPage(1);
  }
  const type = confirming?.type;
  const rec = confirming?.record;
  const copy = !rec ? {} : type === 'reset' ? { title: 'Reset password?', description: `Generate a new one-time password for “${rec.name}”? Their current password stops working and all sessions are revoked. The new password is shown once.`, label: 'Reset password' }
    : { title: `${rec.status === 'active' ? 'Inactivate' : 'Activate'} MR?`, description: `Change “${rec.name}” to ${rec.status === 'active' ? 'inactive' : 'active'}? ${rec.status === 'active' ? 'Their login is disabled and sessions end.' : 'Their login is enabled; previously revoked sessions stay revoked.'}`, label: `${rec.status === 'active' ? 'Inactivate' : 'Activate'} MR` };
  return <AdminLayout title="MR Master">
    <div className="admin-page-head">
      <div><h1>MR Master</h1></div>
      <div className="admin-mr-head-actions">
        {can.import && <button type="button" className="admin-button admin-button--secondary" onClick={() => navigate('/admin/masters/import/mr')} data-testid="button-import-mrs"><Upload size={16} aria-hidden="true" /> Import data</button>}
        {can.export && <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild><button type="button" className="admin-button admin-button--secondary" disabled={Boolean(error) || loading} aria-disabled={exporting || undefined} data-testid="button-export-mrs"><Download size={16} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export data'}</button></DropdownMenu.Trigger>
          <DropdownMenu.Portal><DropdownMenu.Content className="admin-dropdown__menu admin-zone-export__menu admin-mr-export__menu" data-admin-theme={theme} data-admin-appearance={appearance} align="end" sideOffset={6} collisionPadding={12} aria-label="MR export format">
            <DropdownMenu.Item className="admin-dropdown__item" disabled={exporting} onSelect={() => void exportFile('csv')}>CSV</DropdownMenu.Item>
            <DropdownMenu.Item className="admin-dropdown__item" disabled={exporting} onSelect={() => void exportFile('xlsx')}>Excel (.xlsx)</DropdownMenu.Item>
          </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>}
        {can.add && <button type="button" className="admin-button" disabled={Boolean(error)} onClick={() => { setFeedback(''); navigate('/admin/masters/mrs/new'); }} data-testid="button-add-mr"><Plus size={16} aria-hidden="true" /> Add MR</button>}
      </div>
    </div>
    {(feedback || saveFeedback) && <div className="admin-feedback" role="status" data-testid="status-mr-feedback">{feedback || saveFeedback}</div>}
    {actionError && !confirming && <div className="admin-feedback admin-feedback--error" role="alert">{actionError}</div>}
    <section className="admin-panel" aria-label="MR list">
      <div className="admin-mr-toolbar">
        <div className="admin-mr-toolbar__top master-filter-toolbar">
          <div className="admin-mr-toolbar__search-actions">
            <button type="button" className="admin-button admin-button--secondary admin-mr-toolbar__refresh" disabled={loading} onClick={() => { retry(); setActionError(''); }} data-testid="button-refresh-mrs">Refresh records</button>
            <label className="admin-search admin-mr-toolbar__search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search MR details</span><input id="mr-details-search" maxLength={200} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search MR details" data-testid="input-search-mrs" /></label>
          </div>
          {hasFilters && <span className="admin-mr-toolbar__feedback" data-testid="text-mr-filter-feedback">{`${data.partial ? 'Search section' : `${data.filtered} matching`} · ${activeFilters.join(', ')} applied`}</span>}
          <MasterFilterReset disabled={!search && !debounced && !zoneFilter.length && !hqFilter && !designationFilter && !reportingFilter && statusFilter === 'all'} onClick={resetFilters} testId="button-reset-mr-filters" />
        </div>
        <details className="admin-mr-filters">
          <summary data-testid="button-toggle-mr-filters"><Filter size={15} aria-hidden="true" /> Filter records{activeFilters.length > 0 && ` · ${activeFilters.length} active`}<ChevronDown size={15} aria-hidden="true" /></summary>
          <div className="admin-mr-filters__grid">
            <div className="admin-filter"><label htmlFor="mr-zone-filter">Zone</label><MRZoneMultiSelect id="mr-zone-filter" filter values={zoneFilter} onChange={(v) => { setZoneFilter(v); setPage(1); }} /></div>
            <div className="admin-filter"><label htmlFor="mr-hq-filter">Headquarter</label><MRListFilter id="mr-hq-filter" kind="headquarters" label="Headquarter" value={hqFilter} onChange={(v) => { setHqFilter(v); setPage(1); }} allLabel="All headquarters" emptyGuidance="No headquarters exist yet." /></div>
            <div className="admin-filter"><label htmlFor="mr-designation-filter">Designation</label><MRListFilter id="mr-designation-filter" kind="designations" label="Designation" value={designationFilter} onChange={(v) => { setDesignationFilter(v); setPage(1); }} allLabel="All designations" emptyGuidance="No designations exist yet." /></div>
            <div className="admin-filter"><label htmlFor="mr-reporting-filter">Reporting to</label><MRListFilter id="mr-reporting-filter" kind="reporting-to" label="Reporting to" value={reportingFilter} onChange={(v) => { setReportingFilter(v); setPage(1); }} allLabel="All reporting managers" emptyGuidance="No reporting managers have MRs assigned yet." fetchChoices={mrReportingFilterChoices} itemValue={(item) => item.value} itemLabel={reportingChoiceLabel} /></div>
            <div className="admin-filter"><label htmlFor="mr-status-filter">Status</label><MRListFilter id="mr-status-filter" label="Status" value={statusFilter} onChange={(v) => { setStatusFilter(v); setPage(1); }} allLabel="All statuses" allValue="all" options={STATUS_OPTIONS} /></div>
          </div>
        </details>
      </div>
      {loading ? <p className="admin-empty" role="status">Loading MRs…</p> : error ? <div className="admin-empty" role="alert"><span className="admin-empty__icon"><UsersRound size={21} /></span><strong>MR records could not be loaded</strong><p>{error}</p><button className="admin-button" type="button" onClick={retry} style={{ marginTop: 16 }} data-testid="button-retry-mrs">Try again</button></div> : <>
        {data.items.length ? <>
          <div className="admin-mr-desktop"><DataTable columns={columns} rows={pagination.pageRows} rowOffset={pagination.startIndex} rowKey={(r) => r.id} label="MR records" testIdPrefix="mr" /></div>
          <div className="admin-mr-mobile" role="list" aria-label="MR records">{data.items.map((r) => <article className="admin-record-card" role="listitem" key={r.id} data-testid={`card-mr-${r.id}`}>
            <div className="admin-record-card__head"><div className="admin-record-card__identity"><h2>{r.name}</h2><small>{r.designationName}</small></div><StatusBadge status={r.status} id={r.id} kind="mr" /></div>
            <div className="admin-record-card__body">{details(r, false)}<dl><div><dt>Address</dt><dd>{address(r)}</dd></div><div><dt>Reporting manager</dt><dd>{managerLabel(r)}</dd></div><div><dt>Coverage</dt><dd>{coverage(r)}{warn(r)}</dd></div><div><dt>Created by</dt><dd>{auditDetails(r.createdBy, r.createdAt)}</dd></div><div><dt>Updated by</dt><dd>{updatedDetails(r, auditDetails)}</dd></div></dl></div>
            {actions(r, true)}</article>)}</div>
        </> : <div className="admin-empty" data-testid="status-mrs-empty"><span className="admin-empty__icon"><UsersRound size={21} aria-hidden="true" /></span><strong>{data.total ? 'No matching MRs' : 'No MR records yet'}</strong><p>{data.total ? 'Try different search or filters.' : 'Add an MR, or import a file. Headquarters and zones must exist first.'}</p></div>}
        {data.partial ? <DirectorySearchStatus count={data.items.length} scanned={data.scanned} nextCursor={data.nextCursor} loading={loading} onNext={() => continuation.next(data)} onRestart={() => { continuation.restart(); setRevision((n) => n + 1); }} /> : <TablePagination {...pagination} filtered={data.filtered} total={data.total} label={data.total === 1 ? 'MR' : 'MRs'} onPageChange={setPage} onPageSizeChange={pagination.setPageSize} testId="text-mr-count" />}
      </>}
    </section>
    {confirming && <ConfirmationDialog pending={pending} blocked={blocked} title={copy.title} description={copy.description} actionLabel={copy.label} onConfirm={confirmAction} onClose={() => { setConfirming(null); setActionError(''); if (blocked) retry(); }} error={actionError} />}
    {credentials && <CredentialReveal credentials={credentials} title="Password reset. Copy the new credentials" onClose={() => setCredentials(null)} />}
    {doctorView && <Dialog title={`Doctors for ${doctorView.name}`} eyebrow="MR Master" className="admin-mr-doctors-dialog" onClose={() => setDoctorView(null)}>
      <MRDoctorAssignments mr={doctorView} />
    </Dialog>}
  </AdminLayout>;
}
