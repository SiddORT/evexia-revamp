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
  MAX_ROWS, applyProposals, associateEvidence, blankRow, buildPayload, draftFromResults, draftFromTemplate, emptyDraft, isAmbiguous, sameDraft, uploadError, validateDraft, resultAdoption, completeResultTemplate,
} from './allergyResults.js';
import './scheduling.css';
import './allergyResults.css';
import AllergySourceViewer from './AllergySourceViewer.jsx';
import AllergyTemplateSelector, { TemplateLabels, validEntryTemplate } from './AllergyTemplateSelector.jsx';
import AllergyEvidenceAssociation from './AllergyEvidenceAssociation.jsx';
import AllergyFindings from './AllergyFindings.jsx';
import { isAppointmentNavigation } from './allergyRoutes.js';

const fmt = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST' : '—'; };
const ROLE = { doctor: 'Doctor', mr: 'MR' };
const show = (v) => (v == null || v === '' ? <span className="atr-missing">Missing</span> : v);
const validDetail = (d, id) => !!d && validRecord(d.appointment) && d.appointment.id === id && Number.isSafeInteger(d.revision) && Array.isArray(d.reports) && Array.isArray(d.history)
  && (!d.results?.template || (validEntryTemplate(d.results.template)
    && d.results.template.languages.some((l) => l.id === d.results.template.language_id)
    && Array.isArray(d.results.rows) && completeResultTemplate(d.results)));

function EntryProvenance({ proof }) {
  if (!proof || proof.kind === 'manual') return <small className="atr-src">Manual participant-reviewed entry</small>;
  return <details className="atr-src"><summary>Participant-reviewed/corrected {proof.method === 'ocr' ? 'OCR' : 'text'} suggestion · page {proof.page}, row {proof.row}</summary>
    <p>Original source text: {proof.raw_text}</p></details>;
}

function Measure({ id, label, context, value, error, onChange, disabled }) {
  return <label className="sch-field atr-measure">{label}
    <input inputMode="decimal" value={value} disabled={disabled} aria-label={context ? `${label} · ${context}` : undefined} aria-invalid={error ? 'true' : undefined} aria-describedby={error ? `atr-error-${id}` : undefined} placeholder="Missing"
      onChange={(e) => onChange(e.target.value)} data-testid={`input-${id}`} />
    {error && <small id={`atr-error-${id}`}>{error}</small>}
  </label>;
}

function EntryDetails({ attention, summary, children }) {
  const host = useRef(null);
  useEffect(() => { if (attention && host.current) host.current.open = true; }, [attention]);
  // Resolving the last error must not collapse the currently focused input.
  return <details ref={host} className="atr-evidence"><summary>{summary}</summary>{children}</details>;
}

export default function AllergyTestDetails({ role, id, view = 'appointment' }) {
  return <ParticipantDetails key={`${role}:${id}`} role={role} id={id} view={view} />;
}

