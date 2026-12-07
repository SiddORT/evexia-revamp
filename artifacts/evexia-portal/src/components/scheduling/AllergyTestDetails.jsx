import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowLeft, CheckCircle2, Download, FileText, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { allergyScheduleRequest, getSession, subscribeSession } from '../../auth/adminSession.js';
import { releaseDoctorDownload } from '../../services/doctorDownloads.js';
import { setNavigationGuard, continueNavigation } from '../../auth/navigationGuard.js';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import SavedScheduleDetails from './SavedScheduleDetails.jsx';
import { isElapsed, newRequestId, validRecord } from './schedulingUtils.js';
import {
  MAX_NAME, MAX_ROWS, applyProposals, associateEvidence, blankRow, buildPayload, draftFromResults, draftFromTemplate, emptyDraft, isAmbiguous, sameDraft, uploadError, validateDraft, resultAdoption,
} from './allergyResults.js';
import './scheduling.css';
import './allergyResults.css';
import AllergySourceViewer from './AllergySourceViewer.jsx';
import AllergyTemplateSelector, { TemplateLabels, validEntryTemplate } from './AllergyTemplateSelector.jsx';
import AllergyEvidenceAssociation from './AllergyEvidenceAssociation.jsx';

const fmt = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST' : '—'; };
const ROLE = { doctor: 'Doctor', mr: 'MR' };
const show = (v) => (v == null || v === '' ? <span className="atr-missing">Missing</span> : v);
const validDetail = (d, id) => !!d && validRecord(d.appointment) && d.appointment.id === id && Number.isSafeInteger(d.revision) && Array.isArray(d.reports) && Array.isArray(d.history)
  && (!d.results?.template || (validEntryTemplate(d.results.template)
    && d.results.template.languages.some((l) => l.id === d.results.template.language_id)
    && Array.isArray(d.results.rows) && d.results.rows.length === d.results.template.items.length
    && d.results.rows.every((r, i) => r.template_item_id === d.results.template.items[i].id)));

function EntryProvenance({ proof }) {
  if (!proof || proof.kind === 'manual') return <small className="atr-src">Manual participant-reviewed entry</small>;
  return <details className="atr-src"><summary>Participant-reviewed/corrected {proof.method === 'ocr' ? 'OCR' : 'text'} suggestion · page {proof.page}, row {proof.row}</summary>
    <p>Original source text: {proof.raw_text}</p></details>;
}

function Measure({ id, label, value, error, onChange, disabled }) {
  return <label className="sch-field atr-measure">{label}
    <input inputMode="decimal" value={value} disabled={disabled} aria-invalid={error ? 'true' : undefined} placeholder="Missing"
      onChange={(e) => onChange(e.target.value)} data-testid={`input-${id}`} />
    {error && <small>{error}</small>}
  </label>;
}

export default function AllergyTestDetails({ role, id }) {
  return <ParticipantDetails key={`${role}:${id}`} role={role} id={id} />;
}

