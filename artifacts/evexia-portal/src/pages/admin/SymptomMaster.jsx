import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Activity, CirclePower, Download, Pencil, Plus, Search, Upload } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import AccessDenied from '../../components/admin/AccessDenied.jsx';
import '../../components/admin/masterFilters.css';
import AllergenSearchableSelect from '../../components/admin/AllergenSearchableSelect.jsx';
import { useAdminDateFormatters, useAdminPreferences } from '../../components/admin/adminPreferences.js';
import ConfirmationDialog from '../../components/admin/ConfirmationDialog.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import Dialog from '../../components/admin/Dialog.jsx';
import StatusBadge from '../../components/admin/StatusBadge.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { reportingIdentityGuard } from '../../auth/adminSession.js';
import {
  createSymptom, decideWaitingSymptom, downloadSymptomFile, editSymptom, exportSymptoms, listSymptoms,
  listWaitingSymptoms,
} from '../../services/serverSymptoms.js';
import '../../mr.css';
import '../../allergen.css';

const newId = () => globalThis.crypto.randomUUID();
const isBlocking = (c) => c?.status === 409 || Boolean(c?.ambiguous) || c?.status === 404;
function explain(c) {
  const msg = c?.message || 'Request failed.';
  if (c?.ambiguous) return `${msg} Outcome unknown; not retried. Refresh and check before trying again.`;
  if (c?.status === 409) return `${msg} Name already used or record changed. Close and refresh.`;
  if (c?.status === 404) return `${msg} Record no longer exists.`;
  return msg;
}

export default function SymptomMaster() {
  const { user } = useAdminSession();
  const can = useResourceActions('symptom');
  if (!can.read) return <AccessDenied title="Symptom Master" heading="Symptom Master is not available" testId="status-symptom-denied" message="Your saved role does not allow Symptom Master." />;
  return <Workspace key={user.id} />;
}

