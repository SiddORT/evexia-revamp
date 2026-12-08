import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowLeft, CheckCircle2, Download, FileText, RefreshCw } from 'lucide-react';
import { allergyScheduleRequest, getSession, subscribeSession } from '../../auth/adminSession.js';
import { releaseDoctorDownload } from '../../services/doctorDownloads.js';
import { setNavigationGuard, continueNavigation } from '../../auth/navigationGuard.js';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import SavedScheduleDetails from './SavedScheduleDetails.jsx';
import { isElapsed, newRequestId, validRecord } from './schedulingUtils.js';
import {
  blankRow, buildPayload, draftFromResults, draftFromTemplate, emptyDraft, isAmbiguous, sameDraft, validateDraft, resultAdoption, completeResultTemplate,
} from './allergyResults.js';
import './scheduling.css';
import './allergyResults.css';
import AllergySourceViewer from './AllergySourceViewer.jsx';
import AllergyTemplateSelector, { validEntryTemplate } from './AllergyTemplateSelector.jsx';
import AllergyFindings from './AllergyFindings.jsx';
import AllergyMeasurementTable from './AllergyMeasurementTable.jsx';
import { isAppointmentNavigation } from './allergyRoutes.js';

const fmt = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST' : '—'; };
const ROLE = { doctor: 'Doctor', mr: 'MR' };
const validDetail = (d, id) => !!d && validRecord(d.appointment) && d.appointment.id === id && Number.isSafeInteger(d.revision) && Array.isArray(d.reports) && Array.isArray(d.history)
  && (!d.results?.template || (validEntryTemplate(d.results.template)
    && d.results.template.languages.some((l) => l.id === d.results.template.language_id)
    && Array.isArray(d.results.rows) && completeResultTemplate(d.results)));

