import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Filter, History, Link2, Link2Off, RefreshCw, Search, Shuffle, Waypoints } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import MasterFilterReset from '../../components/admin/MasterFilterReset.jsx';
import StatusBadge from '../../components/admin/StatusBadge.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import DirectorySearchStatus from '../../components/admin/DirectorySearchStatus.jsx';
import PatientDoctorSelect from '../../components/admin/PatientDoctorSelect.jsx';
import { AssignmentDialog, PatientHistoryDialog, doctorText, doctorAssignmentStatus, mrText } from '../../components/admin/patientMapping/PatientMappingParts.jsx';
import useDirectoryContinuation from '../../hooks/useDirectoryContinuation.js';
import { assignPatientDoctor, getPatient, listPatientMappings } from '../../services/serverPatients.js';
import { reportingIdentityGuard } from '../../auth/adminSession.js';
import { useResourceActions } from '../../auth/useMasterActions.js';
import '../../mr.css';
import '../../patient.css';
import '../../doctor-list.css';
import '../../doctor-mr-mapping.css';
import '../../patient-doctor-mapping.css';

const EMPTY = { status: 'all', doctor: '', mapping: 'all' };
const TABS = [{ id: 'doctor', label: 'Doctor-wise' }, { id: 'patient', label: 'Patient-wise' }];
const EMPTY_DRAFT = { doctorId: '', doctor: null, reason: '', reviewed: false, confirmUnmap: false };
const STALE = 'This Patient changed since the list loaded.';
const RECONCILE = 'The result of the last save is uncertain or the Patient changed. Reload current records and open this Patient\u2019s assignment history before saving again. Your draft is kept; nothing is retried automatically.';

function DoctorGroup({ group, children }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return <section className="doctor-mapping__group" aria-labelledby={`${id}-title`} data-testid={`group-patient-doctor-${group.id}`}>
    <header className="doctor-mapping__group-head">
      <h2><button type="button" id={`${id}-title`} className="doctor-mapping__group-toggle" aria-expanded={expanded} aria-controls={`${id}-patients`}
        onClick={() => setExpanded((old) => !old)} data-testid={`button-toggle-patient-group-${group.id}`}>
        <span className="doctor-mapping__group-summary"><span className={group.special ? 'patient-mapping__unmapped-label' : ''}>{group.name}</span>
          <span className="doctor-mapping__group-count">{group.rows.length} Patient{group.rows.length === 1 ? '' : 's'} on this page</span></span>
        <ChevronDown size={18} aria-hidden="true" />
      </button></h2>
    </header>
    <div id={`${id}-patients`} hidden={!expanded}>
      <p className="doctor-mapping__hint doctor-mapping__group-details">{group.id === 'unmapped' ? 'These Patients have no Doctor. Their last MR is retained and shown per row.'
        : group.id === 'unavailable' ? 'These Patients still have saved Doctor references, but those assignments are unavailable. Links and MR ownership are retained until an authorized explicit change.'
          : `Patient MR owners on these rows: ${group.mrs.join(', ') || 'No MR'}`}</p>
      {children}
    </div>
  </section>;
}