function Workspace() {
  const [, navigate] = useLocation();
  const can = useResourceActions('symptom');
  const fmt = useAdminDateFormatters();
  const { theme, appearance } = useAdminPreferences();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('All');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [editing, setEditing] = useState(null);
  const [confirming, setConfirming] = useState(null);
  const [actionError, setActionError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [pending, setPending] = useState(false);
  const [exporting, setExporting] = useState(false);
  const mounted = useRef(true);
  const exportBusy = useRef(false);
  const exportController = useRef(null);
  const retry = useCallback(() => setRevision((v) => v + 1), []);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; exportController.current?.abort(); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const guard = reportingIdentityGuard();
    setLoading(true);
    const timer = setTimeout(() => {
      listSymptoms({ query: search.trim(), status, limit: pageSize, offset: (page - 1) * pageSize }, controller.signal)
        .then((r) => {
          guard();
          if (!r || !Array.isArray(r.items) || !Number.isSafeInteger(r.total)) throw new Error('invalid');
          setData(r); setError('');
        })
        .catch((cause) => {
          if (controller.signal.aborted) return; try { guard(); } catch { return; }
          setError(cause?.status === 403 ? 'Access denied.' : cause?.status === 401 ? 'Session not verified. Sign in again.' : 'Symptoms could not be loaded.');
        })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search, status, page, pageSize, revision]);
  const pageCount = Math.max(1, Math.ceil((data.total || 0) / pageSize));
  useEffect(() => { if (!loading && !error && page > pageCount) setPage(pageCount); }, [loading, error, page, pageCount]);

  async function exportFile(format) {
    if (error || loading || exportBusy.current || !can.export) return;
    exportBusy.current = true; setExporting(true); setActionError('');
    const guard = reportingIdentityGuard();
    const controller = new AbortController();
    exportController.current = controller;
    try {
      const blob = await exportSymptoms({ query: search.trim(), status }, format, controller.signal);
      guard();
      if (mounted.current && !controller.signal.aborted) downloadSymptomFile(blob, format);
    } catch (cause) {
      if (controller.signal.aborted) return;
      try { guard(); } catch { return; }
      if (mounted.current) setActionError(`Export failed (${format === 'xlsx' ? 'Excel' : 'CSV'}). ${cause.message || 'Try again.'}`);
    } finally { exportBusy.current = false; if (mounted.current) setExporting(false); }
  }

  async function confirmAction() {
    if (pending || blocked || !can.edit) return;
    const r = confirming;
    const next = r.status === 'Active' ? 'Inactive' : 'Active';
    const guard = reportingIdentityGuard();
    setPending(true);
    try {
      await editSymptom(r, { name: r.name, status: next }); guard();
      setConfirming(null); setFeedback(`${r.name} ${next === 'Active' ? 'activated' : 'inactivated'}.`); retry();
    } catch (cause) {
      try { guard(); } catch { return; }
      setActionError(explain(cause)); setBlocked(isBlocking(cause));
    } finally { setPending(false); }
  }
  const stamp = (v) => <time dateTime={v}>{fmt.timestamp(v, true)}</time>;
  function actions(r, mobile = false) {
    const toggle = r.status === 'Active' ? 'Inactivate' : 'Activate';
    const cls = mobile ? 'admin-zone-card__action' : 'admin-icon-button';
    return <fieldset disabled={loading || pending} style={{ border: 0, margin: 0, padding: 0 }} className={mobile ? 'admin-zone-card__actions' : 'admin-table__actions'}>
      <button type="button" disabled={!can.edit} className={cls} aria-label={`Edit ${r.name}`} onClick={() => { setFeedback(''); setEditing(r); }} data-testid={`button-edit-symptom-${r.id}`}><Pencil size={16} aria-hidden="true" />{mobile && 'Edit'}</button>
      <button type="button" disabled={!can.edit} className={cls} aria-label={`${toggle} ${r.name}`} onClick={() => { setFeedback(''); setActionError(''); setBlocked(false); setConfirming(r); }} data-testid={`button-status-symptom-${r.id}`}><CirclePower size={16} aria-hidden="true" />{mobile && toggle}</button>
    </fieldset>;
  }
  const columns = [
    { key: 'serial', label: 'Sr No', render: (_r, i) => i + 1 },
    { key: 'name', label: 'Symptom', render: (r) => <strong data-testid={`text-symptom-name-${r.id}`}>{r.name}</strong> },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status.toLowerCase()} id={r.id} kind="symptom" /> },
    { key: 'created', label: 'Created', render: (r) => stamp(r.createdAt) },
    { key: 'updated', label: 'Updated', render: (r) => stamp(r.updatedAt) },
    { key: 'actions', label: 'Actions', render: (r) => actions(r) },
  ];
  const actionName = confirming?.status === 'Active' ? 'Inactivate' : 'Activate';
  return <AdminLayout title="Symptom Master">
    <div className="admin-page-head">
      <div><h1>Symptom Master</h1></div>
      <div className="admin-mr-head-actions">
        {can.import && <button type="button" className="admin-button admin-button--secondary" onClick={() => navigate('/admin/masters/import/symptom')} data-testid="button-import-symptoms"><Upload size={16} aria-hidden="true" /> Import data</button>}
        {can.export && <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild><button type="button" className="admin-button admin-button--secondary" disabled={Boolean(error) || loading} aria-disabled={exporting || undefined} data-testid="button-export-symptoms"><Download size={16} aria-hidden="true" />{exporting ? 'Exporting…' : 'Export data'}</button></DropdownMenu.Trigger>
          <DropdownMenu.Portal><DropdownMenu.Content className="admin-dropdown__menu admin-zone-export__menu admin-mr-export__menu" data-admin-theme={theme} data-admin-appearance={appearance} align="end" sideOffset={6} collisionPadding={12} aria-label="Symptom export format">
            <DropdownMenu.Item className="admin-dropdown__item" disabled={exporting} onSelect={() => void exportFile('csv')}>CSV</DropdownMenu.Item>
            <DropdownMenu.Item className="admin-dropdown__item" disabled={exporting} onSelect={() => void exportFile('xlsx')}>Excel (.xlsx)</DropdownMenu.Item>
          </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>}
        {can.add && <button type="button" className="admin-button" disabled={Boolean(error)} onClick={() => { setFeedback(''); setEditing('new'); }} data-testid="button-add-symptom"><Plus size={16} aria-hidden="true" /> Add symptom</button>}
      </div>
    </div>
    {feedback && <div className="admin-feedback" role="status" data-testid="status-symptom-feedback">{feedback}</div>}
    {actionError && !confirming && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="status-symptom-error">{actionError}</div>}
    <WaitingSymptoms revision={revision} onStart={() => setFeedback('')} onDecided={(msg) => { setFeedback(msg); retry(); }} onClosed={retry} />
    <section className="admin-panel admin-allergen-panel" aria-label="Symptom list">
      <div className="admin-toolbar master-filter-toolbar">
        <button type="button" className="admin-button admin-button--secondary" disabled={loading} onClick={() => { retry(); setActionError(''); }} data-testid="button-refresh-symptoms">Refresh</button>
        <div className="admin-toolbar__fields">
          <label className="admin-search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search symptoms</span>
            <input maxLength={100} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Symptom name" data-testid="input-search-symptoms" /></label>
          <div className="admin-filter" style={{ minWidth: 160 }}><AllergenSearchableSelect id="symptom-filter-status" label="Status" value={status} testId="select-filter-symptom-status" options={[{ value: 'All', label: 'All statuses' }, { value: 'Active', label: 'Active' }, { value: 'Inactive', label: 'Inactive' }]} onChange={(v) => { setStatus(v || 'All'); setPage(1); }} /></div>
        </div>
      </div>
      {loading ? <p className="admin-empty" role="status">Loading symptoms…</p>
        : error ? <div className="admin-empty" role="alert"><span className="admin-empty__icon"><Activity size={21} aria-hidden="true" /></span><strong>Symptoms unavailable</strong><p>{error}</p><button type="button" className="admin-button" onClick={retry} data-testid="button-retry-symptoms">Retry</button></div>
        : <>
          {data.items.length ? <>
            <div className="admin-allergen-desktop"><DataTable columns={columns} rows={data.items} rowOffset={(page - 1) * pageSize} rowKey={(r) => r.id} label="Symptom records" tableClassName="admin-symptom-table" /></div>
            <div className="admin-allergen-mobile" role="list" aria-label="Symptom records">{data.items.map((r, i) => <article className="admin-zone-card" role="listitem" key={r.id} data-testid={`card-symptom-${r.id}`}>
              <div className="admin-zone-card__heading"><div className="admin-zone-card__title"><span className="admin-zone-card__serial">#{(page - 1) * pageSize + i + 1}</span><h2>{r.name}</h2></div><StatusBadge status={r.status.toLowerCase()} id={`m-${r.id}`} kind="symptom" /></div>
              <dl className="admin-zone-card__meta"><div><dt>Created</dt><dd>{stamp(r.createdAt)}</dd></div><div><dt>Updated</dt><dd>{stamp(r.updatedAt)}</dd></div></dl>{actions(r, true)}
            </article>)}</div>
          </> : <div className="admin-empty" data-testid="status-symptoms-empty"><span className="admin-empty__icon"><Activity size={21} aria-hidden="true" /></span><strong>{search || status !== 'All' ? 'No matches' : 'No symptoms'}</strong></div>}
          <TablePagination page={page} pageSize={pageSize} pageCount={pageCount} filtered={data.total} total={data.total} label="symptoms" onPageChange={setPage} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} testId="text-symptom-count" />
        </>}
    </section>
    {editing && <SymptomForm record={editing === 'new' ? null : editing} canSave={editing === 'new' ? can.add : can.edit} onClose={() => { setEditing(null); retry(); }} onSaved={(msg) => { setEditing(null); setFeedback(msg); retry(); }} />}
    {confirming && <ConfirmationDialog pending={pending} blocked={blocked || !can.edit} title={`${actionName} symptom?`} description={`${actionName} ${confirming.name}? Saved episodes keep their wording.`} actionLabel={actionName} onConfirm={confirmAction} onClose={() => { setConfirming(null); retry(); }} error={actionError} />}
  </AdminLayout>;
}

