import { useEffect, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useLocation } from 'wouter';
import { ChevronDown, CirclePower, Download, Filter, History, Pencil, Plus, Search, Upload, UsersRound } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import MasterFilterReset from '../../components/admin/MasterFilterReset.jsx';
import { formatAdminDate, useAdminPreferences } from '../../components/admin/adminPreferences.js';
import ConfirmationDialog from '../../components/admin/ConfirmationDialog.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import RecordDetails from '../../components/admin/RecordDetails.jsx';
import StatusBadge from '../../components/admin/StatusBadge.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import DirectorySearchStatus from '../../components/admin/DirectorySearchStatus.jsx';
import usePatients from '../../hooks/usePatients.js';
import { downloadPatientFile, exportPatients, patientAge } from '../../services/serverPatients.js';
import { internationalPhone } from '../../services/phoneCountries.js';
import { useMasterActions } from '../../auth/useMasterActions.js';
import '../../mr.css';
import '../../patient.css';

const base = '/admin/masters/patients';
export default function PatientMaster() {
  const can = useMasterActions('patient');
  useAdminPreferences();
  const [, navigate] = useLocation();
  const [saved] = useState(() => new URLSearchParams(window.location.search).get('saved'));
  useEffect(() => { if (saved) window.history.replaceState(window.history.state, '', base); }, [saved]);
  const [search, setSearch] = useState('');
  const [zone, setZone] = useState('all');
  const [mr, setMR] = useState('all');
  const [doctor, setDoctor] = useState('all');
  const [gender, setGender] = useState('all');
  const [language, setLanguage] = useState('all');
  const [stateFilter, setStateFilter] = useState('all');
  const [city, setCity] = useState('all');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => { const timer = setTimeout(() => setDebouncedSearch(search), 250); return () => clearTimeout(timer); }, [search]);
  const filterParams = {
    query: debouncedSearch,
    zone_id: zone,
    mr_id: mr,
    doctor_id: doctor,
    gender,
    language,
    state: stateFilter,
    city,
    status,
  };
  const params = { ...filterParams, limit: pageSize, offset: (page - 1) * pageSize };
  const {
    records, mrs, zones, doctors, languages, states, cities, citiesByState,
    total, filtered, partial, scanned, nextCursor, continueSearch, restartSearch,
    loading, pending, error, feedback, retry, clearFeedback, changeStatus,
  } = usePatients(params);
  const availableCities = stateFilter !== 'all' ? (citiesByState[stateFilter] || []) : cities;
  const activeFilters = [
    search.trim() && 'search',
    zone !== 'all' && 'zone',
    mr !== 'all' && 'MR',
    doctor !== 'all' && 'doctor',
    gender !== 'all' && 'gender',
    language !== 'all' && 'language',
    stateFilter !== 'all' && 'state',
    city !== 'all' && 'city',
    status !== 'all' && 'status',
  ].filter(Boolean);
  const hasFilters = activeFilters.length > 0;
  const [exporting, setExporting] = useState(false);
  const exportBusy = useRef(false);
  const [confirming, setConfirming] = useState(null);
  const refreshButton = useRef(null);
  const [actionError, setActionError] = useState('');
  const visible = records;
  const pagination = { page, pageSize, pageCount: Math.max(1, Math.ceil((filtered || 0) / pageSize)), startIndex: (page - 1) * pageSize,
    endIndex: Math.min(page * pageSize, filtered || 0), pageRows: records, resetPage: () => setPage(1), setPage, setPageSize };
  const hasMissing = records.some((record) => record.assignmentWarnings?.length);
  useEffect(() => { if (!loading && !partial && page > pagination.pageCount) setPage(pagination.pageCount); }, [loading, partial, page, pagination.pageCount]);
  function refresh() { retry(); setActionError(''); setConfirming(null); }
  function resetFilters() {
    setSearch(''); setDebouncedSearch(''); setZone('all'); setMR('all'); setDoctor('all');
    setGender('all'); setLanguage('all'); setStateFilter('all'); setCity('all'); setStatus('all');
    setPage(1);
  }
  function changeState(nextState) {
    setStateFilter(nextState);
    if (city !== 'all' && nextState !== 'all' && !(citiesByState[nextState] || []).includes(city)) {
      setCity('all');
    }
    pagination.resetPage();
  }
  async function exportVisible(format) {
    if (exportBusy.current) return;
    exportBusy.current = true; setExporting(true);
    try {
      if (error) return;
      const blob = await exportPatients(filterParams, format);
      downloadPatientFile(blob, format);
    } catch (cause) { setActionError(cause.message || 'Export failed. Refresh records and try again.'); }
    finally { exportBusy.current = false; setExporting(false); }
  }
  function actions(record, compact = false) {
    if (!can.read && !can.edit && !can.protected) return null;
    return <div className={`patient-master__actions ${compact ? 'admin-mr-card__actions' : 'admin-table__actions'}`}>
      <button type="button" className={compact ? 'admin-mr-card__action' : 'admin-button admin-button--secondary'} onClick={() => navigate(`${base}/${encodeURIComponent(record.id)}/360`)} aria-label={`View 360 for ${record.name}`} data-testid={`button-patient-360-${record.id}`}>View 360</button>
      {can.protected && <button type="button" className={compact ? 'admin-mr-card__action' : 'admin-icon-button patient-history-action'} aria-label={`Dosage History for ${record.name}`} title="Dosage History" onClick={() => navigate(`${base}/${encodeURIComponent(record.id)}/dosage-history`)} data-testid={`button-dosage-history-patient-${record.id}`}><History size={16} aria-hidden="true" />Dosage History</button>}
      {can.edit && <button type="button" className={compact ? 'admin-mr-card__action' : 'admin-icon-button'} aria-label={`Edit ${record.name}`} title="Edit" onClick={() => { clearFeedback(); navigate(`${base}/${encodeURIComponent(record.id)}`); }} data-testid={`button-edit-patient-${record.id}`}><Pencil size={16} />{compact && 'Edit'}</button>}
      {can.edit && <button type="button" className={compact ? 'admin-mr-card__action' : 'admin-icon-button'} aria-label={`${record.status === 'active' ? 'Inactivate' : 'Activate'} ${record.name}`} title={record.status === 'active' ? 'Inactivate' : 'Activate'} onClick={() => { setActionError(''); setConfirming(record); }} data-testid={`button-toggle-patient-${record.id}`}><CirclePower size={16} />{compact && (record.status === 'active' ? 'Inactivate' : 'Activate')}</button>}
    </div>;
  }
  const reference = (record) => <span className="admin-record-fields"><span><span className="admin-record-fields__label">Doctor: </span>{record.doctorId ? (record.doctorName || 'Missing doctor') : 'Unmapped'}{record.doctorNumber && ` · Doctor number: ${record.doctorNumber}`}</span><span><span className="admin-record-fields__label">MR: </span>{record.mrName || 'Missing MR'}{record.mrUserId && ` · User ID: ${record.mrUserId}`}</span><span><span className="admin-record-fields__label">Zone: </span>{record.zoneName || 'Missing zone'}</span></span>;
  const details = (record, showName = true) => <RecordDetails name={record.name} showName={showName} testId={`text-patient-details-${record.id}`} rows={[
    { label: 'Gender and age', value: `${record.gender || 'Not specified'} · ${record.dateOfBirth ? `${patientAge(record.dateOfBirth)} years` : 'Age unavailable'}` },
    { label: 'Phone', icon: 'phone', value: internationalPhone(record), href: `tel:${internationalPhone(record)}`, testId: `link-phone-patient-${record.id}` },
    { label: 'Email', icon: 'email', value: record.email, href: record.email ? `mailto:${record.email}` : undefined, testId: `link-email-patient-${record.id}` },
    { label: 'Date of birth', icon: 'date', value: formatAdminDate(record.dateOfBirth) },
  ]} />;
  const address = (record) => <span className="admin-mr-address">{[record.addressLine1, record.addressLine2, record.landmark, `${record.city}, ${record.state} ${record.pincode}`, record.country].filter(Boolean).join(' · ')}</span>;
  const lastDose = () => 'Not recorded';
  const columns = [
    { key: 'serial', label: 'Sr No.', render: (_, index) => index + 1 },
    { key: 'id', label: 'Patient ID', render: (r) => r.code },
    { key: 'details', label: 'Patient details', render: (record) => details(record) },
    { key: 'address', label: 'Address', render: address },
    { key: 'reference', label: 'Doctor / MR / Zone', render: reference },
    { key: 'language', label: 'Instructions language', render: (r) => r.instructionsLanguage },
    { key: 'dose', label: 'Last dose', render: lastDose },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    ...(can.read || can.edit || can.protected ? [{ key: 'actions', label: 'Actions', render: (r) => actions(r) }] : []),
  ];
  return <AdminLayout title="Patient Master">
    <div className="admin-page-head patient-master__head"><div className="patient-master__heading"><h1>Patient Master</h1></div>
      <div className="patient-master__head-actions">
        {can.import && <button className="admin-button admin-button--secondary" type="button" disabled={Boolean(error)} onClick={() => navigate(`${base}/import`)} data-testid="button-import-patients"><Upload size={16} /> Import data</button>}
        {can.export && <DropdownMenu.Root><DropdownMenu.Trigger asChild><button className="admin-button admin-button--secondary" type="button" aria-busy={exporting} disabled={Boolean(error) || loading || search !== debouncedSearch || (!partial && !filtered)} data-testid="button-export-patients"><Download size={16} />{exporting ? 'Preparing export…' : 'Export data'}</button></DropdownMenu.Trigger>
          <DropdownMenu.Portal><DropdownMenu.Content className="admin-export-menu" sideOffset={6}>
            <DropdownMenu.Item className="admin-export-menu__item" disabled={exporting} onSelect={() => exportVisible('csv')}>CSV</DropdownMenu.Item>
            <DropdownMenu.Item className="admin-export-menu__item" disabled={exporting} onSelect={() => exportVisible('xlsx')}>Excel (.xlsx)</DropdownMenu.Item>
          </DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>}
        {can.add && <button className="admin-button" type="button" disabled={Boolean(error)} onClick={() => navigate(`${base}/new`)} data-testid="button-add-patient"><Plus size={16} /> Add Patient</button>}
      </div>
    </div>
    {(feedback || saved) && <div className="admin-feedback" role="status">{feedback || (saved === 'imported' ? 'Patients imported successfully.' : `Patient ${saved === 'added' ? 'added' : 'updated'} successfully.`)}</div>}
    {actionError && !confirming && <div className="admin-feedback admin-feedback--error" role="alert">{actionError}</div>}
    <section className="admin-panel" aria-label="Patient list">
      <div className="patient-master__toolbar">
        <div className="patient-master__toolbar-top master-filter-toolbar">
          <div className="patient-master__search-actions">
            <button ref={refreshButton} className="admin-button admin-button--secondary" type="button" disabled={loading || pending} onClick={refresh} data-testid="button-refresh-patients">Refresh records</button>
            <label className="admin-search patient-master__search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search patient name or ID</span><input placeholder="Search name or patient ID" value={search} onChange={(e) => { setSearch(e.target.value); pagination.resetPage(); }} data-testid="input-search-patients" /></label>
          </div>
          {hasFilters && <span className="patient-master__filter-feedback" data-testid="text-patient-filter-feedback">{`${partial ? 'Search section' : `${filtered} matching`} · ${activeFilters.join(', ')} applied`}</span>}
          <MasterFilterReset disabled={!search && !debouncedSearch && zone === 'all' && mr === 'all' && doctor === 'all' && gender === 'all' && language === 'all' && stateFilter === 'all' && city === 'all' && status === 'all'} onClick={resetFilters} testId="button-reset-patient-filters" />
        </div>
        <details className="patient-master__filters">
          <summary data-testid="button-toggle-patient-filters"><Filter size={15} aria-hidden="true" /> Filter records{activeFilters.length > 0 && ` · ${activeFilters.length} active`}<ChevronDown size={15} aria-hidden="true" /></summary>
          <div className="patient-master__filter-grid">
            <div className="admin-filter"><label htmlFor="patient-zone">Zone</label><select className="admin-select" id="patient-zone" value={zone} onChange={(e) => { setZone(e.target.value); pagination.resetPage(); }} data-testid="select-filter-patient-zone"><option value="all">All zones</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}<option value="missing">Missing zone</option></select></div>
            <div className="admin-filter"><label htmlFor="patient-mr">MR</label><select className="admin-select" id="patient-mr" value={mr} onChange={(e) => { setMR(e.target.value); pagination.resetPage(); }} data-testid="select-filter-patient-mr"><option value="all">All MRs</option>{mrs.map((m) => <option key={m.id} value={m.id}>{m.name}{m.userId ? ` · User ID: ${m.userId}` : ''}</option>)}<option value="missing">Missing MR</option></select></div>
            <div className="admin-filter"><label htmlFor="patient-doctor">Doctor</label><select className="admin-select" id="patient-doctor" value={doctor} onChange={(e) => { setDoctor(e.target.value); pagination.resetPage(); }} data-testid="select-filter-patient-doctor"><option value="all">All doctors</option>{doctors.map((d) => <option key={d.id} value={d.id}>{d.name}{d.doctorNumber ? ` · ${d.doctorNumber}` : ''}{d.status === 'inactive' ? ' (inactive)' : ''}</option>)}<option value="unmapped">Unmapped</option><option value="missing">Missing doctor</option></select></div>
            <div className="admin-filter"><label htmlFor="patient-gender">Gender</label><select className="admin-select" id="patient-gender" value={gender} onChange={(e) => { setGender(e.target.value); pagination.resetPage(); }} data-testid="select-filter-patient-gender"><option value="all">All genders</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option><option value="prefer not to say">Prefer not to say</option></select></div>
            <div className="admin-filter"><label htmlFor="patient-language">Instructions language</label><select className="admin-select" id="patient-language" value={language} onChange={(e) => { setLanguage(e.target.value); pagination.resetPage(); }} data-testid="select-filter-patient-language"><option value="all">All languages</option>{languages.map((item) => <option key={item} value={item}>{item}</option>)}</select></div>
            <div className="admin-filter"><label htmlFor="patient-state">State</label><select className="admin-select" id="patient-state" value={stateFilter} onChange={(e) => changeState(e.target.value)} data-testid="select-filter-patient-state"><option value="all">All states</option>{states.map((item) => <option key={item} value={item}>{item}</option>)}</select></div>
            <div className="admin-filter"><label htmlFor="patient-city">City</label><select className="admin-select" id="patient-city" value={city} onChange={(e) => { setCity(e.target.value); pagination.resetPage(); }} data-testid="select-filter-patient-city"><option value="all">All cities</option>{availableCities.map((item) => <option key={item} value={item}>{item}</option>)}</select></div>
            <div className="admin-filter"><label htmlFor="patient-status">Status</label><select className="admin-select" id="patient-status" value={status} onChange={(e) => { setStatus(e.target.value); pagination.resetPage(); }} data-testid="select-filter-patient-status"><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></div>
          </div>
        </details>
      </div>
      {loading ? <p className="admin-empty" role="status">Loading Patients…</p> : error ? <div className="admin-empty" role="alert"><strong>Patient records could not be loaded</strong><p>{error}</p><button className="admin-button" type="button" onClick={refresh}>Refresh records</button></div> : <>
        {hasMissing && <div className="admin-feedback" role="status">Some Patients have assignment notes. Unmapped Patients intentionally retain their MR; review individual notes before changing any references.</div>}
        {visible.length ? <>
          <div className="admin-mr-desktop"><DataTable columns={columns} rows={pagination.pageRows} rowOffset={pagination.startIndex} rowKey={(r) => r.id} tableClassName="patient-master__table" label="Patient records" testIdPrefix="patient" /></div>
           <div className="admin-mr-mobile" role="list" aria-label="Patient records">{pagination.pageRows.map((r) => <article className="admin-record-card" role="listitem" key={r.id} data-testid={`card-patient-${r.id}`}>
              <div className="admin-record-card__head"><div className="admin-record-card__identity"><h2>{r.name}</h2><small>{r.code}</small></div><StatusBadge status={r.status} /></div>
             <div className="admin-record-card__body">{details(r, false)}<dl><div><dt>Address</dt><dd>{address(r)}</dd></div><div><dt>Doctor / MR / Zone</dt><dd>{reference(r)}</dd></div><div><dt>Instructions language</dt><dd>{r.instructionsLanguage}</dd></div><div><dt>Last dose</dt><dd>{lastDose(r)}</dd></div></dl></div>{actions(r, true)}
          </article>)}</div>
         </> : <div className="admin-empty"><span className="admin-empty__icon"><UsersRound size={21} /></span><strong>{total ? 'No matching patients' : 'No patients yet'}</strong><p>{total ? 'Try different search or filters.' : 'Set up an active Doctor/MR/Zone chain, then add a Patient or import CSV/Excel.'}</p></div>}
         {partial ? <DirectorySearchStatus count={records.length} scanned={scanned} nextCursor={nextCursor} loading={loading} onNext={continueSearch} onRestart={restartSearch} /> : <TablePagination {...pagination} filtered={filtered} total={total} label="patients" onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />}
      </>}
    </section>
    {confirming && <ConfirmationDialog title={`${confirming.status === 'active' ? 'Inactivate' : 'Activate'} patient?`} description={`Change “${confirming.name}” to ${confirming.status === 'active' ? 'inactive' : 'active'}? Inactive patients deny MR file access; retained files are not deleted.`} actionLabel="Confirm status" pending={pending} blocked={Boolean(error)} error={actionError} onClose={() => { if (!pending) setConfirming(null); }} onConfirm={async () => {
      const result = await changeStatus(confirming, confirming.status === 'active' ? 'inactive' : 'active');
      if (result.success) { setConfirming(null); setActionError(''); } else setActionError(result.error);
    }} />}
  </AdminLayout>;
}