function ParticipantDetails({ role, id }) {
  const session = useSyncExternalStore(subscribeSession, getSession, getSession);
  const [, navigate] = useLocation();
  const confirm = usePlatformConfirm();
  const owner = useRef(session.user?.id);
  const participantIdentity = useRef(role === 'doctor' ? session.user?.doctor_id : session.user?.mr_id);
  const sameActor = session.user?.id === owner.current && session.user?.identity_kind === role
    && (role === 'doctor' ? session.user?.doctor_id : session.user?.mr_id) === participantIdentity.current;
  const live = sameActor && session.status === 'authenticated';
  const base = `/${role}/allergy-tests`;

  const [state, setState] = useState({ loading: true, error: '', data: null });
  const [draft, setDraft] = useState(emptyDraft);
  const [baseline, setBaseline] = useState(emptyDraft);
  const [reviewed, setReviewed] = useState(false);
  const [save, setSave] = useState({ busy: false, error: '', ambiguous: null, ok: '' });
  const [action, setAction] = useState({ busy: '', error: '', ok: '' });
  const [upload, setUpload] = useState({ file: null, requestId: null, busy: false, error: '', ambiguous: false });
  const [picked, setPicked] = useState({});
  const [targets, setTargets] = useState({});
  const [mappingBusy, setMappingBusy] = useState(false);
  const [entryPath, setEntryPath] = useState('manual');
  const [templateLoad, setTemplateLoad] = useState({ busy: false, error: '', choice: null });
  const [source, setSource] = useState({ reportId: null, url: '', busy: false, error: '' });
  const gen = useRef(0);
  const ctrl = useRef(null);
  const inflight = useRef(false);
  const draftInit = useRef(null);
  const fileInput = useRef(null);
  const urlRef = useRef('');
  const templateController = useRef(null);
  const saveRef = useRef(save);
  saveRef.current = save;
  const draftRef = useRef(draft);
  const baselineRef = useRef(baseline);
  draftRef.current = draft;
  baselineRef.current = baseline;

  const dirty = !sameDraft(draft, baseline);
  const data = state.data;

  const accept = useCallback((d, { resetDraft } = {}) => {
    setState({ loading: false, error: '', data: d });
    const adoption = resultAdoption(draftRef.current, baselineRef.current, draftInit.current, d.revision, resetDraft);
    if (adoption !== 'unchanged') {
      // Initialise once per saved revision; never clobber a dirty draft on refetch.
      if (adoption === 'replace') {
        const next = draftFromResults(d.results);
        setBaseline(next);
        setDraft(next);
        setReviewed(false);
        draftInit.current = d.revision;
      } else {
        // Keep both draft and its original optimistic revision. A report or
        // Conducted response must not silently rebase old edits over newer work.
        setSave((s) => ({ ...s, error: 'Saved results changed while you were editing. Your draft is kept. Compare the saved results, then reload explicitly before starting a revised entry.' }));
        setReviewed(false);
      }
    }
  }, []);

  const load = useCallback(async ({ resetDraft = false, reconcile = false } = {}) => {
    ctrl.current?.abort();
    const ac = new AbortController(); ctrl.current = ac;
    const g = ++gen.current;
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const d = await allergyScheduleRequest(`/${id}`, { signal: ac.signal });
      if (ac.signal.aborted || g !== gen.current || getSession().user?.id !== owner.current) return;
      if (!validDetail(d, id)) throw new Error('Allergy Test details returned an invalid response. Retry.');
      const frozen = saveRef.current.ambiguous;
      if (reconcile && frozen && d.results?.request_id !== frozen.request_id) {
        setState({ loading: false, error: '', data: d });
        setSave((s) => ({ ...s, error: 'This reload does not establish the outcome of your pending save. Your draft and identical retry request are kept. Retry the identical save to reconcile safely.' }));
        return;
      }
      accept(d, { resetDraft });
      if (reconcile) {
        setSave({ busy: false, error: '', ambiguous: null, ok: '' });
        setPicked({}); setTargets({});
        setUpload((u) => d.reports.some((r) => r.request_id === u.requestId)
          ? { file: null, requestId: null, busy: false, error: '', ambiguous: false } : u);
      }
    } catch (e) {
      if (ac.signal.aborted || g !== gen.current) return;
      setState((s) => ({ ...s, loading: false, error: e?.status === 404 || e?.status === 403 ? 'This Allergy Test is not available to you.' : (e?.message || 'Details could not be loaded. Retry.') }));
    }
  }, [id, accept]);

  useEffect(() => { if (live && !data) void load(); }, [live, data, load]);
  useEffect(() => () => { ctrl.current?.abort(); templateController.current?.abort(); gen.current++; if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);
  // Actor changed: drop the object URL and any held data immediately.
  useEffect(() => {
    if (sameActor) return;
    if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = ''; }
    setSource({ reportId: null, url: '', busy: false, error: '' });
  }, [sameActor]);

  // Unsaved draft guard: in-app navigation and tab close.
  const guarded = dirty || !!upload.file || upload.busy || save.busy || !!save.ambiguous
    || templateLoad.busy || mappingBusy || Object.values(picked).some(Boolean);
  useEffect(() => {
    if (!guarded) return undefined;
    const before = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', before);
    const off = setNavigationGuard((request) => {
      void confirm('Leave this Allergy Test? Unsaved result entries will be discarded.').then((ok) => { if (ok) { off(); continueNavigation(request, navigate); } });
      return true;
    });
    return () => { window.removeEventListener('beforeunload', before); off(); };
  }, [guarded, confirm, navigate]);

  async function run(kind, path, body, okText) {
    if (!live || inflight.current || saveRef.current.ambiguous) return;
    inflight.current = true;
    const g = gen.current;
    setAction({ busy: kind, error: '', ok: '' });
    try {
      const res = await allergyScheduleRequest(path, { method: 'POST', body });
      if (g !== gen.current || getSession().user?.id !== owner.current) return;
      if (kind === 'confirm') { gen.current++; await load(); }
      else if (!validDetail(res, id)) throw Object.assign(new Error('The response could not be verified.'), { status: undefined });
      else accept(res);
      setAction({ busy: '', error: '', ok: okText });
    } catch (e) {
      if (g !== gen.current) return;
      setAction({ busy: '', ok: '', error: `${e?.message || 'Request failed.'}${isAmbiguous(e) ? ' It may or may not have been saved. Reload to reconcile before retrying.' : ''}` });
    } finally { inflight.current = false; }
  }

  async function saveResults(retry) {
    if (!live || inflight.current || !data || (save.ambiguous && !retry)) return;
    const errs = validateDraft(draft);
    if (!retry && (Object.keys(errs).length || !reviewed)) return;
    const payload = retry && save.ambiguous ? save.ambiguous : buildPayload(draft, { expectedRevision: draftInit.current ?? data.revision, requestId: newRequestId() });
    if (!payload.request_id) { setSave({ busy: false, error: 'This browser cannot create a request ID.', ambiguous: null, ok: '' }); return; }
    inflight.current = true;
    const g = gen.current;
    setSave({ busy: true, error: '', ambiguous: retry ? payload : null, ok: '' });
    try {
      const res = await allergyScheduleRequest(`/${id}/results`, { method: 'POST', body: payload });
      if (g !== gen.current || getSession().user?.id !== owner.current) return;
      if (!validDetail(res, id)) throw new Error('Saved results could not be verified.');
      accept(res, { resetDraft: true });
      setReviewed(false);
      setSave({ busy: false, error: '', ambiguous: null, ok: `Revision ${res.revision} saved.` });
    } catch (e) {
      if (g !== gen.current) return;
      const amb = isAmbiguous(e);
      setSave({ busy: false, ok: '', ambiguous: amb ? payload : null,
        error: e?.status === 409 ? 'These results changed since you loaded them. Your draft is kept. Reload saved results to compare before saving again.'
          : `${e?.message || 'Results could not be saved.'} Your draft is kept.` });
    } finally { inflight.current = false; }
  }

  async function reloadSaved() {
    if (!live || inflight.current) return;
    inflight.current = true; setMappingBusy(true);
    const g = gen.current;
    try {
      if ((dirty || Object.values(picked).some(Boolean)) && !await confirm('Reload saved results? Your unsaved result draft and suggestion selections will be replaced only after a successful reload. Selected PDF files and unresolved upload requests are kept.')) return;
      if (g !== gen.current || getSession().status !== 'authenticated' || getSession().user?.id !== owner.current) return;
      await load({ resetDraft: true, reconcile: true });
    } finally { inflight.current = false; setMappingBusy(false); }
  }

  async function chooseTemplate(choice) {
    if (!live || inflight.current || save.ambiguous || !data) return;
    if (choice && draft.template?.id === choice.id && draft.template?.version === choice.version) return;
    if (!choice && !draft.template) return;
    inflight.current = true;
    setTemplateLoad({ busy: true, error: '', choice });
    const g = gen.current;
    const currentDraft = draftRef.current;
    try {
      if ((!sameDraft(currentDraft, emptyDraft()) || Object.values(picked).some(Boolean))
          && !await confirm('Replace the current result form? All result rows, control values and suggestion selections will be replaced with missing measurements. The selected PDF, uploaded reports and saved history are kept. Nothing is saved until you review and save.', { title: 'Replace result form', actionLabel: 'Replace form' })) return;
      if (g !== gen.current || getSession().status !== 'authenticated' || getSession().user?.id !== owner.current) return;
      let next = emptyDraft();
      if (choice) {
        const c = new AbortController(); templateController.current = c;
        const t = await allergyScheduleRequest(`/${id}/templates/${choice.id}/versions/${choice.version}`, { signal: c.signal });
        if (c.signal.aborted || g !== gen.current || getSession().status !== 'authenticated' || getSession().user?.id !== owner.current) return;
        if (!validEntryTemplate(t) || t.id !== choice.id || t.version !== choice.version) throw new Error('The requested saved template could not be confirmed. Your current draft is unchanged.');
        next = draftFromTemplate(t);
      }
      setDraft(next); setReviewed(false); setPicked({}); setTargets({});
    } catch (e) {
      if (g === gen.current) setTemplateLoad({ busy: false, error: e?.message || 'Template unavailable. Retry; your current draft is kept.', choice });
    } finally {
      inflight.current = false;
      if (g === gen.current) setTemplateLoad((s) => ({ ...s, busy: false }));
    }
  }

  async function chooseLanguage(languageId) {
    if (!live || inflight.current || save.ambiguous || !draft.template || languageId === draft.template.language_id) return;
    inflight.current = true; setMappingBusy(true);
    const g = gen.current;
    try {
      if (!await confirm('Use this saved language for clinical names? This replaces every clinical name, including your corrections, with that language’s exact saved labels. Missing names stay blank. Measurements, source associations and PDF selections are kept.', { title: 'Replace clinical names', actionLabel: 'Use saved labels' })) return;
      if (g !== gen.current || getSession().status !== 'authenticated' || getSession().user?.id !== owner.current) return;
      setDraft((d) => ({ ...d, template: { ...d.template, language_id: languageId },
        rows: d.rows.map((r) => ({ ...r, name: d.template.items.find((i) => i.id === r.template_item_id).texts[languageId] })) }));
      setReviewed(false);
    } finally { inflight.current = false; setMappingBusy(false); }
  }

  async function sendUpload() {
    if (!live || inflight.current || save.ambiguous) return;
    const err = uploadError(upload.file);
    if (err) { setUpload((u) => ({ ...u, error: err })); return; }
    const requestId = upload.requestId || newRequestId();
    if (!requestId) return;
    inflight.current = true;
    const g = gen.current;
    setUpload((u) => ({ ...u, requestId, busy: true, error: '' }));
    try {
      const res = await allergyScheduleRequest(`/${id}/reports`, { method: 'POST', params: { request_id: requestId }, file: upload.file });
      if (g !== gen.current || getSession().user?.id !== owner.current) return;
      if (!validDetail(res, id)) throw new Error('Upload response could not be verified.');
      accept(res);
      setUpload({ file: null, requestId: null, busy: false, error: '', ambiguous: false });
      if (fileInput.current) fileInput.current.value = '';
    } catch (e) {
      if (g !== gen.current) return;
      // Keep the same file and request ID so a retry cannot attach a duplicate.
      setUpload((u) => ({ ...u, busy: false, ambiguous: isAmbiguous(e), error: `${e?.message || 'Upload failed.'} Your result draft is kept.` }));
    } finally { inflight.current = false; }
  }

  async function chooseFile(file) {
    if (!live || inflight.current) return;
    inflight.current = true; setMappingBusy(true);
    const g = gen.current;
    try {
      if (upload.file && !await confirm(upload.ambiguous
        ? 'The previous upload may have been saved. Replace its selected file and retry reference anyway? Reload first to check.'
        : 'Replace the selected PDF file? Your result draft, suggestions and previously uploaded reports are kept.')) {
        if (fileInput.current) fileInput.current.value = ''; return;
      }
      if (g !== gen.current || getSession().status !== 'authenticated' || getSession().user?.id !== owner.current) return;
      setUpload({ file: file || null, requestId: null, busy: false, error: file ? uploadError(file) : '', ambiguous: false });
    } finally {
      // React retains the selected File even if a native picker was cancelled.
      if (fileInput.current) fileInput.current.value = '';
      inflight.current = false; setMappingBusy(false);
    }
  }

  async function openSource(reportId, download) {
    if (!live) return;
    const g = gen.current;
    setSource((s) => ({ ...s, busy: true, error: '' }));
    try {
      const blob = await allergyScheduleRequest(`/${id}/reports/${reportId}/source`, { binary: true });
      if (g !== gen.current || getSession().user?.id !== owner.current) return;
      if (!(blob instanceof Blob)) throw new Error('Report file could not be read.');
      const pdf = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
      if (download && role === 'doctor') {
        await releaseDoctorDownload(pdf, `allergy-report-${reportId.slice(0, 8)}.pdf`, {
          key: `allergy/${id}/${reportId}`, path: '/report-downloads', body: { appointmentId: id, reportId },
        });
        if (g !== gen.current || getSession().user?.id !== owner.current) return;
        setSource((s) => ({ ...s, busy: false, error: '' }));
        return;
      }
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(pdf); urlRef.current = url;
      if (download) {
        const a = document.createElement('a'); a.href = url; a.download = `allergy-report-${reportId.slice(0, 8)}.pdf`; a.rel = 'noopener';
        document.body.appendChild(a); a.click(); a.remove();
        setSource({ reportId: null, url: '', busy: false, error: '' });
        setTimeout(() => { if (urlRef.current === url) { URL.revokeObjectURL(url); urlRef.current = ''; } }, 4000);
      } else setSource({ reportId, url, blob: pdf, busy: false, error: '' });
    } catch (e) {
      if (g !== gen.current) return;
      setSource((s) => ({ ...s, busy: false, error: e?.message || 'Report could not be opened.' }));
    }
  }
  function closeSource() { if (urlRef.current) URL.revokeObjectURL(urlRef.current); urlRef.current = ''; setSource({ reportId: null, url: '', busy: false, error: '' }); }

  async function applySelected(report) {
    if (!live || inflight.current || save.ambiguous) return;
    const selected = (report.extraction?.proposals || []).map((p, i) => ({ p, key: `${report.id}:${i}` })).filter(({ key }) => picked[key]);
    if (!selected.length) return;
    inflight.current = true; setMappingBusy(true);
    const g = gen.current;
    try {
      const { draft: next, replaced } = applyProposals(draft, selected.map(({ p }) => p), report.id,
        draft.template ? selected.map(({ key }) => targets[key]) : undefined);
      const msg = `Import ${selected.length} suggested ${selected.length === 1 ? 'entry' : 'entries'} into your draft for review?${replaced.length ? ` This replaces your current values for: ${replaced.join(', ')}.` : ''} Missing source cells stay missing. Nothing is saved until you review and save.`;
      if (next.rows.length > MAX_ROWS) throw new Error(`Drafts are limited to ${MAX_ROWS} entries.`);
      if (!await confirm(msg, { title: 'Import extraction suggestions', actionLabel: 'Import into draft', destructive: false })) return;
      if (g !== gen.current || getSession().status !== 'authenticated' || getSession().user?.id !== owner.current) return;
      setDraft(next); setReviewed(false); setPicked({}); setTargets({});
    } catch (e) { if (g === gen.current) setSave((s) => ({ ...s, error: e.message || 'Suggestions were not imported. Resolve their destinations and retry.' })); }
    finally { inflight.current = false; setMappingBusy(false); }
  }

  async function attachEvidence(report, target, evidence) {
    if (!live || inflight.current || save.ambiguous || !evidence) return;
    inflight.current = true; setMappingBusy(true);
    const g = gen.current;
    try {
      const next = associateEvidence(draft, target, report.id, evidence);
      if (!await confirm(`Attach report page ${evidence.page}, row ${evidence.row} to this destination? This replaces its existing source reference only. Names and measurements are kept for manual correction and review.`, { title: 'Associate source evidence', actionLabel: 'Attach source reference', destructive: false })) return;
      if (g !== gen.current || getSession().status !== 'authenticated' || getSession().user?.id !== owner.current) return;
      setDraft(next); setReviewed(false);
    } catch (e) { if (g === gen.current) setSave((s) => ({ ...s, error: e.message || 'Source association was not changed.' })); }
    finally { inflight.current = false; setMappingBusy(false); }
  }

  async function discardDraft() {
    if (!live || inflight.current || save.ambiguous) return;
    inflight.current = true; setMappingBusy(true);
    const g = gen.current;
    try {
      if (!await confirm('Discard your unsaved result draft and suggestion selections and use the currently displayed saved results? Your selected PDF and upload retry reference are kept.')) return;
      if (g !== gen.current || getSession().status !== 'authenticated' || getSession().user?.id !== owner.current) return;
      accept(data, { resetDraft: true }); setPicked({}); setTargets({});
    } finally { inflight.current = false; setMappingBusy(false); }
  }

  const setCtl = (c, f, v) => { setDraft((d) => ({ ...d, [c]: { ...d[c], [f]: v } })); setReviewed(false); };
  const setRow = (key, f, v) => { setDraft((d) => ({ ...d, rows: d.rows.map((r) => (r.key === key ? { ...r, [f]: v } : r)) })); setReviewed(false); };

  if (!sameActor) return <div className="sch" data-testid="page-allergy-detail"><p className="sch-note" role="status">This page belongs to a different session. Return to schedules.</p>
    <Link href={base} className="admin-button" data-testid="link-back-schedules">Back to schedules</Link></div>;

  const appt = data?.appointment;
  const errors = validateDraft(draft);
  const invalid = Object.keys(errors).length > 0;
  const editable = live && !!data && data.results_available !== false && !save.busy && !save.ambiguous && !state.loading
    && !upload.busy && !action.busy && !templateLoad.busy && !mappingBusy;
  const results = data?.results;
  const reviewCurrent = results && data.doctor_review?.revision === data.revision;

  return <div className="sch atr" data-testid="page-allergy-detail">
    <div className="mrw-head sch-head">
      <div>
        <Link href={base} className="atr-back" data-testid="link-back-schedules"><ArrowLeft size={15} aria-hidden="true" /> {role === 'doctor' ? 'Schedule Allergy Test' : 'Allergy Tests Schedules'}</Link>
        <h1 tabIndex={-1}>Allergy Test details</h1>
        <p>Saved appointment, Conducted status, original reports and results. All times IST.</p>
      </div>
      <button type="button" className="admin-button admin-button--secondary sch-refresh" disabled={!live || state.loading || save.busy || upload.busy || !!action.busy || templateLoad.busy || mappingBusy} onClick={reloadSaved} data-testid="button-reload-detail">
        <RefreshCw size={15} aria-hidden="true" /> {state.loading ? 'Loading…' : 'Reload'}</button>
    </div>
    {!live && <p className="sch-note" role="status">Session is being verified. Your draft is kept; actions are paused.</p>}
    {state.error && <div className="sch-error" role="alert"><p>{state.error}</p>
      <button type="button" className="admin-button admin-button--secondary" disabled={!live || state.loading || templateLoad.busy || mappingBusy || save.busy || upload.busy || !!action.busy} onClick={data ? reloadSaved : load} data-testid="button-retry-detail">Retry</button></div>}
    {!data && state.loading && <ul className="sch-skel" aria-hidden="true"><li /><li /><li /></ul>}

    {data && <div className="atr-layout" inert={!live ? true : undefined}>
      <section className="mrw-card atr-appt" aria-labelledby="atr-appt-h">
        <p className="sch-eyebrow">Saved appointment</p>
        <h2 id="atr-appt-h">{appt.patient_name}</h2>
        <SavedScheduleDetails record={appt} />
        <div className="atr-conducted" data-testid="status-conducted">
          {data.results_available === false ? <p className="sch-meta">Conducted status is unavailable until the results capability is activated.</p>
            : data.conducted ? <p className="sch-ok"><CheckCircle2 size={14} aria-hidden="true" /> Conducted — marked by {ROLE[data.conducted.actor_role] || 'participant'} on {fmt(data.conducted.recorded_at)}.</p>
            : appt.status === 'pending' ? <p className="sch-meta">Must be confirmed by the MR before it can be marked Conducted.</p>
              : <p className="sch-meta">Not yet marked Conducted.</p>}
        </div>
        <div className="sch-actions">
          {role === 'mr' && appt.status === 'pending' && (isElapsed(appt.scheduled_at)
            ? <p className="sch-meta">This scheduled time has passed, so it can no longer be confirmed.</p>
            : <button type="button" className="admin-button" disabled={!live || !!action.busy || save.busy || !!save.ambiguous || upload.busy || templateLoad.busy || mappingBusy || state.loading} onClick={() => run('confirm', `/${id}/confirm`, { expected_version: appt.version }, 'Confirmation saved. Any notification is sent separately.')} data-testid="button-confirm-appointment">
              {action.busy === 'confirm' ? 'Confirming…' : 'Confirm schedule'}</button>)}
          {data.results_available !== false && appt.status === 'confirmed' && !data.conducted && <button type="button" className="admin-button" disabled={!editable}
            onClick={async () => { if (await confirm('Mark this Allergy Test as Conducted? This is recorded with your role and time.', { title: 'Mark test Conducted', actionLabel: 'Mark Conducted', destructive: false })) void run('conducted', `/${id}/conducted`, { expected_version: appt.version }, 'Marked Conducted.'); }} data-testid="button-mark-conducted">
            {action.busy === 'conducted' ? 'Saving…' : 'Mark Conducted'}</button>}
        </div>
        {action.ok && <p className="sch-ok" role="status">{action.ok}</p>}
        {action.error && <div className="sch-error" role="alert"><p>{action.error}</p></div>}
      </section>

      {data.results_available === false ? <section className="mrw-card sch-note" role="status" data-testid="results-capability-unavailable">
        Reports, Conducted recording and result entry have not been activated on this database. Saved appointment details and MR confirmation remain available. No empty result history is being inferred.
       </section> : <>
       <section className="mrw-card atr-template" aria-labelledby="atr-template-h">
         <p className="sch-eyebrow">Result entry setup · unsaved until reviewed</p>
         <h2 id="atr-template-h">Choose a saved template and entry path</h2>
         <AllergyTemplateSelector appointmentId={id} live={live} disabled={!editable} selected={draft.template} onChoose={chooseTemplate} />
         {templateLoad.busy && <p role="status">Preparing selected saved version… Your current form is kept until it is ready.</p>}
         {templateLoad.error && <div className="sch-error" role="alert"><p>{templateLoad.error}</p>
           <button type="button" className="admin-button admin-button--secondary" disabled={!editable} onClick={() => chooseTemplate(templateLoad.choice)}>Retry selected template</button></div>}
         {draft.template && <p className="sch-note">Using retained version {draft.template.version} of {draft.template.name}. Later library/template edits do not change these labels.</p>}
         <div className="sch-actions" aria-label="Result entry paths">
           <button type="button" className="admin-button admin-button--secondary" aria-pressed={entryPath === 'manual'} disabled={!editable} onClick={() => { setEntryPath('manual'); document.getElementById('atr-entry-form')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }} data-testid="button-entry-manual">Enter measurements in form</button>
           <button type="button" className="admin-button admin-button--secondary" aria-pressed={entryPath === 'upload'} disabled={!editable} onClick={() => { setEntryPath('upload'); document.getElementById('atr-report-entry')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }} data-testid="button-entry-upload">Upload completed PDF to scan</button>
         </div>
         <p className="sch-meta">Both paths remain available. Switching focus keeps all entered values, PDF selections and mapping choices. A blank template contains no measured results.</p>
       </section>
       <section id="atr-report-entry" className="mrw-card atr-reports" aria-labelledby="atr-rep-h">
        <p className="sch-eyebrow">Original reports</p>
        <h2 id="atr-rep-h">PDF report</h2>
        <p className="sch-meta">PDF only, up to 10 MiB and 12 pages. Processed privately on the server. Uploading is optional; you can enter results manually below.</p>
        <div className="atr-upload">
           <input ref={fileInput} type="file" aria-label="Select completed template or report PDF" accept="application/pdf,.pdf" disabled={!editable || appt.status !== 'confirmed'} onChange={(e) => { if (e.target.files?.[0]) void chooseFile(e.target.files[0]); }} data-testid="input-report-file" />
           <button type="button" className="admin-button" disabled={!editable || appt.status !== 'confirmed' || !upload.file || !!uploadError(upload.file)} onClick={sendUpload} data-testid="button-upload-report">
             <Upload size={14} aria-hidden="true" /> {upload.busy ? 'Uploading and reading…' : upload.requestId ? 'Retry same upload' : 'Upload completed PDF and scan'}</button>
        </div>
         {upload.file && <p className="sch-meta">Selected PDF: {upload.file.name}. Changing entry path does not clear this file.</p>}
        {upload.error && <div className="sch-error" role="alert"><p>{upload.error}</p>
          {upload.ambiguous && <p>The upload may have been saved. Retry sends the same file with the same request, or reload to check.</p>}</div>}
        {data.reports.length === 0 ? <div className="sch-empty"><p><strong>No reports uploaded.</strong></p><p>Manual entry is available.</p></div>
          : <ol className="atr-report-list">{data.reports.map((rep) => <li key={rep.id} className={`atr-report atr-report--${rep.state}`} data-testid={`card-report-${rep.id}`}>
            <div className="atr-report__head"><FileText size={16} aria-hidden="true" />
              <span><strong>Report {rep.id.slice(0, 8)}</strong> <span className={`atr-state atr-state--${rep.state}`}>{rep.state}</span></span>
              <span className="atr-report__btns">
                <button type="button" className="admin-button admin-button--secondary sch-small" disabled={!live || source.busy || rep.state !== 'ready'} onClick={() => openSource(rep.id, false)} data-testid={`button-view-report-${rep.id}`}>View</button>
                <button type="button" className="admin-button admin-button--secondary sch-small" disabled={!live || source.busy || rep.state !== 'ready'} onClick={() => openSource(rep.id, true)} data-testid={`button-download-report-${rep.id}`}><Download size={13} aria-hidden="true" /> Download</button>
              </span></div>
            {rep.message && <p className="sch-meta">{rep.message}</p>}
            {rep.state === 'processing' && <>
              <p className="sch-meta">Processing may still be running. An unfinished attempt can be closed safely after three minutes.</p>
              <button type="button" className="admin-button admin-button--secondary" disabled={!live || !!action.busy}
                onClick={() => run('reconcile-report', `/${id}/reports/${rep.id}/reconcile`, {}, 'Report status checked.')}
                data-testid={`button-reconcile-report-${rep.id}`}>Check processing outcome</button>
            </>}
            {rep.extraction && <div className="atr-extract">
              <p className="sch-meta">{rep.extraction.message} {rep.extraction.pages ? `(${rep.extraction.pages} pages)` : ''}</p>
              {rep.extraction.state === 'manual_required' || !rep.extraction.proposals?.length
                ? <p className="sch-note">Values could not be read confidently. Enter them manually from the original report.</p>
                : <>
                  <p className="sch-note">Suggestions only — may be wrong, especially for handwriting. Select entries to import into your draft, then verify each against the source.</p>
                   {draft.template && <p className="sch-note">Every suggestion starts unmatched. Choose its exact saved item or control explicitly after checking the source. Row position, similar text and translations never assign a destination. Resolve duplicate destinations before importing.</p>}
                   <table className="atr-table atr-table--prop"><thead><tr><th scope="col"><span className="atr-sr">Select</span></th><th scope="col">Name / destination</th><th scope="col">Wheal</th><th scope="col">Erythema</th><th scope="col">Source</th></tr></thead>
                    <tbody>{rep.extraction.proposals.map((p, i) => { const k = `${rep.id}:${i}`; return <tr key={k}>
                      <td><input type="checkbox" checked={!!picked[k]} disabled={!editable} onChange={(e) => setPicked((s) => ({ ...s, [k]: e.target.checked }))} aria-label={`Select suggestion ${p.name}`} data-testid={`checkbox-proposal-${i}`} /></td>
                       <td>{p.name}{p.uncertain && <small className="atr-unc">uncertain — check source</small>}
                         {p.wheal == null && p.erythema == null && <small className="atr-unc">No readable measurements. Enter manually from source; do not import an empty template as results.</small>}
                         {draft.template && <label className="sch-field">Reviewed destination
                           <select value={targets[k] || ''} disabled={!editable} aria-label={`Destination for suggestion ${i + 1} in report ${rep.id.slice(0, 8)}`} onChange={(e) => setTargets((s) => ({ ...s, [k]: e.target.value }))}>
                             <option value="">Unmatched — choose manually</option>
                             <option value="control:histamine">Histamine control</option><option value="control:saline">Saline control</option>
                             {draft.rows.map((r, index) => <option key={r.key} value={r.key}>Item {index + 1}: {r.name || 'clinical name unresolved'} · {r.template_item_id}</option>)}
                           </select>
                         </label>}
                         {draft.template && targets[k] && rep.extraction.proposals.some((_, j) => j !== i && picked[`${rep.id}:${j}`] && targets[`${rep.id}:${j}`] === targets[k])
                           && <small className="atr-unc">Duplicate selected destination — resolve before import.</small>}
                       </td>
                      <td>{show(p.wheal)}</td><td>{show(p.erythema)}</td>
                      <td><small>Page {p.source_page ?? '?'}, row {p.source_row ?? '?'} · {p.method}</small><code className="atr-raw">{p.raw_text}</code></td>
                    </tr>; })}</tbody></table>
                  <button type="button" className="admin-button admin-button--secondary" disabled={!editable || !rep.extraction.proposals.some((_, i) => picked[`${rep.id}:${i}`])} onClick={() => applySelected(rep)} data-testid={`button-apply-proposals-${rep.id}`}>Import selected into draft</button>
                </>}
              {rep.extraction.evidence?.length > 0 && <details className="atr-evidence"><summary>Source lines and manual association ({rep.extraction.evidence.length})</summary>
                <AllergyEvidenceAssociation report={rep} rows={draft.rows} disabled={!editable} onAssociate={attachEvidence} />
                <ol>{rep.extraction.evidence.map((ev, i) => <li key={i}><small>Page {ev.page}, row {ev.row} · {ev.method}</small> <code className="atr-raw">{ev.text}</code></li>)}</ol></details>}
            </div>}
          </li>)}</ol>}
        {source.error && <div className="sch-error" role="alert"><p>{source.error}</p></div>}
        {source.url && <div className="atr-viewer">
          <div className="atr-viewer__bar"><span>Report {source.reportId?.slice(0, 8)}</span><button type="button" className="admin-button admin-button--secondary sch-small" onClick={closeSource} data-testid="button-close-viewer">Close viewer</button></div>
          <AllergySourceViewer blob={source.blob} />
        </div>}
      </section>

      <section className="mrw-card atr-results" aria-labelledby="atr-res-h">
        <p className="sch-eyebrow">Saved results · revision {data.revision}</p>
        <h2 id="atr-res-h">Results</h2>
        <div className="atr-disclosure" data-testid="text-rule-disclosure">
          <strong>Requested rule, not a diagnosis.</strong> For Histamine Wheal x, rows whose Wheal is exactly x−1, x−2 or x−3 are marked as matches. Measured rows are ranked by Wheal, highest first; missing values are listed last. Erythema is shown separately and not used. This does not establish allergy, severity or treatment.
        </div>
        {!results ? <div className="sch-empty"><p><strong>No results saved yet.</strong></p></div> : <>
          <p className="sch-meta" data-testid="text-provenance">Entered and reviewed by {ROLE[results.reviewed_by_role] || 'participant'} on {fmt(results.recorded_at)}{results.provenance ? ` · ${typeof results.provenance === 'string' ? results.provenance : 'source recorded'}` : ''}.</p>
          {results.template && <details className="atr-evidence"><summary>Saved template: {results.template.name} · version {results.template.version}</summary>
            <p>Retained labels and item associations from this result revision, not today’s library. Clinical names below were explicitly participant-reviewed.</p>
            <ol>{results.rows.map((r) => <li key={r.template_item_id}><strong>{r.name}</strong><TemplateLabels template={results.template} itemId={r.template_item_id} /></li>)}</ol>
          </details>}
          <p className={reviewCurrent ? 'sch-ok' : 'sch-note'} data-testid="status-doctor-review">
            {reviewCurrent ? `Clinically reviewed by Doctor on ${fmt(data.doctor_review.recorded_at)} for revision ${data.revision}.`
              : data.doctor_review ? `Doctor review applied to revision ${data.doctor_review.revision}; this revision is not clinically reviewed.` : 'Not clinically reviewed by a Doctor.'}</p>
          {role === 'doctor' && !reviewCurrent && <button type="button" className="admin-button" disabled={!editable || dirty}
            onClick={async () => { if (await confirm(`Record your clinical review of saved revision ${data.revision}?`, { title: 'Doctor clinical review', actionLabel: 'Record review', destructive: false })) void run('review', `/${id}/review`, { expected_revision: data.revision }, 'Clinical review recorded.'); }} data-testid="button-doctor-review">
            {action.busy === 'review' ? 'Saving…' : `Mark revision ${data.revision} clinically reviewed`}</button>}
          {role === 'doctor' && !reviewCurrent && dirty && <p className="sch-meta">Save or discard your draft before reviewing.</p>}
          <div className="atr-controls">{['histamine', 'saline'].map((c) => <div key={c} className="atr-control" data-testid={`text-control-${c}`}>
            <span className="sch-eyebrow">{c === 'histamine' ? 'Histamine (positive control)' : 'Saline (negative control)'}</span>
            <span>Wheal {results[c]?.raw_wheal ? <>Unresolved: {results[c].raw_wheal} (not used for flags)</> : show(results[c]?.wheal)}</span><span>Erythema {show(results[c]?.erythema)}</span>
            <EntryProvenance proof={results.provenance?.controls?.[c]} /></div>)}</div>
          <table className="atr-table" data-testid="table-ranked"><thead><tr><th scope="col">#</th><th scope="col">Allergen</th><th scope="col">Wheal</th><th scope="col">Erythema</th><th scope="col">Rule</th></tr></thead>
            <tbody>{(results.ranked_rows || []).map((r, i) => <tr key={`${r.name}-${i}`} className={r.rule_match ? 'is-match' : ''} data-testid={`row-ranked-${i}`}>
              <td>{r.wheal == null ? '—' : i + 1}</td><td>{r.name}<EntryProvenance proof={results.provenance?.entries?.[results.rows.findIndex(saved => saved.name === r.name)]} /></td>
              <td>{show(r.wheal)}</td><td>{show(r.erythema)}</td>
              <td>{r.rule_match === true ? <span className="atr-match">Matches rule</span> : r.rule_match === false ? <span className="sch-meta">No</span> : <span className="sch-meta">Not calculated</span>}</td>
            </tr>)}</tbody></table>
          {(results.ranked_rows || []).every((r) => r.rule_match == null) && results.ranked_rows?.length > 0 && <p className="sch-meta">Rule matches are not calculated without a valid Histamine Wheal.</p>}
          {data.history.length > 0 && <details className="atr-evidence"><summary>Revision history ({data.history.length})</summary>
            <ol>{data.history.map((h) => <li key={h.revision}>Revision {h.revision} — {ROLE[h.actor_role] || h.actor_role}, {fmt(h.recorded_at)}</li>)}</ol></details>}
        </>}
      </section>

       <section id="atr-entry-form" className="mrw-card atr-entry" aria-labelledby="atr-ent-h">
        <p className="sch-eyebrow">{dirty ? 'Unsaved draft' : 'Draft matches saved results'}</p>
        <h2 id="atr-ent-h">Enter results</h2>
         {draft.template && <>
           <label className="sch-field">Saved language for clinical naming
             <select value={draft.template.language_id} disabled={!editable} onChange={(e) => chooseLanguage(e.target.value)}>
               {draft.template.languages.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
             </select>
           </label>
           <p className="sch-note">Saved multilingual labels below are unchanged. Blank selected-language names stay blank. For blank/all-blank labels, repeated names, control names or names over {MAX_NAME} characters, explicitly enter a distinct clinical name within the existing limit for every item. No automatic translation, truncation or dropped rows is used. Measurements remain missing until entered or explicitly imported.</p>
         </>}
        {appt.status !== 'confirmed' && <p className="sch-note">You can prepare a draft. MR confirmation is required before uploading a report or saving results.</p>}
        <p className="sch-meta">Leave a value blank if it was not measured — blank is saved as missing, not zero. Up to {MAX_ROWS} entries, names up to {MAX_NAME} characters.</p>
        <p className="sch-meta">An unreadable or invalid Histamine Wheal may be saved as unresolved control text. No rule flags are calculated until a positive numeric Histamine is reviewed and saved.</p>
        <fieldset className="sch-fields" disabled={!editable}>
          <div className="atr-controls">{['histamine', 'saline'].map((c) => <div key={c} className="atr-control">
            <span className="sch-eyebrow">{c === 'histamine' ? 'Histamine' : 'Saline'}</span>
            <div className="sch-row">
              <Measure id={`${c}-wheal`} label="Wheal" value={draft[c].wheal} error={errors[`${c}.wheal`]} onChange={(v) => setCtl(c, 'wheal', v)} />
              <Measure id={`${c}-erythema`} label="Erythema" value={draft[c].erythema} error={errors[`${c}.erythema`]} onChange={(v) => setCtl(c, 'erythema', v)} />
            </div></div>)}</div>
          {draft.rows.length === 0 ? <div className="sch-empty"><p><strong>No allergen rows.</strong></p><p>Add rows manually or import suggestions from a report.</p></div>
            : <ol className="atr-rows">{draft.rows.map((r, i) => <li key={r.key} className="atr-row" data-testid={`row-entry-${i}`}>
              {draft.template && <div className="atr-row__src"><strong>Template item {i + 1}</strong><TemplateLabels template={draft.template} itemId={r.template_item_id} /></div>}
              <label className="sch-field">{draft.template ? 'Reviewed clinical allergen name' : 'Allergen'}
                <input value={r.name} aria-invalid={errors[`${r.key}.name`] ? 'true' : undefined} onChange={(e) => setRow(r.key, 'name', e.target.value)} data-testid={`input-row-name-${i}`} />
                {errors[`${r.key}.name`] && <small>{errors[`${r.key}.name`]}</small>}</label>
              <Measure id={`row-wheal-${i}`} label="Wheal" value={r.wheal} error={errors[`${r.key}.wheal`]} onChange={(v) => setRow(r.key, 'wheal', v)} />
              <Measure id={`row-erythema-${i}`} label="Erythema" value={r.erythema} error={errors[`${r.key}.erythema`]} onChange={(v) => setRow(r.key, 'erythema', v)} />
              {!draft.template && <button type="button" className="sch-icon" aria-label={`Remove ${r.name || `row ${i + 1}`}`} onClick={() => { setDraft((d) => ({ ...d, rows: d.rows.filter((x) => x.key !== r.key) })); setReviewed(false); }} data-testid={`button-remove-row-${i}`}><Trash2 size={15} aria-hidden="true" /></button>}
              {r.source_page != null && <small className="atr-src atr-row__src">From report page {r.source_page}, row {r.source_row ?? '?'}</small>}
            </li>)}</ol>}
          {errors.rows && <p className="sch-error">{errors.rows}</p>}
          {!draft.template && <button type="button" className="admin-button admin-button--secondary sch-small" disabled={draft.rows.length >= MAX_ROWS} onClick={() => { setDraft((d) => ({ ...d, rows: [...d.rows, blankRow()] })); setReviewed(false); }} data-testid="button-add-row"><Plus size={14} aria-hidden="true" /> Add allergen row</button>}
          <label className="atr-check"><input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} data-testid="checkbox-reviewed" />
            I have reviewed every entered value and checked any extracted suggestions against their source report.</label>
        </fieldset>
        {save.ok && <p className="sch-ok" role="status">{save.ok}</p>}
        {save.error && <div className="sch-error" role="alert"><p>{save.error}</p>
          {save.ambiguous && <p>The save may have completed. Retry sends the identical request, or reload to check.</p>}</div>}
        <div className="sch-actions">
          <button type="button" className="admin-button" disabled={!editable || appt.status !== 'confirmed' || invalid || !reviewed || (!dirty && !!results)} onClick={() => saveResults(false)} data-testid="button-save-results">
            {save.busy ? 'Saving…' : 'Save reviewed results'}</button>
          {save.ambiguous && <button type="button" className="admin-button admin-button--secondary" disabled={!live || save.busy} onClick={() => saveResults(true)} data-testid="button-retry-save">Retry identical save</button>}
          {dirty && <button type="button" className="admin-button admin-button--secondary" disabled={!editable} onClick={discardDraft} data-testid="button-discard-draft">Discard draft</button>}
        </div>
        {!reviewed && dirty && <p className="sch-meta">Tick the review checkbox to enable saving.</p>}
      </section></>}
    </div>}
  </div>;
}
