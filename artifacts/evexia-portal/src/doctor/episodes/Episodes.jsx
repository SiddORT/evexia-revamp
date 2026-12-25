import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { ImagePlus, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import SearchableControl from '../../components/admin/SearchableControl.jsx';
import { usePlatformConfirm } from '../../components/PlatformConfirmation.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { setNavigationGuard, continueNavigation } from '../../auth/navigationGuard.js';
import { doctorPatientDetailRequest } from '../../auth/adminSession.js';
import useRemoteChoices from '../spotlight/useRemoteChoices.js';
import { episodeReadError } from './episodeErrors.js';
import { newRequestId, kolkataDay, errorText } from '../spotlight/spotlightApi.js';
import {
  SEVERITIES, PAGE, MAX_PHOTOS, IMAGE_TYPES, MAX_IMAGE, searchEpisodePatients, searchSymptoms, listItSuborders, listEpisodes,
  createEpisode, episodeRequestStatus, uploadEpisodeImage, episodeImage, symptomKey, matchesEpisode,
} from './episodesApi.js';
import '../spotlight/spotlight.css';
import './episodes.css';

const validDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const CUSTOM = '__custom__';
const MAX_SYMPTOMS = 30;
const MAX_SYMPTOM_NAME = 200;
const listFeedback = (c, noun) => c.error || (c.loading ? 'Searching…' : c.capped ? `First 100 ${noun} shown. Refine search.` : c.cursor ? `More ${noun} available. Load more or refine search.` : !c.items.length ? `No ${noun} found.` : '');
const itKey = (s) => s ? `${s.orderId}/${s.suborderId}` : '';
const itLabel = (s) => `${s.orderNumber} · ${s.suborderId}`;

function EpisodeImage({ episodeId, imageId, index }) {
  const [st, setSt] = useState({ url: '', error: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    let url = '';
    setSt({ url: '', error: false });
    episodeImage(episodeId, imageId, ctrl.signal).then((blob) => {
      if (ctrl.signal.aborted) return;
      url = URL.createObjectURL(blob); setSt({ url, error: false });
    }).catch((e) => { if (!ctrl.signal.aborted && e?.name !== 'AbortError') setSt({ url: '', error: true }); });
    return () => { ctrl.abort(); if (url) URL.revokeObjectURL(url); };
  }, [episodeId, imageId, attempt]);
  return <div className="epi-thumb" data-testid={`img-episode-${episodeId}-${index}`}>
    {st.url ? <img src={st.url} alt={`Photo ${index + 1}`} />
      : st.error ? <button type="button" onClick={() => setAttempt((n) => n + 1)}>Retry</button>
      : <span className="epi-skel" style={{ width: '100%', height: '100%' }} role="status" aria-label="Loading photo" />}
  </div>;
}

export function History({ patient, revision, highlight }) {
  const fmt = useAdminDateFormatters();
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const lastRevision = useRef(revision);
  const lastPatient = useRef(patient?.id);
  useEffect(() => {
    if (!patient) return undefined;
    // A save or patient change always restarts from page 1 (latest saved first).
    let at = offset;
    if (lastRevision.current !== revision || lastPatient.current !== patient.id) {
      lastRevision.current = revision; lastPatient.current = patient.id;
      at = 0;
      if (offset !== 0) { setOffset(0); }
    }
    const ctrl = new AbortController();
    setError(''); setData(null);
    (async () => {
      const page = await listEpisodes(patient.id, at, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setData({ ...page, patientId: patient.id });
    })().catch((e) => { if (!ctrl.signal.aborted && e?.name !== 'AbortError') setError(errorText(e, 'History unavailable.')); });
    return () => ctrl.abort();
  }, [patient, offset, attempt, revision]);
  if (!patient) return <div className="epi-empty" data-testid="status-history-idle"><strong>No patient selected</strong><span>History appears here.</span></div>;
  if (error) return <div className="epi-empty" role="alert"><strong>History unavailable</strong><span>{error}</span>
    <button type="button" className="admin-button admin-button--secondary" onClick={() => setAttempt((n) => n + 1)} data-testid="button-retry-history">Retry</button></div>;
  if (!data || data.patientId !== patient.id) return <div className="epi-history" role="status" aria-label="Loading history"><div className="epi-skel" /><div className="epi-skel" /></div>;
  if (!data.total) return <div className="epi-empty" data-testid="status-history-empty"><strong>No episodes</strong><span>Saved entries list latest first.</span></div>;
  const pages = Math.ceil(data.total / PAGE);
  const page = Math.floor(data.offset / PAGE) + 1;
  return <>
    <ol className="epi-history" start={data.offset + 1}>
      {data.items.map((e) => <li key={e.id} className={`epi-entry${e.id === highlight ? ' is-new' : ''}`} data-severity={e.severity} data-testid={`row-episode-${e.id}`}>
        <div className="epi-entry__head"><strong>{fmt.date(e.date)}</strong><span className="epi-sev">{e.severity}</span>
          <time dateTime={e.createdAt} title="Saved">{fmt.timestamp(e.createdAt)}</time></div>
        <dl>
          <dt>Symptoms</dt><dd>{e.symptoms.map((s) => s.name).join(', ')}</dd>
          {e.itSuborder && <><dt>IT</dt><dd>{itLabel(e.itSuborder)}</dd></>}
          {e.notes && <><dt>Notes</dt><dd>{e.notes}</dd></>}
        </dl>
        {e.imageIds.length > 0 && <div className="epi-thumbs">{e.imageIds.map((id, i) => <EpisodeImage key={id} episodeId={e.id} imageId={id} index={i} />)}</div>}
      </li>)}
    </ol>
    {pages > 1 && <div className="epi-pager">
      <button type="button" className="admin-button admin-button--secondary" disabled={page <= 1} onClick={() => setOffset(data.offset - PAGE)} data-testid="button-history-prev">Previous</button>
      <span data-testid="text-history-page">Page {page} / {pages} · {data.total}</span>
      <button type="button" className="admin-button admin-button--secondary" disabled={page >= pages} onClick={() => setOffset(data.offset + PAGE)} data-testid="button-history-next">Next</button>
    </div>}
  </>;
}

const emptyDraft = () => ({ patient: null, date: kolkataDay(), symptoms: [], severity: '', notes: '', it: null });

export default function Episodes({ onSaved }) {
  const [, navigate] = useLocation();
  const search = useSearch();
  const confirm = usePlatformConfirm();
  const fmt = useAdminDateFormatters();
  const [draft, setDraft] = useState(emptyDraft);
  const [preselectedId, setPreselectedId] = useState(null);
  const [photos, setPhotos] = useState([]);
  const [term, setTerm] = useState('');
  const [custom, setCustom] = useState(null); // open "Add custom symptom" box: { name, error, checking }
  const [errors, setErrors] = useState({});
  const [today, setToday] = useState(kolkataDay);
  const [phase, setPhase] = useState('editing'); // editing | submitting | uncertain | checking
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState(null);
  const [revision, setRevision] = useState(0);
  const [it, setIt] = useState({ items: [], total: 0, offset: 0, loading: false, error: '', query: '' });
  const [itAttempt, setItAttempt] = useState(0);
  const patients = useRemoteChoices(searchEpisodePatients, episodeReadError);
  const symptoms = useRemoteChoices(searchSymptoms, episodeReadError);
  const frozen = useRef(null);
  const busy = useRef(false);
  const everUncertain = useRef(false);
  const alive = useRef(true);
  const patientRef = useRef(null);
  const urls = useRef(new Set());
  const fileInput = useRef(null);
  const title = useRef(null);
  const release = useRef(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const customCheck = useRef(0);
  const locked = phase !== 'editing';
  const base = emptyDraft();
  const patientDirty = Boolean(draft.patient && draft.patient.id !== preselectedId);
  const dirty = Boolean(frozen.current || patientDirty || draft.symptoms.length || draft.severity || draft.notes || draft.it || photos.length || draft.date !== base.date);

  useEffect(() => {
    const rawId = new URLSearchParams(search).get('patientId')?.trim() || '';
    if (!rawId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId)) return undefined;
    const ctrl = new AbortController();
    doctorPatientDetailRequest(rawId, { signal: ctrl.signal }).then((p) => {
      if (ctrl.signal.aborted || patientRef.current) return;
      const entry = { id: p.id, code: p.code, name: p.name };
      patientRef.current = entry.id;
      setPreselectedId(entry.id);
      setIt({ items: [], total: 0, offset: 0, loading: true, error: '', query: '' });
      setDraft((d) => ({ ...d, patient: entry, it: null }));
    }).catch((e) => {
      if (ctrl.signal.aborted || e?.name === 'AbortError') return;
      setNotice(errorText(e, 'Pre-selected patient could not be loaded. Select a patient manually.'));
    });
    return () => ctrl.abort();
  }, [search]);

  useEffect(() => {
    alive.current = true; title.current?.focus();
    const set = urls.current;
    return () => { alive.current = false; set.forEach((u) => URL.revokeObjectURL(u)); };
  }, []);
  useEffect(() => {
    const tick = () => setToday(kolkataDay());
    const t = setInterval(tick, 60000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, []);

  const askRef = useRef(null);
  askRef.current = async (request) => {
    if (busy.current) { setNotice('Wait for the save to be confirmed.'); return; }
    const msg = frozen.current ? 'This episode may already be saved. Leaving discards its retry identity. Check saved status first.' : 'Discard this unsaved episode?';
    if (await confirm(msg, { actionLabel: 'Discard draft' })) { release.current?.(); continueNavigation(request, navigate); }
  };
  useEffect(() => {
    if (!dirty) return undefined;
    const off = setNavigationGuard((req) => { void askRef.current(req); return true; });
    const before = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', before);
    release.current = off;
    return () => { off(); release.current = null; window.removeEventListener('beforeunload', before); };
  }, [dirty]);

  // IT eligibility for the selected patient; responses for a prior patient are discarded.
  useEffect(() => {
    const p = draft.patient;
    if (!p) { setIt({ items: [], total: 0, offset: 0, loading: false, error: '', query: '' }); return undefined; }
    const ctrl = new AbortController();
    const q = it.query, off = it.offset;
    setIt((s) => ({ ...s, loading: true, error: '' }));
    const t = setTimeout(() => {
      listItSuborders(p.id, { query: q, offset: off }, ctrl.signal).then((page) => {
        if (ctrl.signal.aborted || patientRef.current !== p.id) return;
        setIt((s) => ({ ...s, items: off ? [...s.items, ...page.items] : page.items, total: page.total, loading: false }));
      }).catch((e) => {
        if (ctrl.signal.aborted || e?.name === 'AbortError' || patientRef.current !== p.id) return;
        setIt((s) => ({ ...s, loading: false, error: errorText(e, 'IT sub-orders unavailable.') }));
      });
    }, q ? 250 : 0);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [draft.patient, it.query, it.offset, itAttempt]);

  const set = (k, v) => { setDraft((d) => ({ ...d, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); };
  function clearPhotos() {
    setPhotos((list) => { list.forEach((p) => { if (p.url) { URL.revokeObjectURL(p.url); urls.current.delete(p.url); } }); return []; });
  }
  function choosePatient(id) {
    const p = patients.items.find((x) => x.id === id) || (draft.patient?.id === id ? draft.patient : null);
    if (!p || p.id === draft.patient?.id) return;
    patientRef.current = p.id;
    clearPhotos();
    setIt({ items: [], total: 0, offset: 0, loading: true, error: '', query: '' });
    setDraft((d) => ({ ...d, patient: p, it: null }));
    setErrors((e) => ({ ...e, patient: undefined, it: undefined, photos: undefined }));
    setSaved(null);
  }
  const normSymptom = (v) => v.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  function addSymptom(entry) {
    const selected = draftRef.current.symptoms;
    if (selected.length >= MAX_SYMPTOMS) { setErrors((e) => ({ ...e, symptoms: `Up to ${MAX_SYMPTOMS} symptoms.` })); return; }
    // Compare names too: one name must not be selected as both a master and a custom entry.
    if (selected.some((s) => symptomKey(s) === symptomKey(entry) || normSymptom(s.name) === normSymptom(entry.name))) { setErrors((e) => ({ ...e, symptoms: 'Already added.' })); return; }
    set('symptoms', [...selected, entry]);
  }
  function closeCustom() { customCheck.current += 1; setCustom(null); }
  async function addCustom() {
    if (!custom || custom.checking || locked || frozen.current) return;
    const name = custom.name.trim().replace(/\s+/g, ' ');
    const invalid = name.length > MAX_SYMPTOM_NAME ? `Custom symptom max ${MAX_SYMPTOM_NAME} characters.`
      : !/[\p{L}\p{N}]/u.test(name) ? 'Use meaningful text.' : '';
    if (invalid) { setCustom({ name: custom.name, error: invalid }); return; }
    const run = ++customCheck.current;
    setCustom({ name: custom.name, checking: true });
    setErrors((e) => ({ ...e, symptoms: undefined }));
    try {
      // A name already in the list is selected as that entry, never added again.
      let match = null;
      let cursor = null;
      do {
        const page = await searchSymptoms(name, cursor, undefined);
        if (!alive.current || customCheck.current !== run) return;
        match = page.items.find((s) => normSymptom(s.name) === normSymptom(name));
        cursor = page.nextCursor;
      } while (!match && cursor);
      if (frozen.current) return;
      addSymptom(match ? { masterId: match.isCustom ? null : match.id, name: match.name } : { masterId: null, name });
      closeCustom();
    } catch (e) {
      if (!alive.current || customCheck.current !== run) return;
      setCustom({ name: custom.name, error: errorText(e, 'The symptom list could not be checked. Select Add to retry.') });
    }
  }
  // One control: master and saved custom matches plus a synthetic "Add custom" choice. Never creates a master.
  const typed = term.trim().replace(/\s+/g, ' ');
  const typedTooLong = typed.length > MAX_SYMPTOM_NAME;
  const typedOk = typed && !typedTooLong && /[\p{L}\p{N}]/u.test(typed)
    && !symptoms.items.some((x) => normSymptom(x.name) === typed.toLocaleLowerCase());
  function pickSymptom(value) {
    if (value === CUSTOM) { if (typedOk) { addSymptom({ masterId: null, name: typed }); setTerm(''); } return; }
    const s = symptoms.items.find((x) => x.id === value);
    if (s) { addSymptom({ masterId: s.isCustom ? null : s.id, name: s.name }); setTerm(''); }
  }
  async function upload(key, file) {
    const patientId = patientRef.current;
    if (!patientId) return;
    setPhotos((list) => list.map((p) => p.key === key ? { ...p, status: 'uploading', error: '' } : p));
    try {
      const res = await uploadEpisodeImage(patientId, file);
      if (!alive.current || patientRef.current !== patientId) return;
      setPhotos((list) => list.map((p) => p.key === key && p.patientId === patientId ? { ...p, status: 'ready', id: res.id } : p));
    } catch (e) {
      if (!alive.current || patientRef.current !== patientId) return;
      setPhotos((list) => list.map((p) => p.key === key && p.patientId === patientId ? { ...p, status: 'failed', error: errorText(e, 'Upload failed.') } : p));
    }
  }
  function pick(files) {
    const patientId = patientRef.current;
    if (!patientId) return;
    const room = MAX_PHOTOS - photos.length;
    const chosen = [...files].slice(0, Math.max(0, room));
    if (files.length > room) setErrors((e) => ({ ...e, photos: `Up to ${MAX_PHOTOS} photos.` }));
    const added = chosen.map((file) => {
      const key = newRequestId();
      const bad = !IMAGE_TYPES.includes(file.type) ? 'Use JPEG, PNG or WebP.' : !file.size || file.size > MAX_IMAGE ? 'Up to 5 MiB.' : '';
      const url = bad ? '' : URL.createObjectURL(file);
      if (url) urls.current.add(url);
      return { key, file, url, patientId, status: bad ? 'invalid' : 'uploading', error: bad };
    });
    setPhotos((list) => [...list, ...added]);
    added.filter((p) => p.status === 'uploading').forEach((p) => void upload(p.key, p.file));
  }
  function removePhoto(key) {
    setPhotos((list) => list.filter((p) => { if (p.key === key && p.url) { URL.revokeObjectURL(p.url); urls.current.delete(p.url); } return p.key !== key; }));
    setErrors((e) => ({ ...e, photos: undefined }));
  }
  function validate() {
    const e = {};
    if (!draft.patient) e.patient = 'Required.';
    if (!validDay(draft.date)) e.date = 'Invalid date.';
    else if (draft.date > today) e.date = 'Cannot be after today (Asia/Kolkata).';
    if (!draft.symptoms.length) e.symptoms = 'Add at least one.';
    if (!SEVERITIES.includes(draft.severity)) e.severity = 'Required.';
    if (draft.notes.trim() && !/[\p{L}\p{N}]/u.test(draft.notes)) e.notes = 'Use meaningful text.';
    if (photos.some((p) => p.status !== 'ready' || !p.id || p.patientId !== draft.patient?.id)) e.photos = 'Retry or remove unfinished photos.';
    return e;
  }
  function finish(item) {
    frozen.current = null; everUncertain.current = false;
    setSaved(item); setPhase('editing'); setNotice('');
    clearPhotos();
    setDraft((d) => ({ ...emptyDraft(), patient: d.patient }));
    setTerm(''); closeCustom(); setRevision((n) => n + 1);
    // Only a matched, confirmed save may release the draft's navigation guard.
    release.current?.();
    onSaved?.(item);
  }
  async function send() {
    if (busy.current || !frozen.current) return;
    const body = frozen.current;
    busy.current = true; setPhase('submitting'); setNotice('');
    try {
      const item = await createEpisode(body);
      if (!matchesEpisode(item, body)) throw Object.assign(new Error('Saved reply does not match this request.'), { ambiguous: true });
      if (!alive.current) return;
      finish(item);
    } catch (e) {
      if (!alive.current) return;
      // Once uncertain, no later failure (403/404/422 included) may unfreeze or mint a new identity.
      if (e?.ambiguous || e?.status === 401 || e?.code === 'episode_request_conflict' || everUncertain.current) {
        everUncertain.current = true;
        setPhase('uncertain');
        setNotice(`${errorText(e, 'Save not confirmed.')} Check saved status or retry the identical request. Session errors do not prove the save failed.`);
        return;
      }
      frozen.current = null; setPhase('editing');
      setNotice(errorText(e, 'Not saved. Draft kept.'));
    } finally { busy.current = false; }
  }
  function submit(ev) {
    ev.preventDefault();
    if (locked || busy.current || frozen.current || everUncertain.current) return;
    const e = validate(); setErrors(e);
    if (Object.keys(e).length) { setNotice('Fix highlighted fields.'); requestAnimationFrame(() => document.querySelector('.epi-form [aria-invalid="true"]')?.focus()); return; }
    frozen.current = Object.freeze({
      requestId: newRequestId(), patientId: draft.patient.id, date: draft.date,
      symptoms: draft.symptoms.map((s) => Object.freeze({ masterId: s.masterId, name: s.name })),
      severity: draft.severity, notes: draft.notes.trim(),
      itSuborder: draft.it ? { orderId: draft.it.orderId, suborderId: draft.it.suborderId } : null,
      imageIds: photos.map((p) => p.id),
    });
    void send();
  }
  async function reconcile() {
    if (busy.current || !frozen.current) return;
    busy.current = true; setPhase('checking'); setNotice('');
    try {
      const res = await episodeRequestStatus(frozen.current.requestId);
      if (!alive.current) return;
      if (res.state === 'saved' && !matchesEpisode(res.item, frozen.current)) {
        setPhase('uncertain'); setNotice('A different record holds this request ID. Nothing retried; contact support.'); return;
      }
      if (res.state === 'saved') { finish(res.item); return; }
      setPhase('uncertain'); setNotice('No saved record yet. Not proof of failure; retry identical request or check again.');
    } catch (e) {
      if (!alive.current) return;
      setPhase('uncertain'); setNotice(errorText(e, 'Status check failed. Draft stays frozen.'));
    } finally { busy.current = false; }
  }
  async function discard() {
    if (busy.current) return;
    if (await confirm(frozen.current ? 'This episode may already be saved. Discard its retry identity anyway?' : 'Discard this episode draft?', { actionLabel: 'Discard draft' })) {
      frozen.current = null; everUncertain.current = false; clearPhotos(); setPhase('editing'); setNotice(''); setErrors({});
      setDraft((d) => ({ ...emptyDraft(), patient: d.patient })); setTerm(''); closeCustom();
    }
  }
  const err = (k) => errors[k] ? <p className="spot-err" id={`epi-err-${k}`}>{errors[k]}</p> : null;
  const pLabel = (p) => `${p.name} · ${p.code}`;
  const uploading = photos.some((p) => p.status === 'uploading');
  const itChoices = [{ value: '', label: 'None' }, ...it.items.map((s) => ({ value: itKey(s), label: itLabel(s) }))];

  return <div className="spot epi">
    <div className="admin-page-head spot-head"><div><h1 tabIndex={-1} ref={title} id="epi-title">New Episode</h1></div>
      <Link href="/doctor/episodes" className="admin-button admin-button--secondary" data-testid="link-episode-list">Back to Episodes</Link></div>
    {saved && <div className="spot-notice" role="status" data-testid="status-episode-saved">Saved {fmt.timestamp(saved.createdAt)}.</div>}
    <div className="epi-layout">
      <form className="epi-card epi-form" onSubmit={submit} noValidate aria-labelledby="epi-new-title" data-testid="form-episode">
        <h2 id="epi-new-title">New episode</h2>
        <fieldset className="epi-grid" disabled={locked}>
          <div className="spot-field epi-span">
            <label className="spot-label" htmlFor="epi-patient">Patient <b aria-hidden="true">*</b></label>
            <SearchableControl id="epi-patient" name="patient" label="Patient" value={draft.patient?.id ?? ''} required invalid={Boolean(errors.patient)}
              selectedLabel={draft.patient ? pLabel(draft.patient) : ''} placeholder="Search patients" disabled={locked}
              choices={patients.items.map((p) => ({ value: p.id, label: pLabel(p) }))} onChange={choosePatient} onSearch={patients.search}
              loading={patients.loading} describedBy={errors.patient ? 'epi-err-patient' : undefined}
              feedback={listFeedback(patients, 'patients')}
              action={patients.error ? { label: 'Retry', run: patients.retry } : patients.cursor ? { label: 'Load more', run: patients.more, pending: patients.loading } : undefined}
              testId="select-episode-patient" />{err('patient')}
            {patients.error && <p className="spot-err" role="alert">{patients.error} <button type="button" className="spot-inline-link" onClick={patients.retry}>Retry patients</button></p>}
          </div>
          <div className="spot-field">
            <label className="spot-label" htmlFor="epi-date">Date <b aria-hidden="true">*</b></label>
            <input id="epi-date" type="date" className="spot-input" max={today} value={draft.date} required onChange={(e) => set('date', e.target.value)}
              aria-invalid={Boolean(errors.date)} aria-describedby={errors.date ? 'epi-err-date' : undefined} data-testid="input-episode-date" />{err('date')}
          </div>
          <div className="spot-field">
            <label className="spot-label" htmlFor="epi-severity">Severity <b aria-hidden="true">*</b></label>
            <select id="epi-severity" className="spot-input" value={draft.severity} required onChange={(e) => set('severity', e.target.value)}
              aria-invalid={Boolean(errors.severity)} aria-describedby={errors.severity ? 'epi-err-severity' : undefined} data-testid="select-episode-severity">
              <option value="">Select</option>{SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>{err('severity')}
          </div>
          <div className="spot-field epi-span">
            <label className="spot-label" htmlFor="epi-symptom">Symptoms <b aria-hidden="true">*</b></label>
            <SearchableControl id="epi-symptom" name="symptom" label="Symptom" value="" selectedLabel="" placeholder="Search master or type custom"
              disabled={locked || draft.symptoms.length >= MAX_SYMPTOMS} searchMaxLength={MAX_SYMPTOM_NAME + 1}
              invalid={Boolean(errors.symptoms)} describedBy={errors.symptoms ? 'epi-err-symptoms' : 'epi-symptom-help'}
              choices={[...symptoms.items.map((s) => ({ value: s.id, label: s.isCustom ? `${s.name} (Custom)` : s.name })), ...(typedOk ? [{ value: CUSTOM, label: `Add custom: ${typed}` }] : [])]}
              onChange={pickSymptom} onSearch={(q) => { setTerm(q); setErrors((x) => ({ ...x, symptoms: undefined })); symptoms.search(q); }} loading={symptoms.loading}
              feedback={typedTooLong ? `Custom symptom max ${MAX_SYMPTOM_NAME} characters.` : listFeedback(symptoms, 'symptoms')}
              action={symptoms.error ? { label: 'Retry', run: symptoms.retry } : symptoms.cursor ? { label: 'Load more', run: symptoms.more, pending: symptoms.loading } : undefined}
              testId="select-episode-symptom" />
            {custom ? <div className="epi-custom">
              <label className="spot-label" htmlFor="epi-custom-symptom">Custom symptom name</label>
              <div className="epi-row">
                <input id="epi-custom-symptom" className="spot-input" autoFocus autoComplete="off" maxLength={MAX_SYMPTOM_NAME + 1} value={custom.name} readOnly={custom.checking}
                  onChange={(e) => setCustom({ name: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addCustom(); } else if (e.key === 'Escape') closeCustom(); }}
                  aria-invalid={Boolean(custom.error)} aria-describedby={custom.error ? 'epi-custom-error' : undefined} data-testid="input-custom-symptom" />
                <button type="button" className="admin-button" disabled={custom.checking || draft.symptoms.length >= MAX_SYMPTOMS} onClick={() => void addCustom()} data-testid="button-add-custom-symptom">{custom.checking ? 'Adding…' : 'Add'}</button>
                <button type="button" className="admin-button admin-button--secondary" onClick={closeCustom} data-testid="button-cancel-custom-symptom">Cancel</button>
              </div>
              {custom.error && <p className="spot-err" id="epi-custom-error" role="alert">{custom.error}</p>}
            </div> : <button type="button" className="admin-button admin-button--secondary epi-custom-open" disabled={locked || draft.symptoms.length >= MAX_SYMPTOMS}
              onClick={() => setCustom({ name: '' })} data-testid="button-open-custom-symptom"><Plus size={14} aria-hidden="true" /> Add custom symptom</button>}
            {symptoms.error && <p className="spot-err" role="alert">{symptoms.error} <button type="button" className="spot-inline-link" onClick={symptoms.retry}>Retry symptoms</button></p>}
            <p className="spot-help" id="epi-symptom-help">{draft.symptoms.length}/{MAX_SYMPTOMS}. Custom entries save as typed.</p>
            {draft.symptoms.length > 0 && <ul className="epi-chips" aria-label="Selected symptoms">{draft.symptoms.map((s) => <li key={symptomKey(s)} className="epi-chip">
              {s.name}{!s.masterId && <em>custom</em>}
              <button type="button" aria-label={`Remove ${s.name}`} onClick={() => set('symptoms', draft.symptoms.filter((x) => symptomKey(x) !== symptomKey(s)))} data-testid={`button-remove-symptom-${symptomKey(s)}`}><X size={12} aria-hidden="true" /></button>
            </li>)}</ul>}
            {err('symptoms')}
          </div>
          <div className="spot-field epi-span">
            <label className="spot-label" htmlFor="epi-it">IT sub-order <em>optional</em></label>
            {!draft.patient ? <p className="spot-help">Select a patient first.</p>
              : <SearchableControl id="epi-it" name="it" label="IT sub-order" value={itKey(draft.it)} selectedLabel={draft.it ? itLabel(draft.it) : 'None'}
                  placeholder="Search delivered sub-orders" disabled={locked}
                  choices={itChoices} onChange={(v) => set('it', it.items.find((s) => itKey(s) === v) || null)}
                  onSearch={(q) => setIt((s) => ({ ...s, items: [], offset: 0, query: q.trim() }))} loading={it.loading}
                  feedback={it.error || (it.loading ? 'Loading…' : !it.items.length ? 'No delivered IT sub-orders.' : '')}
                  action={it.error ? { label: 'Retry', run: () => setItAttempt((n) => n + 1) } : it.items.length < it.total ? { label: 'Load more', run: () => setIt((s) => ({ ...s, offset: s.items.length })), pending: it.loading } : undefined}
                  testId="select-episode-it" />}
            {draft.patient && it.error && <p className="spot-err" role="alert">{it.error} <button type="button" className="spot-inline-link" onClick={() => setItAttempt((n) => n + 1)} data-testid="button-retry-it">Retry</button></p>}
          </div>
          <div className="spot-field epi-span">
            <label className="spot-label" htmlFor="epi-notes">Notes <em>optional</em></label>
            <textarea id="epi-notes" className="spot-input" rows={3} maxLength={4000} value={draft.notes} onChange={(e) => set('notes', e.target.value)}
              aria-invalid={Boolean(errors.notes)} aria-describedby={errors.notes ? 'epi-err-notes' : undefined} data-testid="input-episode-notes" />{err('notes')}
          </div>
          <div className="spot-field epi-span">
            <span className="spot-label">Photos <em>optional · {photos.length}/{MAX_PHOTOS}</em></span>
            <div className="epi-photos">
              {photos.map((p, i) => <div key={p.key} className="epi-photo" data-state={p.status} data-testid={`photo-draft-${i}`}>
                {p.url ? <img src={p.url} alt={`Draft photo ${i + 1}`} /> : <span>{p.error}</span>}
                <div className="epi-photo__bar" role={p.status === 'failed' || p.status === 'invalid' ? 'alert' : 'status'}>
                  <span>{p.status === 'uploading' ? 'Uploading…' : p.status === 'ready' ? 'Ready' : p.status === 'failed' ? 'Failed' : 'Invalid'}</span>
                  <span>
                    {p.status === 'failed' && <button type="button" aria-label="Retry upload" onClick={() => void upload(p.key, p.file)} data-testid={`button-retry-photo-${i}`}><RotateCcw size={13} aria-hidden="true" /></button>}
                    <button type="button" aria-label="Remove photo" disabled={p.status === 'uploading'} onClick={() => removePhoto(p.key)} data-testid={`button-remove-photo-${i}`}><Trash2 size={13} aria-hidden="true" /></button>
                  </span>
                </div>
              </div>)}
              {photos.length < MAX_PHOTOS && <div className="epi-photo"><button type="button" className="epi-photo__add" disabled={!draft.patient} onClick={() => fileInput.current?.click()} data-testid="button-add-photo">
                <ImagePlus size={20} aria-hidden="true" /><span>{draft.patient ? 'Add' : 'Patient first'}</span></button></div>}
            </div>
            {photos.some((p) => p.error) && <ul className="epi-photo-errors" role="alert">{photos.map((p, i) => p.error && <li key={p.key} data-testid={`text-photo-error-${i}`}>
              Photo {i + 1}: {p.error}{p.status === 'failed' && <> <button type="button" className="spot-inline-link" onClick={() => void upload(p.key, p.file)}>Retry</button></>} <button type="button" className="spot-inline-link" onClick={() => removePhoto(p.key)}>Remove</button>
            </li>)}</ul>}
            <input ref={fileInput} type="file" hidden multiple accept={IMAGE_TYPES.join(',')} aria-label="Choose photos"
              onChange={(e) => { const f = e.target.files; if (f?.length) pick(f); e.target.value = ''; }} />
            <p className="spot-help">JPEG, PNG or WebP, up to 5 MiB each.</p>
            {err('photos')}
          </div>
        </fieldset>
        {notice && <div className={`spot-notice${phase === 'uncertain' ? ' is-warn' : ''}`} role="alert" data-testid="status-episode-form">{notice}</div>}
        <div className="spot-form__actions">
          {phase === 'uncertain' || phase === 'checking' ? <>
            <button type="button" className="admin-button admin-button--secondary" disabled={phase === 'checking'} onClick={discard} data-testid="button-discard-episode">Discard</button>
            <button type="button" className="admin-button admin-button--secondary" disabled={phase === 'checking'} onClick={reconcile} data-testid="button-check-episode">{phase === 'checking' ? 'Checking…' : 'Check saved status'}</button>
            <button type="button" className="admin-button" disabled={phase === 'checking'} onClick={() => void send()} data-testid="button-retry-episode">Retry identical</button>
          </> : <>
            <button type="button" className="admin-button admin-button--secondary" disabled={phase === 'submitting' || !dirty} onClick={discard} data-testid="button-clear-episode">Clear</button>
            <button type="submit" className="admin-button" disabled={phase === 'submitting' || uploading} data-testid="button-save-episode">{phase === 'submitting' ? 'Saving…' : 'Save episode'}</button>
          </>}
        </div>
      </form>
      <section className="epi-card" aria-labelledby="epi-history-title">
        <h2 id="epi-history-title">History{draft.patient ? ` · ${draft.patient.name}` : ''}</h2>
        <History patient={draft.patient} revision={revision} highlight={saved?.id} />
      </section>
    </div>
  </div>;
}