function Measure({ id, label, context, value, error, onChange, disabled }) {
  return <label className="sch-field atr-measure">{label}
    <input id={`atr-input-${id}`} inputMode="decimal" value={value} disabled={disabled} aria-label={context ? `${label} · ${context}` : undefined} aria-invalid={error ? 'true' : undefined} aria-describedby={error ? `atr-error-${id}` : undefined} placeholder="Missing"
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
  const savedNotice = useRef(null);

  const [state, setState] = useState({ loading: true, error: '', data: null });
  const [draft, setDraft] = useState(emptyDraft);
  const [baseline, setBaseline] = useState(emptyDraft);
  const [reviewed, setReviewed] = useState(false);
  const [save, setSave] = useState({ busy: false, error: '', ambiguous: null, ok: '' });
  const [action, setAction] = useState({ busy: '', error: '', ok: '' });
  const [mappingBusy, setMappingBusy] = useState(false);
  const [templateLoad, setTemplateLoad] = useState({ busy: false, error: '', choice: null });
  const [source, setSource] = useState({ reportId: null, url: '', busy: false, error: '' });
  const gen = useRef(0);
  const ctrl = useRef(null);
  const inflight = useRef(false);
  const draftInit = useRef(null);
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
  useEffect(() => { if (save.ok && !dirty) savedNotice.current?.focus(); }, [save.ok, dirty]);

  const accept = useCallback((d, { resetDraft } = {}) => {
    setState({ loading: false, error: '', data: d });
    const adoption = resultAdoption(draftRef.current, baselineRef.current, draftInit.current, d.revision, resetDraft);
    if (adoption !== 'unchanged') {
      // Initialise once per saved revision; never clobber a dirty draft on refetch.
      if (adoption === 'replace') {
        const next = draftFromResults(d.results);
        draftRef.current = next;
        setBaseline(next);
        setDraft(next);
        setReviewed(false);
        draftInit.current = d.revision;
      } else {
        // Keep both draft and its original optimistic revision. A report or
        // Conducted response must not silently rebase old edits over newer work.
        setSave((s) => ({ ...s, error: 'Saved results changed while you were editing. Your draft is kept. Compare the saved results, then reload explicitly before editing again.' }));
        setReviewed(false);
      }
    }
    // Historical extraction stays in saved data; refreshes never import it.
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
        setSave({ busy: false, error: '', ambiguous: null, ok: frozen ? 'Results saved; the pending save is now confirmed.' : '' });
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
  const guarded = dirty || save.busy || !!save.ambiguous || templateLoad.busy || mappingBusy;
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
      setSave({ busy: false, error: '', ambiguous: null, ok: 'Results saved.' });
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
      if (dirty && !await confirm('Reload saved results? Your unsaved result draft will be replaced only after a successful reload. Saved original reports and history are kept.')) return;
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
      if (!sameDraft(currentDraft, emptyDraft())
          && !await confirm('Replace the current result form? All result rows and control values will be replaced with missing measurements. Saved original reports and history are kept. Nothing is saved until you review and save.', { title: 'Replace result form', actionLabel: 'Replace form' })) return;
      if (g !== gen.current || getSession().status !== 'authenticated' || getSession().user?.id !== owner.current) return;
      let next = emptyDraft();
      if (choice) {
        const c = new AbortController(); templateController.current = c;
        const t = await allergyScheduleRequest(`/${id}/templates/${choice.id}/versions/${choice.version}`, { signal: c.signal });
        if (c.signal.aborted || g !== gen.current || getSession().status !== 'authenticated' || getSession().user?.id !== owner.current) return;
        if (!validEntryTemplate(t) || t.id !== choice.id || t.version !== choice.version) throw new Error('The requested saved template could not be confirmed. Your current draft is unchanged.');
        next = draftFromTemplate(t);
      }
      setDraft(next); setReviewed(false);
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
      if (!await confirm('Use this saved language for clinical names? This replaces every clinical name, including your corrections, with that language’s exact saved labels. Missing names stay blank. Measurements and source associations are kept.', { title: 'Replace clinical names', actionLabel: 'Use saved labels' })) return;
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
        ? `Use this template item as the shared ${control === 'histamine' ? 'Histamine' : 'Saline'} control? Its existing measurements and source reference, if any, will replace that shared control. No duplicate allergen measurements will be kept.`
        : 'Treat this item as an allergen instead? Its measurements start missing; the shared control is kept.', { title: 'Associate template item', actionLabel: 'Use association', destructive: false })) return;
      if (g !== gen.current || getSession().status !== 'authenticated' || getSession().user?.id !== owner.current) return;
      setDraft((d) => ({
        ...d,
        ...(control && !row.control && (row.wheal || row.erythema || row.source_report_id) ? { [control]: {
          wheal: row.wheal, erythema: row.erythema, source_report_id: row.source_report_id, source_page: row.source_page, source_row: row.source_row,
          suggested: row.suggested,
        } } : {}),
        rows: d.rows.map((r) => r.key === key ? { ...r, control: control || null, wheal: '', erythema: '', source_report_id: null, source_page: null, source_row: null } : r),
      }));
      setReviewed(false);
    } finally { inflight.current = false; setMappingBusy(false); returnFocus?.focus(); }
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

  async function discardDraft() {
    if (!live || inflight.current || save.ambiguous) return;
    inflight.current = true; setMappingBusy(true);
    const g = gen.current;
    try {
      if (!await confirm('Discard your unsaved result draft and use the currently displayed saved results? Saved original reports and history are kept.')) return;
      if (g !== gen.current || getSession().status !== 'authenticated' || getSession().user?.id !== owner.current) return;
      accept(data, { resetDraft: true });
    } finally { inflight.current = false; setMappingBusy(false); }
  }

  const setCtl = (c, f, v) => { setDraft((d) => ({ ...d, [c]: { ...d[c], [f]: v } })); setReviewed(false); setSave((s) => ({ ...s, ok: '' })); };
  const setRow = (key, f, v) => { setDraft((d) => ({ ...d, rows: d.rows.map((r) => (r.key === key ? { ...r, [f]: v } : r)) })); setReviewed(false); setSave((s) => ({ ...s, ok: '' })); };

  if (!sameActor) return <div className="sch" data-testid="page-allergy-detail"><p className="sch-note" role="status">This page belongs to a different session. Return to schedules.</p>
    <Link href={base} className="admin-button" data-testid="link-back-schedules">Back to schedules</Link></div>;

  const appt = data?.appointment;
  const errors = validateDraft(draft);
  const invalid = Object.keys(errors).length > 0;
  const headerBusy = state.loading || save.busy || !!action.busy || templateLoad.busy || mappingBusy;
  const editable = live && !!data && data.results_available !== false && !save.ambiguous && !headerBusy;
  const results = data?.results;
  const canOpenInsights = live && !!data && data.results_available !== false && !!results && !headerBusy;

  return <div className="sch atr" data-testid="page-allergy-detail">
    <div className="mrw-head sch-head">
      <div>
        <Link href={view === 'appointment' ? base : appointmentPath} className="atr-back" data-testid="link-back-schedules"><ArrowLeft size={15} aria-hidden="true" /> {view !== 'appointment' ? 'Back to appointment' : role === 'doctor' ? 'Schedule Allergy Test' : 'Allergy Tests Schedules'}</Link>
        <h1 ref={heading} tabIndex={-1}>{view === 'appointment' ? 'Allergy Test details' : view === 'insights' ? 'Saved result insights' : reviewing ? 'Review and save results' : 'Record results'}</h1>
        {view === 'appointment' && <p>Saved appointment and result status. All times IST.</p>}
      </div>
      {view === 'appointment' ? (data && data.results_available !== false && <div className="sch-actions sch-head__actions">
        <button type="button" className="admin-button sch-refresh" disabled={!editable}
          onClick={() => { if (editable && !inflight.current) navigate(`${appointmentPath}/results`); }} data-testid="button-record-results">
          {results ? 'Edit results' : 'Record results'}</button>
        {results && <button type="button" className="admin-button admin-button--secondary sch-refresh" disabled={!canOpenInsights}
          onClick={() => { if (canOpenInsights && !inflight.current) navigate(`${appointmentPath}/insights`); }} data-testid="button-get-insights">
          Get insights</button>}
      </div>)
        : <button type="button" className="admin-button admin-button--secondary sch-refresh" disabled={!live || headerBusy} onClick={reloadSaved} data-testid="button-reload-detail">
          <RefreshCw size={15} aria-hidden="true" /> {state.loading ? 'Loading…' : 'Reload'}</button>}
    </div>
    {!live && <p className="sch-note" role="status">Session is being verified. Your draft is kept; actions are paused.</p>}
    {state.error && <div className="sch-error" role="alert"><p>{state.error}</p>
      <button type="button" className="admin-button admin-button--secondary" disabled={!live || state.loading || templateLoad.busy || mappingBusy || save.busy || !!action.busy} onClick={data ? reloadSaved : load} data-testid="button-retry-detail">Retry</button></div>}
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
            : <button type="button" className="admin-button" disabled={!live || !!action.busy || save.busy || !!save.ambiguous || templateLoad.busy || mappingBusy || state.loading} onClick={() => run('confirm', `/${id}/confirm`, { expected_version: appt.version }, 'Confirmation saved. Any notification is sent separately.')} data-testid="button-confirm-appointment">
              {action.busy === 'confirm' ? 'Confirming…' : 'Confirm schedule'}</button>)}
          {data.results_available !== false && appt.status === 'confirmed' && !data.conducted && <button type="button" className="admin-button" disabled={!editable}
            onClick={async () => { if (await confirm('Mark this Allergy Test as Conducted? This is recorded with your role and time.', { title: 'Mark test Conducted', actionLabel: 'Mark Conducted', destructive: false })) void run('conducted', `/${id}/conducted`, { expected_version: appt.version }, 'Marked Conducted.'); }} data-testid="button-mark-conducted">
            {action.busy === 'conducted' ? 'Saving…' : 'Mark Conducted'}</button>}
        </div>
        {action.ok && <p className="sch-ok" role="status">{action.ok}</p>}
        {action.error && <div className="sch-error" role="alert"><p>{action.error}</p></div>}
        {data.results_available !== false && <div className="atr-summary">
          <h3>{results ? 'Saved results' : 'Record this appointment’s results'}</h3>
          <p className="sch-meta">{results
            ? `Participant-checked measurements saved ${fmt(results.recorded_at)}. Saving measurements does not establish clinical approval.`
            : 'Enter measurements manually, then review and save.'}</p>
          {dirty && <p className="sch-note">An unsaved draft is kept in this appointment workspace. {results ? 'Insights still reflect saved results only.' : 'Insights remain unavailable until results are saved.'}</p>}
          {!results && <p className="sch-meta">Insights become available after results are saved.</p>}
          {guarded && <p className="sch-meta">Work is retained while moving between this appointment’s views. Leaving the appointment or reloading may discard unsaved work.</p>}
        </div>}
      </section>

      {data.results_available === false ? <section className="mrw-card sch-note" role="status" data-testid="results-capability-unavailable">
        Reports, Conducted recording and result entry have not been activated on this database. Saved appointment details and MR confirmation remain available. No empty result history is being inferred.
       </section> : <>
       {entryView && <nav aria-label="Result recording progress"><ol className="atr-journey">
         <li><Link href={`${appointmentPath}/results`} aria-current={entering ? 'step' : undefined}>Enter results</Link></li>
         <li><Link href={`${appointmentPath}/results/review`} aria-current={reviewing ? 'step' : undefined}>Review and save</Link></li>
         <li>{results ? <Link href={`${appointmentPath}/insights`}>Get insights · saved results</Link> : <span>Get insights · save first</span>}</li>
       </ol></nav>}
       {save.ok && !dirty && <div ref={savedNotice} tabIndex={-1} className="atr-save-confirmation" role="status"><p>{save.ok} Participant checking recorded; this does not establish clinical approval.</p>
         {view !== 'insights' && <Link href={`${appointmentPath}/insights`} className="admin-button" data-testid="button-saved-get-insights">Get insights</Link>}</div>}
       {save.error && <div className="sch-error" role="alert"><p>{save.error}</p>
         {save.ambiguous && <><p>The save may have completed. Retry sends the identical frozen request, or reload to check. Editing stays paused until the outcome is established.</p>
           <button type="button" className="admin-button admin-button--secondary" disabled={!live || save.busy} onClick={() => saveResults(true)} data-testid="button-retry-save">Retry identical save</button></>}</div>}
       <section hidden={!entering} className="mrw-card atr-template" aria-labelledby="atr-template-h">
         <h2 id="atr-template-h">Enter results</h2>
         <AllergyTemplateSelector appointmentId={id} live={live && entering} disabled={!editable} selected={draft.template} onChoose={chooseTemplate} />
         {templateLoad.busy && <p role="status">Preparing selected saved version… Your current form is kept until it is ready.</p>}
         {templateLoad.error && <div className="sch-error" role="alert"><p>{templateLoad.error}</p>
           <button type="button" className="admin-button admin-button--secondary" disabled={!editable} onClick={() => chooseTemplate(templateLoad.choice)}>Retry selected template</button></div>}
       </section>
       <section hidden={!entryView && view !== 'insights'} id="atr-report-entry" className="mrw-card atr-reports" aria-labelledby="atr-rep-h">
        <details className="atr-evidence">
        <summary id="atr-rep-h">Saved original PDFs ({data.reports.length})</summary>
        {data.reports.length === 0 ? <div className="sch-empty"><p><strong>No original PDFs saved.</strong></p><p>Manual entry is available.</p></div>
          : <ol className="atr-report-list">{data.reports.map((rep, reportIndex) => <li key={rep.id} className={`atr-report atr-report--${rep.state}`} data-testid={`card-report-${rep.id}`}>
            <div className="atr-report__head"><FileText size={16} aria-hidden="true" />
              <span><strong>Report {reportIndex + 1}</strong> <span className={`atr-state atr-state--${rep.state}`}>{rep.state === 'ready' ? 'Original saved' : rep.state}</span></span>
              <span className="atr-report__btns">
                <button type="button" className="admin-button admin-button--secondary sch-small" disabled={!live || source.busy || rep.state !== 'ready'} onClick={() => openSource(rep.id, false)} data-testid={`button-view-report-${rep.id}`}>View</button>
                <button type="button" className="admin-button admin-button--secondary sch-small" disabled={!live || source.busy || rep.state !== 'ready'} onClick={() => openSource(rep.id, true)} data-testid={`button-download-report-${rep.id}`}><Download size={13} aria-hidden="true" /> Download</button>
              </span></div>
          </li>)}</ol>}
        {source.error && <div className="sch-error" role="alert"><p>{source.error}</p></div>}
        {action.error && <p className="sch-error" role="alert">{action.error}</p>}
        {action.ok && <p className="sch-ok" role="status">{action.ok}</p>}
        {source.url && <div className="atr-viewer">
          <div className="atr-viewer__bar"><span>Original report</span><button type="button" className="admin-button admin-button--secondary sch-small" onClick={closeSource} data-testid="button-close-viewer">Close viewer</button></div>
          <AllergySourceViewer blob={source.blob} />
        </div>}
        </details>
      </section>

      <section hidden={view !== 'insights'} className="mrw-card atr-results" aria-labelledby="atr-res-h">
        <p className="sch-eyebrow">{results ? 'Saved results' : 'No saved results'}</p>
        <h2 id="atr-res-h">Insights from saved measurements</h2>
        {results && <p className="sch-meta">Showing loaded saved results for this appointment only. Reload to check for newer saved results; this never saves your draft.</p>}
        {dirty && results && <p className="sch-note" role="status">Unsaved edits are not included. These insights reflect only saved results, not your current draft.</p>}
        {!results ? <div className="sch-empty"><p><strong>Insights are unavailable until results are saved.</strong></p>
          <Link href={`${appointmentPath}/results`} className="admin-button">Record results</Link></div> : <>
          <Link href={`${appointmentPath}/results`} className="admin-button admin-button--secondary">Edit results</Link>
          <AllergyFindings results={results} />
        </>}
      </section>

       <section hidden={!entryView} id="atr-entry-form" className="mrw-card atr-entry" aria-labelledby="atr-ent-h">
        <p className="sch-eyebrow">{dirty ? 'Unsaved draft' : results ? 'Draft matches saved results' : 'Unsaved result form'}</p>
        <h2 id="atr-ent-h" ref={workHeading} tabIndex={-1}>{reviewing ? 'Review measurements' : 'Measurements'}</h2>
        {reviewing && <p className="sch-note">Check and correct every name, control and measurement below. Saving records participant checking only, not clinical approval.</p>}
        {appt.status !== 'confirmed' && <p className="sch-note">You can prepare a draft. MR confirmation is required before saving results.</p>}
        <fieldset className="sch-fields" disabled={!editable}>
          <legend className="atr-sr">Result measurements and participant review</legend>
          <div className="atr-controls">{['histamine', 'saline'].map((c) => <div key={c} className="atr-control">
              <Measure id={`${c}-wheal`} label={`${c === 'histamine' ? 'Histamine' : 'Saline'} Wheal`} value={draft[c].wheal} error={errors[`${c}.wheal`]} onChange={(v) => setCtl(c, 'wheal', v)} />
              {draft[c].suggested && <small className="atr-unc">Parsed suggestion · unreviewed, not saved</small>}
              <EntryDetails attention={!!errors[`${c}.erythema`] || (draft[c].suggested && draft[c].erythema !== '')} summary={`${c === 'histamine' ? 'Histamine' : 'Saline'} details / corrections${draft[c].erythema !== '' ? ' · Erythema retained' : ''}`}>
                <Measure id={`${c}-erythema`} label={`${c === 'histamine' ? 'Histamine' : 'Saline'} Erythema`} value={draft[c].erythema} error={errors[`${c}.erythema`]} onChange={(v) => setCtl(c, 'erythema', v)} />
                {draft[c].source_report_id && <p className="atr-src">Source report {draft[c].source_report_id} · page {draft[c].source_page ?? '?'}, row {draft[c].source_row ?? '?'}</p>}
              </EntryDetails>
            </div>)}</div>
          <AllergyMeasurementTable draft={draft} errors={errors} disabled={!editable}
            onRowChange={setRow} onAssociateControl={associateControl} onLanguageChange={chooseLanguage}
            onAdd={() => {
              const row = blankRow();
              setDraft((d) => ({ ...d, rows: [...d.rows, row] })); setReviewed(false);
              return row.key;
            }}
            onRemove={(key) => { setDraft((d) => ({ ...d, rows: d.rows.filter((r) => r.key !== key) })); setReviewed(false); }} />
          <label hidden={!reviewing} className="atr-check"><input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} data-testid="checkbox-reviewed" />
            I have reviewed every entered value and checked any report-sourced measurements against their original report.</label>
        </fieldset>
        {!reviewing && <div className="sch-actions"><Link href={`${appointmentPath}/results/review`} className="admin-button" data-testid="button-review-manual-draft">Review and save</Link></div>}
        <div hidden={!reviewing} className="sch-actions">
          <button type="button" className="admin-button" disabled={!editable || appt.status !== 'confirmed' || invalid || !reviewed || (!dirty && !!results)} onClick={() => saveResults(false)} data-testid="button-save-results">
            {save.busy ? 'Saving…' : 'Save reviewed results'}</button>
          {dirty && <button type="button" className="admin-button admin-button--secondary" disabled={!editable} onClick={discardDraft} data-testid="button-discard-draft">Discard draft</button>}
        </div>
        {reviewing && invalid && <p className="sch-error" role="alert">Correct the labelled field errors before saving.</p>}
        {reviewing && <Link href={`${appointmentPath}/results`} className="atr-back">Back to result entry · draft kept</Link>}
      </section></>}
    </div>}
  </div>;
}