export default function PatientDoctorMapping() {
  const mapping = useResourceActions('patient_mapping');
  const can = { ...mapping, edit: mapping.reassign };
  const [filters, setFilters] = useState(EMPTY);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterPanelId = useId();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('doctor');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState({ items: [], total: 0, filtered: 0, partial: false, scanned: 0, nextCursor: null, loading: true, error: '' });
  const [dialog, setDialog] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState('');
  const [feedback, setFeedback] = useState('');
  // { patientId, name, mode, current, reloaded, historyReviewed, loading, error } — saves stay disabled until both reviews happen.
  const [reconcile, setReconcile] = useState(null);
  const reloadButton = useRef(null);
  const busy = useRef(false);
  const currentRequest = useRef(0);
  const focusFallback = useRef(null);
  const tabRefs = useRef([]);
  const limit = Math.min(pageSize, 100);

  useEffect(() => { const timer = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300); return () => clearTimeout(timer); }, [search]);
  const baseParams = { query, status: filters.status, doctor_id: filters.doctor, mapping_state: filters.mapping, limit, offset: (page - 1) * limit };
  const continuation = useDirectoryContinuation(baseParams);
  const key = JSON.stringify(continuation.params);
  useEffect(() => {
    const controller = new AbortController();
    const guard = reportingIdentityGuard();
    setData((old) => ({ ...old, loading: true, error: '' }));
    listPatientMappings(JSON.parse(key), controller.signal).then((result) => {
      guard(); if (controller.signal.aborted) return;
      setData({ items: result.items || [], total: result.total || 0, filtered: result.filtered ?? result.total ?? 0, partial: Boolean(result.partial || result.searchComplete === false),
        scanned: result.scanned || 0, nextCursor: result.nextCursor || null, loading: false, error: '' });
    }).catch((cause) => {
      if (controller.signal.aborted) return;
      try { guard(); } catch { return; }
      setData((old) => ({ ...old, items: [], loading: false, error: cause.message || 'Patient mappings could not be loaded.' }));
    });
    return () => controller.abort();
  }, [key, revision]);
  useEffect(() => {
    if (!reconcile?.reloaded || !reconcile.historyReviewed || dialog) return;
    const row = reconcile.current;
    const mode = row.doctorId ? (reconcile.mode === 'map' ? 'change' : reconcile.mode) : 'map';
    setReconcile(null); setActionError('');
    setFeedback(`Current record reloaded and history reviewed for ${row.name}. Review your kept draft against the current values.`);
    openDialog(mode, row);
    // openDialog is recreated every render; the reconciliation flags are the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reconcile, dialog]);
  // Return focus to the trigger if it still exists, otherwise to the stable reload button.
  const focusRef = (trigger) => ({ get current() {
    return trigger?.isConnected && !trigger.disabled ? trigger
      : reloadButton.current && !reloadButton.current.disabled ? reloadButton.current : focusFallback.current;
  } });

  const set = (patch) => { setFilters((old) => ({ ...old, ...patch })); setPage(1); };
  const activeFilterCount = [filters.status !== 'all', filters.doctor, filters.mapping !== 'all', query].filter(Boolean).length;
  const hasFilters = activeFilterCount > 0 || Boolean(search);
  const reload = () => { continuation.restart(); setPage(1); setRevision((n) => n + 1); };
  // Reconciliation reads the affected Patient directly, so it works even when filters hide that row.
  async function reconcileCurrent() {
    if (!reconcile || reconcile.loading) return;
    const id = reconcile.patientId;
    setReconcile((old) => old && { ...old, loading: true, error: '' });
    const guard = reportingIdentityGuard();
    try {
      const current = await getPatient(id); guard();
      setReconcile((old) => old && old.patientId === id ? { ...old, current, name: current.name, code: current.code, reloaded: true, loading: false } : old);
      setRevision((n) => n + 1);
    } catch (cause) {
      setReconcile((old) => old && old.patientId === id ? { ...old, loading: false, error: cause.message || 'The current Patient record could not be loaded.' } : old);
    }
  }
  function startReconcile(row, mode, message) {
    setReconcile({ patientId: row.id, name: row.name, code: row.code, mode, current: null, reloaded: false, historyReviewed: false, loading: false, error: '' });
    setActionError(`${message} ${RECONCILE}`);
    setDialog(null);
  }
  const pageCount = Math.max(1, Math.ceil(data.filtered / limit));
  useEffect(() => {
    if (!data.loading && !data.error && !data.partial && page > pageCount) setPage(pageCount);
  }, [data.loading, data.error, data.partial, page, pageCount]);
  // Preserve loaded-list positions even when Doctor groups reorder the rows.
  // Bounded search sections have no known global offset.
  const serialNumbers = new Map(data.items.map((row, index) => [row.id, (data.partial ? 0 : (page - 1) * limit) + index + 1]));
  const groups = useMemo(() => {
    const map = new Map();
    for (const row of data.items) {
      const id = !row.doctorId ? 'unmapped' : row.doctorAvailable === true ? row.doctorId : 'unavailable';
      const special = id === 'unmapped' || id === 'unavailable';
      if (!map.has(id)) map.set(id, { id, special, name: id === 'unmapped' ? 'Unmapped Patients'
        : id === 'unavailable' ? 'Saved unavailable assignments' : doctorText(row), mrs: [], rows: [] });
      const group = map.get(id);
      const mr = mrText(row);
      if (row.doctorId && !group.mrs.includes(mr)) group.mrs.push(mr);
      group.rows.push(row);
    }
    return [...map.values()].sort((a, b) => Number(a.special) - Number(b.special));
  }, [data.items]);
  const locked = pending || data.loading || Boolean(data.error);
  const saveBlocked = Boolean(reconcile) || !can.edit;
  useEffect(() => () => { currentRequest.current += 1; }, []);

  async function loadCurrent(row) {
    const request = ++currentRequest.current;
    setDialog((old) => old && { ...old, current: null, loadError: '' });
    try {
      const current = await getPatient(row.id);
      if (request !== currentRequest.current) return;
      if (current.version !== row.version || (current.doctorId || null) !== (row.doctorId || null)) { startReconcile(current, dialogMode.current, STALE); return; }
      setDialog((old) => old && old.row.id === row.id ? { ...old, current } : old);
    } catch (cause) {
      if (request !== currentRequest.current) return;
      setDialog((old) => old && old.row.id === row.id ? { ...old, loadError: cause.message || 'The current Patient record could not be loaded.' } : old);
    }
  }
  const dialogMode = useRef('map');
  function openDialog(mode, row, trigger) {
    if (reconcile) { setActionError(RECONCILE); return; }
    setActionError('');
    dialogMode.current = mode;
    setDrafts((old) => old[row.id]?.mode === mode ? old : { ...old, [row.id]: { ...EMPTY_DRAFT, ...(old[row.id] && mode !== 'unmap' && old[row.id].mode !== 'unmap' ? { doctorId: old[row.id].doctorId, reason: old[row.id].reason } : {}), mode } });
    setDialog({ type: 'assign', mode, row, current: null, loadError: '', returnRef: focusRef(trigger) });
    void loadCurrent(row);
  }
  const open = (mode, row) => (event) => { setFeedback(''); openDialog(mode, row, event.currentTarget); };
  async function confirm(current, choice) {
    if (busy.current || reconcile || !can.edit) return;
    const draft = drafts[current.id];
    busy.current = true; setPending(true); setActionError('');
    const guard = reportingIdentityGuard();
    try {
      if (dialog.mode !== 'unmap' && !(choice && choice.id === draft.doctorId && choice.usable && choice.mrId)) throw Object.assign(new Error('The selected Doctor\u2019s current MR is not confirmed.'), { status: 400 });
      await assignPatientDoctor(current, { doctorId: dialog.mode === 'unmap' ? null : draft.doctorId, reason: draft.reason, expected_mr_id: dialog.mode === 'unmap' ? null : choice.mrId });
      guard();
      setFeedback(dialog.mode === 'unmap' ? `${current.name} is now unmapped. The MR is retained.` : `${current.name} is now mapped to ${draft.doctor?.name || 'the selected Doctor'}.`);
      setDrafts((old) => { const next = { ...old }; delete next[current.id]; return next; });
      setDialog(null); setRevision((n) => n + 1);
    } catch (cause) {
      let identityChanged = false;
      try { guard(); } catch { identityChanged = true; }
      const rejected = !identityChanged && cause.status && cause.status !== 409 && cause.status < 500 && !cause.ambiguous;
      if (rejected) setActionError(cause.message || 'The assignment could not be saved. Your draft is kept.');
      else startReconcile(current, dialog.mode, cause.message || 'Save result unknown.');
    } finally { busy.current = false; setPending(false); }
  }
  function onTabKey(event, index) {
    const next = ['ArrowRight', 'ArrowLeft'].includes(event.key) ? (index + 1) % 2 : event.key === 'Home' ? 0 : event.key === 'End' ? 1 : -1;
    if (next < 0) return;
    event.preventDefault(); setTab(TABS[next].id); tabRefs.current[next]?.focus();
  }

  const patientCell = (row) => <span className="doctor-mapping__stack"><strong>{row.name}</strong><small>{row.code || 'No Patient ID'}</small></span>;
  const doctorCell = (row) => row.doctorId ? <span className="doctor-mapping__stack"><span>{doctorText(row)}</span>
    {row.doctorAvailable !== true && <><strong>Saved assignment unavailable</strong><small>{doctorAssignmentStatus(row)}</small></>}</span>
    : <span className="patient-mapping__unmapped" data-testid={`status-unmapped-${row.id}`}>Unmapped</span>;
  const mrCell = (row) => <span className="doctor-mapping__stack"><span className={row.mrName ? '' : 'admin-record-missing'}>{row.mrName || 'No MR'}</span>
    {!row.doctorId && row.mrName && <small>Retained from last Doctor</small>}{row.zoneName && <small>Zone: {row.zoneName}</small>}</span>;
  const rowActions = (row) => <div className="doctor-mapping__actions">
    {can.edit && !row.doctorId && <button type="button" className="admin-button admin-button--secondary doctor-mapping__small" disabled={locked} onClick={open('map', row)} data-testid={`button-map-patient-${row.id}`}><Link2 size={14} aria-hidden="true" /> Map to Doctor</button>}
    {can.edit && row.doctorId && <button type="button" className="admin-button admin-button--secondary doctor-mapping__small" disabled={locked} onClick={open('change', row)} data-testid={`button-change-patient-doctor-${row.id}`}><Shuffle size={14} aria-hidden="true" /> Change Doctor</button>}
    {can.edit && row.doctorId && <button type="button" className="admin-button admin-button--secondary doctor-mapping__small" disabled={locked} onClick={open('unmap', row)} data-testid={`button-unmap-patient-${row.id}`}><Link2Off size={14} aria-hidden="true" /> Unmap</button>}
    {can.history && <button type="button" className="admin-button admin-button--secondary doctor-mapping__small" onClick={(event) => setDialog({ type: 'history', row, returnRef: focusRef(event.currentTarget) })} data-testid={`button-patient-history-${row.id}`}><History size={14} aria-hidden="true" /> History</button>}
    {drafts[row.id] && <span className="patient-mapping__draft" data-testid={`status-patient-draft-${row.id}`}>Draft kept</span>}
  </div>;

  if (!can.view && !can.read) return <AdminLayout title="Doctor Patient Mapping"><div className="admin-empty" role="alert"><strong>Doctor Patient Mapping is not available</strong><p>Your role does not include Patient view permission.</p></div></AdminLayout>;

  return <AdminLayout title="Doctor Patient Mapping">
    <div className="doctor-mapping patient-mapping">
      <div className="admin-page-head"><div><h1 ref={focusFallback} tabIndex={-1}>Doctor Patient Mapping</h1>
        <p className="admin-page-head__description">Each Patient has at most one current Doctor. Mapping or changing a Doctor can move the Patient to that Doctor's MR; unmapping keeps the last MR. Every change is recorded; saved orders stay unchanged.</p></div>
        <div className="doctor-mapping__head-actions">
          <button ref={reloadButton} type="button" className="admin-button admin-button--secondary" disabled={data.loading || pending} onClick={reload} data-testid="button-refresh-patient-mappings"><RefreshCw size={15} aria-hidden="true" /> Refresh</button>
          <button type="button" className="admin-button admin-button--secondary doctor-mapping__filter-toggle" onClick={() => setFiltersOpen((old) => !old)} aria-expanded={filtersOpen} aria-controls={filterPanelId} data-testid="button-toggle-patient-mapping-filters">
            <Filter size={15} aria-hidden="true" /> Filters
            {activeFilterCount > 0 && <span className="doctor-mapping__filter-count" aria-label={`${activeFilterCount} active ${activeFilterCount === 1 ? 'filter' : 'filters'}`}>{activeFilterCount}</span>}
            <ChevronDown size={15} aria-hidden="true" />
          </button>
        </div></div>
      {feedback && !reconcile && <div className="admin-feedback" role="status" data-testid="status-patient-mapping-feedback">{feedback}</div>}
      {reconcile && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="status-patient-mapping-reconcile">
        <p>{actionError || RECONCILE}</p>
        <ul className="patient-mapping__checklist">
          <li data-done={reconcile.reloaded}>{reconcile.reloaded ? `Current record reloaded for ${reconcile.name}` : `Reload the current record for ${reconcile.name}`}</li>
          <li data-done={reconcile.historyReviewed}>{reconcile.historyReviewed ? `History reviewed for ${reconcile.name}` : `Open assignment history for ${reconcile.name}`}</li>
        </ul>
        <div className="doctor-mapping__reconcile">
          <button type="button" className="admin-button admin-button--secondary" disabled={reconcile.loading} onClick={reconcileCurrent} data-testid="button-patient-reconcile-reload">{reconcile.loading ? 'Reloading…' : 'Reload current record'}</button>
          <button type="button" className="admin-button admin-button--secondary" onClick={(event) => setDialog({ type: 'history', row: { id: reconcile.patientId, name: reconcile.name, code: reconcile.code }, returnRef: focusRef(event.currentTarget) })} data-testid="button-patient-reconcile-history">Open assignment history</button>
        </div>
        {reconcile.error && <p role="alert">{reconcile.error}</p>}
        <p className="doctor-mapping__hint">Once both steps are done, the review reopens with the current record and your kept draft.</p></div>}
      {actionError && !reconcile && !dialog && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="status-patient-mapping-error">{actionError}</div>}

      <section id={filterPanelId} className="admin-panel doctor-mapping__filters" hidden={!filtersOpen} aria-label="Patient mapping filters">
          <div className="doctor-mapping__filter-grid">
            <div className="admin-filter">
              <label className="doctor-mapping__label" htmlFor="patient-mapping-search">Search Patient name or ID</label>
              <div className="admin-search patient-mapping__search"><Search size={16} aria-hidden="true" />
                <input id="patient-mapping-search" placeholder="Search Patient name or ID" value={search} maxLength={200} onChange={(event) => setSearch(event.target.value)} data-testid="input-search-patient-mappings" /></div>
            </div>
            <div className="admin-filter"><label className="doctor-mapping__label" htmlFor="patient-mapping-state">Mapping</label>
              <select id="patient-mapping-state" className="admin-select" value={filters.mapping} onChange={(event) => set({ mapping: event.target.value, doctor: ['unmapped', 'unavailable'].includes(event.target.value) ? '' : filters.doctor })} data-testid="select-patient-mapping-state">
                <option value="all">All assignments and unmapped</option><option value="mapped">Eligible Doctor assignments</option><option value="unavailable">Saved unavailable assignments</option><option value="unmapped">Unmapped only</option></select></div>
            <div className="admin-filter"><label className="doctor-mapping__label" htmlFor="patient-mapping-status">Patient status</label>
              <select id="patient-mapping-status" className="admin-select" value={filters.status} onChange={(event) => set({ status: event.target.value })} data-testid="select-patient-mapping-status">
                <option value="all">All Patients</option><option value="active">Active Patients</option><option value="inactive">Inactive Patients</option></select></div>
            <div className="admin-filter patient-mapping__doctor-filter">
              <PatientDoctorSelect id="patient-mapping-filter-doctor" label="Current eligible Doctor" required={false} filter value={filters.doctor} blocked={['unmapped', 'unavailable'].includes(filters.mapping)} refreshKey={revision}
                placeholder="All eligible Doctors" help={filters.mapping === 'unmapped' ? 'Unmapped Patients have no Doctor.'
                  : 'Only active Doctors with a usable MR and Zone are current choices. If a selected Doctor becomes unavailable, clear the filter to see saved unavailable assignments.'}
                testId="select-patient-mapping-doctor-filter" onChange={(doctor) => set({ doctor })} /></div>
          </div>
        <MasterFilterReset disabled={!hasFilters} onClick={() => { setSearch(''); setQuery(''); set(EMPTY); }} testId="button-reset-patient-mapping-filters" />
      </section>

      <section className="admin-panel" aria-label="Patient Doctor mappings">
        <div className="doctor-mapping__tabs" role="tablist" aria-label="Mapping view">
          {TABS.map((item, index) => <button key={item.id} ref={(node) => { tabRefs.current[index] = node; }} type="button" role="tab" id={`patient-mapping-tab-${item.id}`} aria-controls="patient-mapping-panel" aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1}
            className={`doctor-mapping__tab${tab === item.id ? ' doctor-mapping__tab--active' : ''}`} onClick={() => setTab(item.id)} onKeyDown={(event) => onTabKey(event, index)} data-testid={`tab-patient-mapping-${item.id}`}>{item.label}</button>)}
        </div>
        <div id="patient-mapping-panel" role="tabpanel" aria-labelledby={`patient-mapping-tab-${tab}`} tabIndex={0} className="doctor-mapping__panel">
          {data.error ? <div className="admin-empty" role="alert"><span className="admin-empty__icon"><Waypoints size={21} aria-hidden="true" /></span><strong>Patient mappings could not be loaded</strong><p>{data.error}</p><button type="button" className="admin-button" onClick={reload} data-testid="button-retry-patient-mappings">Retry</button></div>
            : data.loading ? <div className="doctor-mapping__skeleton" role="status" aria-label="Loading Patient mappings"><span /><span /><span /><span /></div>
              : !data.items.length ? <div className="admin-empty" data-testid="status-patient-mapping-empty"><span className="admin-empty__icon"><Waypoints size={21} aria-hidden="true" /></span>
                <strong>{data.partial ? 'No matches in this search section' : hasFilters ? 'No Patients match these filters' : 'No Patients yet'}</strong>
                <p>{data.partial ? 'Continue the search to check more records.' : hasFilters ? 'Change or reset the search and filters.' : 'Patients appear here once added in Patient Master.'}</p></div>
                : tab === 'patient' ? <>
                  {data.partial && <p className="doctor-mapping__hint" role="note">Serial numbers are local to this search section, not global Patient positions.</p>}
                  <div className="patient-mapping__table-scroll" role="region" aria-label="Patient mappings table, scroll horizontally for all columns" tabIndex={0}>
                    <table className="patient-mapping__table" aria-label="Patients">
                      <colgroup><col className="patient-mapping__serial-col" /><col /><col /><col /><col className="patient-mapping__status-col" /><col className="patient-mapping__actions-col" /></colgroup>
                      <thead><tr><th scope="col">Sr. No.{data.partial && <small>In section</small>}</th><th scope="col">Patient</th><th scope="col">Doctor</th><th scope="col">MR</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
                      <tbody>{data.items.map((row) => <tr key={row.id} data-testid={`row-patient-mapping-${row.id}`}>
                        <td className="patient-mapping__serial">{serialNumbers.get(row.id)}</td><th scope="row">{patientCell(row)}</th><td>{doctorCell(row)}</td><td>{mrCell(row)}</td>
                        <td><StatusBadge status={row.status} id={row.id} kind="patient-mapping" /></td><td>{rowActions(row)}</td></tr>)}</tbody>
                    </table>
                  </div></>
                  : <div className="doctor-mapping__groups">
                    <p className="doctor-mapping__hint" role="note">Groups show only Patients on this {data.partial ? 'search section' : 'page'}. A Doctor’s group may continue on other {data.partial ? 'sections' : 'pages'}.</p>
                    {data.partial && <p className="doctor-mapping__hint" role="note">Serial numbers are local to this search section, not global Patient positions.</p>}
                    {groups.map((group) => <DoctorGroup key={group.id} group={group}>
                      <ul className="patient-mapping__group-list">{group.rows.map((row) => <li key={row.id} className="patient-mapping__group-row" data-testid={`group-row-patient-${row.id}`}>
                        <span className="patient-mapping__serial"><small>Sr. No.{data.partial ? ' (in section)' : ''}</small>{serialNumbers.get(row.id)}</span>
                        <span className="doctor-mapping__stack">{patientCell(row)}{group.id === 'unavailable' && <span data-label="Saved Doctor">{doctorCell(row)}</span>}</span><span data-label="MR">{mrCell(row)}</span><StatusBadge status={row.status} id={row.id} kind="patient-mapping-group" />{rowActions(row)}</li>)}</ul>
                    </DoctorGroup>)}</div>}
        </div>
        {!data.error && !data.loading && (data.partial
          ? <DirectorySearchStatus count={data.items.length} scanned={data.scanned} nextCursor={data.nextCursor} loading={data.loading} onNext={() => continuation.next(data)} onRestart={() => { continuation.restart(); setRevision((n) => n + 1); }} />
          : <TablePagination page={page} pageSize={limit} pageCount={pageCount} filtered={data.filtered} total={data.total} label="Patients" onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(Math.min(n, 100)); setPage(1); }} testId="text-patient-mapping-count" />)}
      </section>

      {dialog?.type === 'assign' && <AssignmentDialog mode={dialog.mode} listed={dialog.row} current={dialog.current} loadError={dialog.loadError} onRetryLoad={() => loadCurrent(dialog.row)}
        draft={drafts[dialog.row.id] || { ...EMPTY_DRAFT, mode: dialog.mode }} onDraft={(draft) => setDrafts((old) => ({ ...old, [dialog.row.id]: { ...draft, mode: dialog.mode } }))}
        pending={pending} error={reconcile ? '' : actionError} saveBlocked={saveBlocked} onConfirm={confirm} returnFocusRef={dialog.returnRef}
        onClose={() => { if (!pending) { currentRequest.current += 1; setDialog(null); if (!reconcile) setActionError(''); } }} />}
      {dialog?.type === 'history' && <PatientHistoryDialog patient={dialog.row} returnFocusRef={dialog.returnRef} onClose={() => setDialog(null)}
        onLoaded={(id) => setReconcile((old) => old && old.patientId === id && !old.historyReviewed ? { ...old, historyReviewed: true } : old)} />}
    </div>
  </AdminLayout>;
}