function WaitingSymptoms({ revision, onStart, onDecided, onClosed }) {
  const can = useResourceActions('symptom');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [choice, setChoice] = useState(null);
  const [actionError, setActionError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const guard = reportingIdentityGuard();
    setError(''); setData(null);
    listWaitingSymptoms({ limit: pageSize, offset: (page - 1) * pageSize }, controller.signal)
      .then((r) => {
        guard();
        if (!r || !Array.isArray(r.items) || !Number.isSafeInteger(r.total)) throw new Error('invalid');
        const last = Math.max(1, Math.ceil(r.total / pageSize));
        if (page > last) setPage(last); else setData(r);
      })
      .catch(() => {
        if (controller.signal.aborted) return; try { guard(); } catch { return; }
        setError('Waiting symptoms could not be loaded.');
      });
    return () => controller.abort();
  }, [page, pageSize, revision, attempt]);

  const approving = choice?.action === 'approve';
  const allowed = approving ? can.add : can.edit;
  function ask(item, action) { onStart(); setActionError(''); setBlocked(false); setChoice({ item, action }); }
  async function decide() {
    if (pending || blocked || !allowed) return;
    const { item } = choice;
    const guard = reportingIdentityGuard();
    setPending(true); setActionError('');
    try {
      await decideWaitingSymptom(item, choice.action); guard();
      setChoice(null);
      onDecided(approving ? `${item.name} added to Symptom Master.` : `${item.name} declined.`);
    } catch (cause) {
      try { guard(); } catch { return; }
      setActionError(cause?.ambiguous ? explain(cause) : cause?.message || 'Request failed.');
      setBlocked(isBlocking(cause));
    } finally { setPending(false); }
  }
  return <section className="admin-panel admin-allergen-panel" aria-labelledby="symptom-waiting-title" style={{ marginBottom: 16 }} data-testid="section-symptom-waiting">
    <div className="admin-toolbar"><h2 id="symptom-waiting-title" style={{ margin: 0, fontSize: 16 }}>Waiting for approval{data?.total ? ` (${data.total})` : ''}</h2></div>
    {error ? <div className="admin-empty" role="alert"><p>{error}</p><button type="button" className="admin-button" onClick={() => setAttempt((n) => n + 1)} data-testid="button-retry-waiting">Retry</button></div>
      : !data ? <p className="admin-empty" role="status">Loading waiting symptoms…</p>
      : !data.total ? <p className="admin-empty" data-testid="status-waiting-empty">No symptoms waiting.</p>
      : <>
        <ul style={{ listStyle: 'none', margin: 0, padding: '0 16px' }} aria-label="Symptoms waiting for approval">
          {data.items.map((item) => <li key={item.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 0', borderTop: '1px solid var(--admin-border)' }} data-testid={`row-waiting-symptom-${item.id}`}>
            <strong style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{item.name}</strong>
            <span style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="admin-button" disabled={!can.add} aria-label={`Approve ${item.name}`} onClick={() => ask(item, 'approve')} data-testid={`button-approve-symptom-${item.id}`}>Approve</button>
              <button type="button" className="admin-button admin-button--secondary" disabled={!can.edit} aria-label={`Decline ${item.name}`} onClick={() => ask(item, 'decline')} data-testid={`button-decline-symptom-${item.id}`}>Decline</button>
            </span>
          </li>)}
        </ul>
        {data.total > 25 && <TablePagination page={page} pageSize={pageSize} pageCount={Math.max(1, Math.ceil(data.total / pageSize))} filtered={data.total} total={data.total} label="waiting symptoms" onPageChange={setPage} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} testId="text-waiting-symptom-count" />}
      </>}
    {choice && <ConfirmationDialog pending={pending} blocked={blocked || !allowed} title={approving ? 'Approve symptom?' : 'Decline symptom?'}
      description={approving ? `Add ${choice.item.name} to Symptom Master as Active. All doctors can then select it.` : `${choice.item.name} will not be added to Symptom Master. Doctors who entered it keep it in their own list.`}
      actionLabel={approving ? 'Approve' : 'Decline'} onConfirm={decide} onClose={() => { setChoice(null); onClosed(); }} error={actionError} />}
  </section>;
}