function ParticipantDetails({ role, id, view }) {
  const session = useSyncExternalStore(subscribeSession, getSession, getSession);
  const [, navigate] = useLocation();
  const confirm = usePlatformConfirm();
  const owner = useRef(session.user?.id);
  const participantIdentity = useRef(role === 'doctor' ? session.user?.doctor_id : session.user?.mr_id);
  const sameActor = session.user?.id === owner.current && session.user?.identity_kind === role
    && (role === 'doctor' ? session.user?.doctor_id : session.user?.mr_id) === participantIdentity.current;
  const live = sameActor && session.status === 'authenticated';
  const base = `/${role}/allergy-tests`;
  const appointmentPath = `${base}/${id}`;
  const entering = view === 'results';
  const reviewing = view === 'results/review';
  const entryView = entering || reviewing;
  const heading = useRef(null);
  const workHeading = useRef(null);
  const reportHeading = useRef(null);
  const savedNotice = useRef(null);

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
  const [entryPath, setEntryPath] = useState(null);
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
  useEffect(() => { heading.current?.focus(); }, [view]);
  useEffect(() => { if (entryPath) (entryPath === 'upload' ? reportHeading : workHeading).current?.focus(); }, [entryPath]);
  useEffect(() => { if (save.ok && !dirty) savedNotice.current?.focus(); }, [save.ok, dirty]);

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
        setSave({ busy: false, error: '', ambiguous: null, ok: frozen ? `Revision ${d.revision} saved; the pending save is now confirmed.` : '' });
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
    || templateLoad.busy || mappingBusy || Object.values(picked).some(Boolean) || Object.values(targets).some(Boolean);
  useEffect(() => {
    if (!guarded) return undefined;
    const before = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', before);
    const off = setNavigationGuard((request) => {
      // All recognized views of this appointment keep this exact state owner.
      // This also covers browser Back/Forward, whose request carries its target.
      if (isAppointmentNavigation(request.href, role, id)) return false;
      void confirm('Leave this Allergy Test? Unsaved result entries will be discarded.').then((ok) => { if (ok) { off(); continueNavigation(request, navigate); } });
      return true;
    });
    return () => { window.removeEventListener('beforeunload', before); off(); };
  }, [guarded, confirm, navigate, role, id]);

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
      setPicked({}); setTargets({});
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

  async function associateControl(key, control, returnFocus) {
    if (!live || inflight.current || !draft.template || save.ambiguous) return;
    inflight.current = true; setMappingBusy(true);
    const g = gen.current;
    const row = draft.rows.find((r) => r.key === key);
    try {
      if (!row || !await confirm(control
        ? `Use this template item as the shared ${control === 'histamine' ? 'Histamine' : 'Saline'} control? Its existing measurements and source reference, if any, will replace that shared control. No duplicate allergen measurements will be kept. Suggestion selections and mappings will be cleared.`
        : 'Treat this item as an allergen instead? Its measurements start missing; the shared control is kept. Suggestion selections and mappings will be cleared.', { title: 'Associate template item', actionLabel: 'Use association', destructive: false })) return;
      if (g !== gen.current || getSession().status !== 'authenticated' || getSession().user?.id !== owner.current) return;
      setDraft((d) => ({
        ...d,
        ...(control && !row.control && (row.wheal || row.erythema || row.source_report_id) ? { [control]: {
          wheal: row.wheal, erythema: row.erythema, source_report_id: row.source_report_id, source_page: row.source_page, source_row: row.source_row,
        } } : {}),
        rows: d.rows.map((r) => r.key === key ? { ...r, control: control || null, wheal: '', erythema: '', source_report_id: null, source_page: null, source_row: null } : r),
      }));
      setReviewed(false); setPicked({}); setTargets({});
    } finally { inflight.current = false; setMappingBusy(false); returnFocus?.focus(); }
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

  const setCtl = (c, f, v) => { setDraft((d) => ({ ...d, [c]: { ...d[c], [f]: v } })); setReviewed(false); setSave((s) => ({ ...s, ok: '' })); };
  const setRow = (key, f, v) => { setDraft((d) => ({ ...d, rows: d.rows.map((r) => (r.key === key ? { ...r, [f]: v } : r)) })); setReviewed(false); setSave((s) => ({ ...s, ok: '' })); };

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
        <Link href={view === 'appointment' ? base : appointmentPath} className="atr-back" data-testid="link-back-schedules"><ArrowLeft size={15} aria-hidden="true" /> {view !== 'appointment' ? 'Back to appointment' : role === 'doctor' ? 'Schedule Allergy Test' : 'Allergy Tests Schedules'}</Link>
        <h1 ref={heading} tabIndex={-1}>{view === 'appointment' ? 'Allergy Test details' : view === 'insights' ? 'Saved result insights' : reviewing ? 'Review and save results' : 'Record results'}</h1>
        {view === 'appointment' && <p>Saved appointment and result status. All times IST.</p>}
      </div>
      <button type="button" className="admin-button admin-button--secondary sch-refresh" disabled={!live || state.loading || save.busy || upload.busy || !!action.busy || templateLoad.busy || mappingBusy} onClick={reloadSaved} data-testid="button-reload-detail">
        <RefreshCw size={15} aria-hidden="true" /> {state.loading ? 'Loading…' : 'Reload'}</button>
    </div>
    {!live && <p className="sch-note" role="status">Session is being verified. Your draft is kept; actions are paused.</p>}
    {state.error && <div className="sch-error" role="alert"><p>{state.error}</p>
      <button type="button" className="admin-button admin-button--secondary" disabled={!live || state.loading || templateLoad.busy || mappingBusy || save.busy || upload.busy || !!action.busy} onClick={data ? reloadSaved : load} data-testid="button-retry-detail">Retry</button></div>}
    {!data && state.loading && <ul className="sch-skel" aria-hidden="true"><li /><li /><li /></ul>}

    {data && <div className="atr-layout" data-view={view} inert={!live ? true : undefined}>
      <section hidden={view !== 'appointment'} className="mrw-card atr-appt" aria-labelledby="atr-appt-h">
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
        {data.results_available !== false && <div className="atr-summary">
          <h3>{results ? `Saved results · revision ${data.revision}` : 'Record this appointment’s results'}</h3>
          <p className="sch-meta">{results
            ? `Participant-reviewed entry saved ${fmt(results.recorded_at)}. ${reviewCurrent ? `Doctor clinically reviewed revision ${data.revision}.` : 'Current revision is not clinically reviewed by the Doctor.'}`
            : 'Enter measurements manually or parse a completed PDF, then review and save.'}</p>
          {dirty && <p className="sch-note">An unsaved draft is kept in this appointment workspace. {results ? `Insights still reflect saved revision ${data.revision} only.` : 'Insights remain unavailable until results are saved.'}</p>}
          <div className="sch-actions">
            <Link href={`${appointmentPath}/results`} className="admin-button" data-testid="button-record-results">{results ? 'Edit results' : 'Record results'}</Link>
            {results ? <Link href={`${appointmentPath}/insights`} className="admin-button admin-button--secondary" data-testid="button-get-insights">Get insights</Link>
              : <p className="sch-meta">Insights become available after results are saved.</p>}
          </div>
          {guarded && <p className="sch-meta">Work is retained while moving between this appointment’s views. Leaving the appointment or reloading may discard unsaved work.</p>}
        </div>}
      </section>

      {data.results_available === false ? <section className="mrw-card sch-note" role="status" data-testid="results-capability-unavailable">
        Reports, Conducted recording and result entry have not been activated on this database. Saved appointment details and MR confirmation remain available. No empty result history is being inferred.
       </section> : <>
       {entryView && <nav aria-label="Result recording progress"><ol className="atr-journey">
         <li><Link href={`${appointmentPath}/results`} aria-current={entering ? 'step' : undefined}>Enter results</Link></li>
         <li><Link href={`${appointmentPath}/results/review`} aria-current={reviewing ? 'step' : undefined}>Review and save</Link></li>
         <li>{results ? <Link href={`${appointmentPath}/insights`}>Get insights · saved revision {data.revision}</Link> : <span>Get insights · save first</span>}</li>
       </ol></nav>}
       {save.ok && !dirty && <div ref={savedNotice} tabIndex={-1} className="atr-save-confirmation" role="status"><p>{save.ok} Participant review recorded. Doctor clinical review remains separate.</p>
         {view !== 'insights' && <Link href={`${appointmentPath}/insights`} className="admin-button" data-testid="button-saved-get-insights">Get insights</Link>}</div>}
       {save.error && <div className="sch-error" role="alert"><p>{save.error}</p>
         {save.ambiguous && <><p>The save may have completed. Retry sends the identical frozen request, or reload to check. Editing stays paused until the outcome is established.</p>
           <button type="button" className="admin-button admin-button--secondary" disabled={!live || save.busy} onClick={() => saveResults(true)} data-testid="button-retry-save">Retry identical save</button></>}</div>}
       {upload.error && <div className="sch-error" role="alert"><p>{upload.error}</p>
         {upload.ambiguous && <p>The upload may have been saved. Retry the same file and request in Parse PDF, or reload to check.</p>}</div>}
       {entryView && entryPath !== 'upload' && upload.file && <p className="sch-note">A selected PDF has no acknowledged upload outcome. Open Parse PDF to resolve it; the file and retry reference are kept.</p>}
       <section hidden={!entering} className="mrw-card atr-template" aria-labelledby="atr-template-h">
         <h2 id="atr-template-h">Enter results</h2>
         <div className="atr-choices" role="group" aria-label="Result entry choices">
           <button type="button" className="admin-button admin-button--secondary" aria-pressed={entryPath === 'manual'} disabled={!editable} onClick={() => setEntryPath('manual')} data-testid="button-entry-manual">Enter manually</button>
           <button type="button" className="admin-button admin-button--secondary" aria-pressed={entryPath === 'upload'} disabled={!editable} onClick={() => setEntryPath('upload')} data-testid="button-entry-upload">Parse PDF</button>
         </div>
         <AllergyTemplateSelector appointmentId={id} live={live && entering} disabled={!editable} selected={draft.template} onChoose={chooseTemplate} />
         {templateLoad.busy && <p role="status">Preparing selected saved version… Your current form is kept until it is ready.</p>}
         {templateLoad.error && <div className="sch-error" role="alert"><p>{templateLoad.error}</p>
           <button type="button" className="admin-button admin-button--secondary" disabled={!editable} onClick={() => chooseTemplate(templateLoad.choice)}>Retry selected template</button></div>}
       </section>
       <section hidden={!(entering && entryPath === 'upload') && !reviewing && view !== 'insights'} id="atr-report-entry" className="mrw-card atr-reports" aria-labelledby="atr-rep-h">
        <details open={entering} className="atr-evidence">
        <summary id="atr-rep-h" ref={reportHeading}>{entering ? 'Upload, inspect and import suggestions' : `Original PDFs and source evidence (${data.reports.length})`}</summary>
        {entering && <><p className="sch-meta">Private local parsing · PDF up to 10 MiB / 12 pages · suggestions require review.</p>
        {appt.status !== 'confirmed' && <p className="sch-note">MR confirmation is required before upload or result saving. Return to the appointment to check its status.</p>}
        <div className="atr-upload">
           <input ref={fileInput} type="file" aria-label="Select completed template or report PDF" accept="application/pdf,.pdf" disabled={!editable || appt.status !== 'confirmed'} onChange={(e) => { if (e.target.files?.[0]) void chooseFile(e.target.files[0]); }} data-testid="input-report-file" />
           <button type="button" className="admin-button" disabled={!editable || appt.status !== 'confirmed' || !upload.file || !!uploadError(upload.file)} onClick={sendUpload} data-testid="button-upload-report">
             <Upload size={14} aria-hidden="true" /> {upload.busy ? 'Uploading and reading…' : upload.requestId ? 'Retry same upload' : 'Upload completed PDF and scan'}</button>
        </div>
         {upload.file && <p className="sch-note">Selected PDF: {upload.file.name} · upload not yet acknowledged.</p>}
        </>}
        {data.reports.length === 0 ? <div className="sch-empty"><p><strong>No original PDFs saved.</strong></p><p>Manual entry is available.</p></div>
          : <ol className="atr-report-list">{data.reports.map((rep, reportIndex) => <li key={rep.id} className={`atr-report atr-report--${rep.state}`} data-testid={`card-report-${rep.id}`}>
            <div className="atr-report__head"><FileText size={16} aria-hidden="true" />
              <span><strong>Report {reportIndex + 1}</strong> <span className={`atr-state atr-state--${rep.state}`}>{rep.state === 'ready' ? 'Original saved' : rep.state}</span></span>
              <span className="atr-report__btns">
                <button type="button" className="admin-button admin-button--secondary sch-small" disabled={!live || source.busy || rep.state !== 'ready'} onClick={() => openSource(rep.id, false)} data-testid={`button-view-report-${rep.id}`}>View</button>
                <button type="button" className="admin-button admin-button--secondary sch-small" disabled={!live || source.busy || rep.state !== 'ready'} onClick={() => openSource(rep.id, true)} data-testid={`button-download-report-${rep.id}`}><Download size={13} aria-hidden="true" /> Download</button>
              </span></div>
            {rep.message && (rep.state !== 'ready' ? <p className="sch-meta">{rep.message}</p>
              : <details className="atr-evidence"><summary>Report details</summary><p>{rep.message}</p><p>{rep.extraction?.message}</p></details>)}
            {rep.state === 'processing' && <>
              <p className="sch-meta">Processing may still be running. An unfinished attempt can be closed safely after three minutes.</p>
              <button type="button" className="admin-button admin-button--secondary" disabled={!live || !!action.busy}
                onClick={() => run('reconcile-report', `/${id}/reports/${rep.id}/reconcile`, {}, 'Report status checked.')}
                data-testid={`button-reconcile-report-${rep.id}`}>Check processing outcome</button>
            </>}
            {rep.extraction && <div hidden={!entering} className="atr-extract">
              {rep.extraction.pages > 0 && <p className="sch-meta">{rep.extraction.pages} pages parsed</p>}
              {rep.extraction.proposals?.length > 0 && <AllergyFindings proposals={rep.extraction.proposals} />}
              {rep.extraction.state === 'manual_required' || !rep.extraction.proposals?.length
                ? <p className="sch-note">Values could not be read confidently. Enter them manually from the original report.</p>
                : <>
                  <details className="atr-evidence"><summary>Map and import suggestions ({rep.extraction.proposals.length})</summary>
                   <div className="atr-table-scroll" role="region" aria-label="Parsed suggestions and explicit destinations" tabIndex={0}><table className="atr-table atr-table--prop"><thead><tr><th scope="col"><span className="atr-sr">Select</span></th><th scope="col">Name / destination</th><th scope="col">Wheal</th><th scope="col">Erythema</th><th scope="col">Source</th></tr></thead>
                    <tbody>{rep.extraction.proposals.map((p, i) => { const k = `${rep.id}:${i}`; return <tr key={k}>
                      <td><input type="checkbox" checked={!!picked[k]} disabled={!editable} onChange={(e) => setPicked((s) => ({ ...s, [k]: e.target.checked }))} aria-label={`Select suggestion ${p.name}`} data-testid={`checkbox-proposal-${i}`} /></td>
                       <td>{p.name}{p.uncertain && <small className="atr-unc">uncertain — check source</small>}
                         {p.wheal == null && p.erythema == null && <small className="atr-unc">No readable measurements. Enter manually from source; do not import an empty template as results.</small>}
                         {draft.template && <label className="sch-field">Reviewed destination
                           <select value={targets[k] || ''} disabled={!editable} aria-label={`Destination for suggestion ${i + 1} in report ${rep.id.slice(0, 8)}`} onChange={(e) => setTargets((s) => ({ ...s, [k]: e.target.value }))}>
                             <option value="">Unmatched — choose manually</option>
                             <option value="control:histamine">Histamine control</option><option value="control:saline">Saline control</option>
                             {draft.rows.filter((r) => !r.control).map((r, index) => <option key={r.key} value={r.key}>{index + 1}. {r.name || 'Name unresolved'}</option>)}
                           </select>
                         </label>}
                         {draft.template && targets[k] && rep.extraction.proposals.some((_, j) => j !== i && picked[`${rep.id}:${j}`] && targets[`${rep.id}:${j}`] === targets[k])
                           && <small className="atr-unc">Duplicate selected destination — resolve before import.</small>}
                       </td>
                      <td>{show(p.wheal)}</td><td>{show(p.erythema)}</td>
                      <td><small>Page {p.source_page ?? '?'}, row {p.source_row ?? '?'} · {p.method}</small><code className="atr-raw">{p.raw_text}</code></td>
                    </tr>; })}</tbody></table></div>
                  <button type="button" className="admin-button admin-button--secondary" disabled={!editable || !rep.extraction.proposals.some((_, i) => picked[`${rep.id}:${i}`])} onClick={() => applySelected(rep)} data-testid={`button-apply-proposals-${rep.id}`}>Import selected into draft</button>
                  </details>
                </>}
              {rep.extraction.evidence?.length > 0 && <details className="atr-evidence"><summary>Source lines and manual association ({rep.extraction.evidence.length})</summary>
                <AllergyEvidenceAssociation report={rep} rows={draft.rows} disabled={!editable} onAssociate={attachEvidence} />
                <ol>{rep.extraction.evidence.map((ev, i) => <li key={i}><small>Page {ev.page}, row {ev.row} · {ev.method}</small> <code className="atr-raw">{ev.text}</code></li>)}</ol></details>}
            </div>}
          </li>)}</ol>}
        {source.error && <div className="sch-error" role="alert"><p>{source.error}</p></div>}
        {action.error && <p className="sch-error" role="alert">{action.error}</p>}
        {action.ok && <p className="sch-ok" role="status">{action.ok}</p>}
        {source.url && <div className="atr-viewer">
          <div className="atr-viewer__bar"><span>Original report</span><button type="button" className="admin-button admin-button--secondary sch-small" onClick={closeSource} data-testid="button-close-viewer">Close viewer</button></div>
          <AllergySourceViewer blob={source.blob} />
        </div>}
        {entering && <div className="sch-actions"><Link href={`${appointmentPath}/results/review`} className="admin-button" data-testid="button-review-pdf-draft">Review and correct draft</Link>
          <button type="button" className="admin-button admin-button--secondary" onClick={() => setEntryPath('manual')} data-testid="button-pdf-manual-fallback">Enter manually instead</button></div>}
        </details>
      </section>

      <section hidden={view !== 'insights'} className="mrw-card atr-results" aria-labelledby="atr-res-h">
        <p className="sch-eyebrow">{results ? `Saved results · revision ${data.revision}` : 'No saved results'}</p>
        <h2 id="atr-res-h">Insights from saved measurements</h2>
        {results && <p className="sch-meta">Showing loaded saved revision {data.revision} for this appointment only. Reload to check for newer saved results; this never saves your draft.</p>}
        {dirty && results && <p className="sch-note" role="status">Unsaved edits are not included. These insights reflect only saved revision {data.revision}, not your current draft.</p>}
        {!results ? <div className="sch-empty"><p><strong>Insights are unavailable until results are saved.</strong></p>
          <Link href={`${appointmentPath}/results`} className="admin-button">Record results</Link></div> : <>
          <Link href={`${appointmentPath}/results`} className="admin-button admin-button--secondary">Edit results</Link>
          <AllergyFindings results={results} revision={data.revision} />
          <p className="sch-meta" data-testid="text-provenance">Entered and reviewed by {ROLE[results.reviewed_by_role] || 'participant'} on {fmt(results.recorded_at)}{results.provenance ? ` · ${typeof results.provenance === 'string' ? results.provenance : 'source recorded'}` : ''}.</p>
          {results.template && <details className="atr-evidence"><summary>Saved template: {results.template.name} · version {results.template.version}</summary>
            <p>Retained labels and item associations from this result revision, not today’s library. Clinical names below were explicitly participant-reviewed.</p>
            <ol>{results.template.items.map((item) => <li key={item.id}><strong>{results.template.controls?.[item.id] || results.rows.find((r) => r.template_item_id === item.id)?.name}</strong><TemplateLabels template={results.template} itemId={item.id} /></li>)}</ol>
          </details>}
          <p className={reviewCurrent ? 'sch-ok' : 'sch-note'} data-testid="status-doctor-review">
            {reviewCurrent ? `Clinically reviewed by Doctor on ${fmt(data.doctor_review.recorded_at)} for revision ${data.revision}.`
              : data.doctor_review ? `Doctor review applied to revision ${data.doctor_review.revision}; this revision is not clinically reviewed.` : 'Not clinically reviewed by a Doctor.'}</p>
          {role === 'doctor' && !reviewCurrent && <button type="button" className="admin-button" disabled={!editable || dirty}
            onClick={async () => { if (await confirm(`Record your clinical review of saved revision ${data.revision}?`, { title: 'Doctor clinical review', actionLabel: 'Record review', destructive: false })) void run('review', `/${id}/review`, { expected_revision: data.revision }, 'Clinical review recorded.'); }} data-testid="button-doctor-review">
            {action.busy === 'review' ? 'Saving…' : `Mark revision ${data.revision} clinically reviewed`}</button>}
          {role === 'doctor' && !reviewCurrent && dirty && <p className="sch-meta">Save or discard your draft before reviewing.</p>}
          {action.ok && <p className="sch-ok" role="status">{action.ok}</p>}
          {action.error && <p className="sch-error" role="alert">{action.error}</p>}
          <div className="atr-controls">{['histamine', 'saline'].map((c) => <div key={c} className="atr-control" data-testid={`text-control-${c}`}>
            <span className="sch-eyebrow">{c === 'histamine' ? 'Histamine (positive control)' : 'Saline (negative control)'}</span>
            <span>Wheal {results[c]?.raw_wheal ? <>Unresolved: {results[c].raw_wheal} (not used for flags)</> : show(results[c]?.wheal)}</span><span>Erythema {show(results[c]?.erythema)}</span>
            <EntryProvenance proof={results.provenance?.controls?.[c]} /></div>)}</div>
          <details className="atr-evidence"><summary>Entry sources and saved rankings</summary>
          <div className="atr-table-scroll" role="region" aria-label={`Saved revision ${data.revision} Wheal rankings`} tabIndex={0}><table className="atr-table" data-testid="table-ranked"><thead><tr><th scope="col">#</th><th scope="col">Allergen</th><th scope="col">Wheal</th><th scope="col">Erythema</th><th scope="col">Rule</th></tr></thead>
            <tbody>{(results.ranked_rows || []).map((r, i) => <tr key={`${r.name}-${i}`} className={r.rule_match ? 'is-match' : ''} data-testid={`row-ranked-${i}`}>
              <td>{r.wheal == null ? '—' : i + 1}</td><td>{r.name}<EntryProvenance proof={results.provenance?.entries?.[results.rows.findIndex(saved => saved.name === r.name)]} /></td>
              <td>{show(r.wheal)}</td><td>{show(r.erythema)}</td>
              <td>{r.rule_match === true ? <span className="atr-match">Matches rule</span> : r.rule_match === false ? <span className="sch-meta">No</span> : <span className="sch-meta">Not calculated</span>}</td>
            </tr>)}</tbody></table></div>
          </details>
          {!results.ranked_rows?.length && <p className="sch-note">No allergen measurements were included in this saved revision. Controls are shown separately; no allergen ranking or interpretation is inferred.</p>}
          {data.history.length > 0 && <details className="atr-evidence"><summary>Revision history ({data.history.length})</summary>
            <ol>{data.history.map((h) => <li key={h.revision}>Revision {h.revision} — {ROLE[h.actor_role] || h.actor_role}, {fmt(h.recorded_at)}</li>)}</ol></details>}
        </>}
      </section>

       <section hidden={!reviewing && !(entering && (entryPath || draft.template))} id="atr-entry-form" className="mrw-card atr-entry" aria-labelledby="atr-ent-h">
        <p className="sch-eyebrow">{dirty ? 'Unsaved draft' : results ? `Draft matches saved revision ${data.revision}` : 'Unsaved result form'}</p>
        <h2 id="atr-ent-h" ref={workHeading} tabIndex={-1}>{reviewing ? 'Review measurements' : 'Measurements'}</h2>
        {reviewing && <p className="sch-note">Check and correct every name, control and measurement below. Saving records participant review only, not Doctor clinical review.</p>}
        {reviewing && upload.file && <p className="sch-note">A selected PDF is still {upload.ambiguous ? 'awaiting an established upload outcome' : 'not acknowledged as uploaded'}. Saving measurements does not upload it. Return to Parse PDF to resolve it; the selected file and retry reference are kept.</p>}
        {reviewing && Object.values(picked).some(Boolean) && <p className="sch-note">Selected PDF suggestions have not been imported. They are not included in this draft. Return to Parse PDF to import them explicitly if needed.</p>}
        {appt.status !== 'confirmed' && <p className="sch-note">You can prepare a draft. MR confirmation is required before uploading a report or saving results.</p>}
        <fieldset className="sch-fields" disabled={!editable}>
          <legend className="atr-sr">Result measurements and participant review</legend>
          <div className="atr-controls">{['histamine', 'saline'].map((c) => <div key={c} className="atr-control">
              <Measure id={`${c}-wheal`} label={`${c === 'histamine' ? 'Histamine' : 'Saline'} Wheal`} value={draft[c].wheal} error={errors[`${c}.wheal`]} onChange={(v) => setCtl(c, 'wheal', v)} />
            </div>)}</div>
          <EntryDetails attention={!!(errors['histamine.erythema'] || errors['saline.erythema'])} summary={`Control Erythema (optional)${(draft.histamine.erythema || draft.saline.erythema) ? ' · values retained' : ''}`}>
            <div className="atr-controls">{['histamine', 'saline'].map((c) => <Measure key={c} id={`${c}-erythema`} label={`${c === 'histamine' ? 'Histamine' : 'Saline'} Erythema`} value={draft[c].erythema} error={errors[`${c}.erythema`]} onChange={(v) => setCtl(c, 'erythema', v)} />)}</div>
          </EntryDetails>
          {draft.template && <><h3>{draft.template.name}</h3>
            {draft.template.heading && <p className="sch-meta">{draft.template.heading}</p>}
            <details className="atr-evidence"><summary>Naming language</summary><label className="sch-field">Saved language
              <select value={draft.template.language_id} onChange={(e) => chooseLanguage(e.target.value)}>
                {draft.template.languages.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select></label></details></>}
          {draft.rows.length === 0 ? <div className="sch-empty"><p><strong>No allergen rows.</strong></p><p>Add rows manually or import suggestions from a report.</p></div>
            : <ol className="atr-rows">{draft.rows.map((r, i) => <li key={r.key} className="atr-row" data-testid={`row-entry-${i}`}>
              <div className="atr-row__name">
              {draft.template && <TemplateLabels template={draft.template} itemId={r.template_item_id} />}
              {draft.template && <EntryDetails attention={!!errors[`${r.key}.name`]} summary="Correct name / associate control">
                <label className="sch-field">Item {i + 1} represents
                  <select value={r.control || ''} aria-invalid={errors[`${r.key}.name`] ? 'true' : undefined} aria-describedby={errors[`${r.key}.name`] ? `atr-error-name-${r.key}` : undefined}
                    onChange={(e) => associateControl(r.key, e.target.value, e.currentTarget.closest('details')?.querySelector('summary'))}>
                    <option value="">Allergen</option><option value="histamine">Shared Histamine control</option><option value="saline">Shared Saline control</option>
                  </select></label>
                {!r.control && <label className="sch-field">Allergen name
                  <input value={r.name} aria-invalid={errors[`${r.key}.name`] ? 'true' : undefined} aria-describedby={errors[`${r.key}.name`] ? `atr-error-name-${r.key}` : undefined} onChange={(e) => setRow(r.key, 'name', e.target.value)} data-testid={`input-row-name-${i}`} /></label>}
              </EntryDetails>}
              {!draft.template && <label className="sch-field">Allergen
                <input value={r.name} aria-invalid={errors[`${r.key}.name`] ? 'true' : undefined} aria-describedby={errors[`${r.key}.name`] ? `atr-error-name-${r.key}` : undefined} onChange={(e) => setRow(r.key, 'name', e.target.value)} data-testid={`input-row-name-${i}`} />
              </label>}
              {draft.template && !r.control && r.name && <strong className="atr-reviewed-name">{r.name}</strong>}
              {errors[`${r.key}.name`] && <small className="sch-error" id={`atr-error-name-${r.key}`}>{errors[`${r.key}.name`]}</small>}
              </div>
              {r.control ? <p className="sch-meta atr-row__shared">Uses {r.control === 'histamine' ? 'Histamine' : 'Saline'} controls above.</p> : <>
              <Measure id={`row-wheal-${i}`} label="Wheal" context={r.name || `item ${i + 1}`} value={r.wheal} error={errors[`${r.key}.wheal`]} onChange={(v) => setRow(r.key, 'wheal', v)} />
              <Measure id={`row-erythema-${i}`} label="Erythema" context={r.name || `item ${i + 1}`} value={r.erythema} error={errors[`${r.key}.erythema`]} onChange={(v) => setRow(r.key, 'erythema', v)} />
              </>}
              {!draft.template && <button type="button" className="sch-icon" aria-label={`Remove ${r.name || `row ${i + 1}`}`} onClick={() => { setDraft((d) => ({ ...d, rows: d.rows.filter((x) => x.key !== r.key) })); setReviewed(false); }} data-testid={`button-remove-row-${i}`}><Trash2 size={15} aria-hidden="true" /></button>}
              {r.source_page != null && <small className="atr-src atr-row__src">From report page {r.source_page}, row {r.source_row ?? '?'}</small>}
            </li>)}</ol>}
          {errors.rows && <p className="sch-error">{errors.rows}</p>}
          {!draft.template && <button type="button" className="admin-button admin-button--secondary sch-small" disabled={draft.rows.length >= MAX_ROWS} onClick={() => { setDraft((d) => ({ ...d, rows: [...d.rows, blankRow()] })); setReviewed(false); }} data-testid="button-add-row"><Plus size={14} aria-hidden="true" /> Add allergen row</button>}
          <label hidden={!reviewing} className="atr-check"><input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} data-testid="checkbox-reviewed" />
            I have reviewed every entered value and checked any extracted suggestions against their source report.</label>
        </fieldset>
        {!reviewing && <div className="sch-actions"><Link href={`${appointmentPath}/results/review`} className="admin-button" data-testid="button-review-manual-draft">Review and save</Link></div>}
        <div hidden={!reviewing} className="sch-actions">
          <button type="button" className="admin-button" disabled={!editable || appt.status !== 'confirmed' || invalid || !reviewed || (!dirty && !!results)} onClick={() => saveResults(false)} data-testid="button-save-results">
            {save.busy ? 'Saving…' : 'Save reviewed results'}</button>
          {dirty && <button type="button" className="admin-button admin-button--secondary" disabled={!editable} onClick={discardDraft} data-testid="button-discard-draft">Discard draft</button>}
        </div>
        {reviewing && invalid && <p className="sch-error" role="alert">Correct the labelled field errors before saving.</p>}
        {reviewing && <Link href={`${appointmentPath}/results`} className="atr-back">Back to entry choices · draft kept</Link>}
      </section></>}
    </div>}
  </div>;
}