function SymptomForm({ record, canSave, onClose, onSaved }) {
  const [values, setValues] = useState(() => record ? { name: record.name, status: record.status } : { name: '', status: 'Active' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const requestId = useRef(null);
  const update = (f, v) => { setValues((c) => ({ ...c, [f]: v })); setErrors((c) => ({ ...c, [f]: undefined })); if (!blocked) { setServerError(''); requestId.current = null; } };
  async function submit(event) {
    event.preventDefault();
    if (busy.current || blocked || !canSave) return;
    const e = {};
    const name = values.name.trim();
    if (!name) e.name = 'Required.'; else if (name.length > 200 || !/[\p{L}\p{N}]/u.test(name)) e.name = 'Use up to 200 characters with letters or digits.';
    if (!['Active', 'Inactive'].includes(values.status)) e.status = 'Required.';
    setErrors(e); if (Object.keys(e).length) return;
    const guard = reportingIdentityGuard();
    if (!record && !requestId.current) requestId.current = newId();
    busy.current = true; setPending(true); setServerError('');
    try {
      const saved = await (record ? editSymptom(record, values) : createSymptom(values, requestId.current)); guard();
      onSaved(`${saved?.name ?? name} ${record ? 'updated' : 'added'}.`);
    } catch (cause) {
      try { guard(); } catch { return; }
      if (cause.fields) setErrors((c) => ({ ...c, ...cause.fields }));
      setServerError(explain(cause)); setBlocked(isBlocking(cause));
    } finally { busy.current = false; setPending(false); }
  }
  return <Dialog eyebrow="Symptom Master" title={record ? `Edit ${record.name}` : 'Add symptom'} dismissDisabled={pending} onClose={onClose}>
    <form className="admin-dialog__form" onSubmit={submit} noValidate>
      {!canSave && <p role="alert">Permission removed. Cannot save.</p>}
      {serverError && <div className="mr-form__notice mr-form__notice--error" role="alert" data-testid="status-symptom-form-error"><p>{serverError}</p></div>}
      <fieldset disabled={pending} style={{ border: 0, margin: 0, padding: 0, display: 'grid', gap: 14 }}>
        <div className="mr-form__field"><label className="mr-form__label" htmlFor="symptom-name">Name <span className="mr-form__required">*</span></label>
          <input id="symptom-name" className="mr-form__control" maxLength={200} autoComplete="off" value={values.name} onChange={(e) => update('name', e.target.value)} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'symptom-name-error' : undefined} data-testid="input-symptom-name" />
          {errors.name && <p className="mr-form__error" id="symptom-name-error" role="alert">{errors.name}</p>}</div>
        <div className="mr-form__field"><label className="mr-form__label" htmlFor="symptom-status">Status <span className="mr-form__required">*</span></label>
          <AllergenSearchableSelect id="symptom-status" label="Status" value={values.status} testId="select-symptom-status" options={[{ value: 'Active', label: 'Active' }, { value: 'Inactive', label: 'Inactive' }]} onChange={(v) => update('status', v)} />
          {errors.status && <p className="mr-form__error" role="alert">{errors.status}</p>}</div>
      </fieldset>
      <div className="admin-dialog__actions">
        <button type="button" disabled={pending} className="admin-button admin-button--secondary" onClick={onClose} data-testid="button-cancel-symptom">{blocked ? 'Close and refresh' : 'Cancel'}</button>
        <button type="submit" disabled={pending || blocked || !canSave} className="admin-button" data-testid="button-save-symptom">{pending ? 'Saving…' : record ? 'Save changes' : 'Add symptom'}</button>
      </div>
    </form>
  </Dialog>;
}
