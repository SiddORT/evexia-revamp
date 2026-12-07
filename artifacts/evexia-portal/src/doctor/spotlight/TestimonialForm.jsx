import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowLeft, ImagePlus, RotateCcw, Star, Trash2, UserPlus } from 'lucide-react';
import SearchableControl from '../../components/admin/SearchableControl.jsx';
import { usePlatformConfirm } from '../../components/PlatformConfirmation.jsx';
import { setNavigationGuard, continueNavigation } from '../../auth/navigationGuard.js';
import { DOSES } from '../../services/serverImmunotherapy.js';
import useRemoteChoices from './useRemoteChoices.js';
import TemplatePicker from './TemplatePicker.jsx';
import SavedImage from './SavedImage.jsx';
import useDoctorContacts from './useDoctorContacts.js';
import DoctorContactsStatus from './DoctorContactsStatus.jsx';
import { usePhotoUrls } from './RecordPanel.jsx';
import { StoryTemplate } from '../StoryTemplates.jsx';
import { storyTemplate } from '../storyCatalogue.js';
import {
  OUTCOMES, searchPatients, searchCategories, submitTestimonial, reconcileTestimonial, uploadImage, editTestimonial, reconcileEdit, getPresentation,
  newRequestId, kolkataDay, matchesBody, registrationDuration, errorText, listTestimonials,
} from './spotlightApi.js';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE = 5 * 1024 * 1024;
const EMPTY = { patient: null, category: null, dosage: '', outcome: '', text: '', comments: '', date: '', rating: 0, templateId: null };

function RatingInput({ value, onChange, disabled, invalid }) {
  const refs = useRef([]);
  function key(e, n) {
    const to = { ArrowRight: n + 1, ArrowUp: n + 1, ArrowLeft: n - 1, ArrowDown: n - 1, Home: 1, End: 5 }[e.key];
    if (to === undefined) return;
    e.preventDefault(); const next = Math.min(5, Math.max(1, to)); onChange(next); refs.current[next - 1]?.focus();
  }
  return <div className="spot-rating" role="radiogroup" tabIndex={-1} aria-required="true" aria-labelledby="spot-rating-label" aria-invalid={invalid || undefined} aria-describedby={invalid ? 'spot-err-rating' : undefined}>
    {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" ref={(el) => { refs.current[n - 1] = el; }}
      aria-checked={value === n} aria-label={`${n} of 5`} tabIndex={value ? (value === n ? 0 : -1) : (n === 1 ? 0 : -1)}
      disabled={disabled} className={n <= value ? 'is-on' : ''} onClick={() => onChange(n)} onKeyDown={(e) => key(e, n)}
      data-testid={`button-rating-${n}`}><Star size={22} aria-hidden="true" /></button>)}
    <span className="spot-rating__text" aria-hidden="true">{value ? `${value} / 5` : 'Not rated'}</span>
  </div>;
}

function ImageSlot({ label, slot, disabled, needsPatient, onPick, onRemove, onRetry, testimonialId }) {
  const input = useRef(null);
  const id = `spot-img-${label.toLowerCase()}`;
  return <div className="spot-slot">
    <span className="spot-label" id={`${id}-label`}>{label} image <em>optional</em></span>
    <div className={`spot-slot__box${slot?.url || slot?.saved ? ' has-img' : ''}`}>
      {slot?.saved ? <SavedImage testimonialId={testimonialId} imageId={slot.id} label={`${label} saved image`} />
        : slot?.url ? <img src={slot.url} alt={`${label} preview (unsaved draft)`} />
        : <button type="button" className="spot-slot__pick" disabled={disabled || needsPatient} onClick={() => input.current?.click()} data-testid={`button-pick-${label.toLowerCase()}`}>
          <ImagePlus size={22} aria-hidden="true" /><span>{needsPatient ? 'Choose a patient first' : `Add ${label.toLowerCase()} image`}</span></button>}
      <input ref={input} id={id} type="file" accept={IMAGE_TYPES.join(',')} hidden aria-labelledby={`${id}-label`}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f); }} />
    </div>
    {slot && <div className="spot-slot__meta" role={slot.error ? 'alert' : 'status'}>
      <span>{slot.status === 'uploading' ? 'Uploading and scanning…' : slot.status === 'ready' ? 'Verified and ready' : slot.error}</span>
      {slot.status === 'failed' && slot.file && <button type="button" disabled={disabled} onClick={onRetry}><RotateCcw size={14} aria-hidden="true" /> Retry upload</button>}
      <button type="button" disabled={disabled || slot.status === 'uploading'} onClick={onRemove} data-testid={`button-remove-${label.toLowerCase()}`}><Trash2 size={14} aria-hidden="true" /> Remove</button>
    </div>}
  </div>;
}

export default function TestimonialForm({ onSaved, onClose, initialRecord = null }) {
  const [, navigate] = useLocation();
  const confirm = usePlatformConfirm();
  const [draft, setDraft] = useState(() => initialRecord ? Object.fromEntries(Object.keys(EMPTY).map((key) => [key, initialRecord[key] ?? EMPTY[key]])) : EMPTY);
  const [images, setImages] = useState(() => Object.fromEntries(['before', 'after'].map((slot) => [slot,
    initialRecord?.[`${slot}ImageId`] ? { id: initialRecord[`${slot}ImageId`], status: 'ready', saved: true } : null])));
  const [errors, setErrors] = useState({});
  const [today, setToday] = useState(kolkataDay);
  // phase: editing | submitting | uncertain | checking | saved
  const [phase, setPhase] = useState('editing');
  const [notice, setNotice] = useState('');
  const [consent, setConsent] = useState({ available: null, error: '' });
  const [capabilityAttempt, setCapabilityAttempt] = useState(0);
  const contacts = useDoctorContacts();
  const [savedDesign, setSavedDesign] = useState({ data: null, error: '', attempt: 0 });
  const retainsIdentity = Boolean(initialRecord?.templateId);
  useEffect(() => {
    if (!retainsIdentity) return undefined;
    const ctrl = new AbortController();
    setSavedDesign((s) => ({ ...s, data: null, error: '' }));
    getPresentation(initialRecord.id, ctrl.signal).then((data) => {
      if (ctrl.signal.aborted) return;
      if (data.version !== initialRecord.version || data.disclosureHash !== initialRecord.disclosureHash) {
        throw new Error('The saved design changed. Your draft is kept; reopen the latest testimonial before saving.');
      }
      setSavedDesign((s) => ({ ...s, data }));
    }).catch((e) => {
      if (!ctrl.signal.aborted) setSavedDesign((s) => ({ ...s, error: errorText(e, 'The saved disclosure identity could not be loaded. Retry before previewing or saving a design.') }));
    });
    return () => ctrl.abort();
  }, [retainsIdentity, initialRecord?.id, initialRecord?.version, initialRecord?.disclosureHash, savedDesign.attempt]);
  const savedPhotos = usePhotoUrls(initialRecord?.id, ['before', 'after']
    .filter((slot) => images[slot]?.id && !images[slot]?.file)
    .map((slot) => ({ id: images[slot].id, slot })));
  const preview = {
    ...(retainsIdentity ? savedDesign.data : contacts.data),
    approved: false, // An editor preview is never the previously approved output.
    layoutVersion: retainsIdentity ? savedDesign.data?.layoutVersion : 'spotlight-layout-v2',
    patientName: retainsIdentity ? savedDesign.data?.patientName : draft.patient?.name || '[Patient name]',
    text: draft.text.trim() || '[Testimonial text]',
    photos: ['before', 'after'].flatMap((slot) => {
      const selected = images[slot];
      if (selected?.status !== 'ready') return [];
      const url = selected.url || savedPhotos.find((p) => p.slot === slot)?.url;
      return selected.id ? [{ id: selected.id, slot, url: url || '' }] : [];
    }),
  };
  const frozen = useRef(null);
  const openPdfAfterSave = useRef(false);
  const busy = useRef(false);
  const completed = useRef(false);
  const everUncertain = useRef(false);
  const alive = useRef(true);
  const title = useRef(null);
  const patients = useRemoteChoices(searchPatients);
  const categories = useRemoteChoices(searchCategories);
  const urls = useRef(new Set());
  const locked = phase !== 'editing';
  const designIdentityAvailable = Boolean(retainsIdentity ? savedDesign.data : contacts.data);
  const dirty = phase !== 'saved' && (initialRecord
    ? Boolean(Object.entries(draft).some(([k, v]) => v !== (initialRecord[k] ?? EMPTY[k]))
      || ['before', 'after'].some((slot) => (images[slot]?.id || null) !== initialRecord[`${slot}ImageId`] || images[slot]?.file)
      || frozen.current)
    : Boolean(Object.entries(draft).some(([k, v]) => v !== EMPTY[k]) || images.before || images.after || frozen.current));

  useEffect(() => {
    const ctrl = new AbortController();
    setConsent({ available: null, error: '' });
    // Reuse the bounded, scoped listing contract, including its empty-page
    // capability. Do not attempt presentation/history requests to discover it.
    listTestimonials({ limit: 1 }, ctrl.signal)
      .then((data) => { if (!ctrl.signal.aborted) setConsent({ available: data.consentAvailable, error: '' }); })
      .catch((e) => { if (!ctrl.signal.aborted) setConsent({ available: null, error: errorText(e, 'Consent availability could not be confirmed.') }); });
    return () => ctrl.abort();
  }, [capabilityAttempt]);

  useEffect(() => {
    const tick = () => setToday(kolkataDay());
    const t = setInterval(tick, 60000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, []);
  useEffect(() => {
    alive.current = true;
    title.current?.focus();
    return () => { alive.current = false; urls.current.forEach((u) => URL.revokeObjectURL(u)); };
  }, []);
  const askRef = useRef(null);
  askRef.current = async (request) => {
    if (busy.current) { setNotice('Keep this draft open while the submission is being confirmed.'); return; }
    const msg = frozen.current ? 'This testimonial may already be saved. Leaving loses this draft and its retry identity. Check saved status first, or review saved records before creating any replacement.' : 'Discard this unsaved testimonial draft and leave?';
    if (await confirm(msg, { actionLabel: 'Discard draft' })) { release.current?.(); continueNavigation(request, navigate); }
  };
  const release = useRef(null);
  useEffect(() => {
    if (!dirty) return undefined;
    const off = setNavigationGuard((req) => { void askRef.current(req); return true; });
    const beforeUnload = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    release.current = off;
    return () => { off(); release.current = null; window.removeEventListener('beforeunload', beforeUnload); };
  }, [dirty]);

  const set = (k, v) => { setDraft((d) => ({ ...d, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); };
  function dropImage(which) {
    setImages((s) => { if (s[which]?.url) { URL.revokeObjectURL(s[which].url); urls.current.delete(s[which].url); } return { ...s, [which]: null }; });
  }
  function choosePatient(id) {
    const p = patients.items.find((x) => x.id === id) || (draft.patient?.id === id ? draft.patient : null);
    if (!p) return;
    if (draft.patient && draft.patient.id !== p.id) { dropImage('before'); dropImage('after'); }
    set('patient', p);
  }
  async function upload(which, file, previous) {
    if (!draft.patient) return;
    if (!IMAGE_TYPES.includes(file.type)) { setImages((s) => ({ ...s, [which]: { status: 'failed', error: 'Use a JPEG, PNG or WebP image.' } })); return; }
    if (!file.size || file.size > MAX_IMAGE) { setImages((s) => ({ ...s, [which]: { status: 'failed', error: 'Choose a nonempty image up to 5 MiB.' } })); return; }
    const url = previous?.url || URL.createObjectURL(file); urls.current.add(url);
    const patientId = draft.patient.id;
    setImages((s) => ({ ...s, [which]: { file, url, status: 'uploading' } }));
    try {
      const res = await uploadImage(patientId, file);
      if (!alive.current) return;
      if (res?.state !== 'verified' || res?.scannerStatus !== 'clean') throw new Error('Image was not verified clean.');
      setImages((s) => s[which]?.url === url ? { ...s, [which]: { file, url, status: 'ready', id: res.id, patientId } } : s);
    } catch (e) {
      if (!alive.current) return;
      const msg = e?.status === 503 ? 'Image storage or scanning is unavailable right now.' : errorText(e, 'Upload failed. Your draft is kept.');
      setImages((s) => s[which]?.url === url ? { ...s, [which]: { file, url, status: 'failed', error: msg } } : s);
    }
  }
  function validate() {
    const e = {};
    if (!draft.patient) e.patient = 'Choose a saved patient.';
    if (!DOSES.includes(draft.dosage)) e.dosage = 'Choose a dosage.';
    if (!draft.category) e.category = 'Choose an Allergen Category.';
    if (!OUTCOMES.includes(draft.outcome)) e.outcome = 'Choose an outcome.';
    if (!draft.text.trim() || !/[\p{L}\p{N}]/u.test(draft.text)) e.text = 'Write meaningful testimonial text, not symbols alone.';
    if (draft.comments.trim() && !/[\p{L}\p{N}]/u.test(draft.comments)) e.comments = 'Use meaningful comments, not symbols alone.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || Number.isNaN(Date.parse(draft.date))
        || new Date(`${draft.date}T00:00:00Z`).toISOString().slice(0, 10) !== draft.date) e.date = 'Enter a valid date.';
    else if (draft.date > today) e.date = 'Date cannot be after today (Asia/Kolkata).';
    if (!Number.isInteger(draft.rating) || draft.rating < 1 || draft.rating > 5) e.rating = 'Choose a rating from 1 to 5.';
    if (Object.values(images).some((s) => s && (s.status !== 'ready' || !s.id))) e.images = 'An image failed or is still uploading. Retry or remove it before submitting.';
    return e;
  }
  async function send() {
    if (busy.current || completed.current || !frozen.current) return;
    const body = frozen.current;
    busy.current = true;
    setPhase('submitting'); setNotice('');
    try {
      const record = initialRecord ? await editTestimonial(initialRecord.id, body) : await submitTestimonial(body);
      if (!matchesBody(record, body)) throw Object.assign(new Error('Saved reply does not match this unchanged submission.'), { ambiguous: true });
      if (!alive.current) return;
      completed.current = true; setPhase('saved');
      frozen.current = null; release.current?.(); onSaved(record, { openPdf: openPdfAfterSave.current });
    } catch (e) {
      if (!alive.current) return;
      if (completed.current) { setNotice('Testimonial saved. Return to Testimonials to view the saved entry; do not submit a replacement.'); return; }
      if (e?.ambiguous || everUncertain.current || e?.code === 'spotlight_request_conflict') {
        everUncertain.current = true;
        setPhase('uncertain'); setNotice(`${e?.message || 'The submission outcome remains unconfirmed.'} Check saved status, or retry only the identical submission. Editing stays paused; session or assignment errors do not prove a previous save failed.`); return;
      }
      frozen.current = null; setPhase('editing');
      if (e?.code === 'spotlight_consent_unavailable') setConsent({ available: false, error: '' });
      setNotice(e?.code === 'spotlight_consent_unavailable' ? errorText(e, 'Saved designs are unavailable. Your draft is kept.')
        : e?.status === 409 ? 'This submission conflicts with a saved record and was not saved. Review the draft and submit again.'
        : e?.status === 403 || e?.status === 404 ? 'This patient is no longer assigned to you or the category is unavailable. Nothing was saved.'
        : errorText(e, 'The testimonial was not saved. Your draft is kept.'));
    } finally { busy.current = false; }
  }
  function submit(ev) {
    ev.preventDefault();
    if (locked || busy.current || frozen.current) return;
    if (draft.templateId && consent.available !== true) {
      setNotice('Saved designs are unavailable until consent persistence is confirmed. Keep this draft, retry availability, or explicitly continue without a design.');
      return;
    }
    if (draft.templateId && retainsIdentity && !savedDesign.data) {
      setNotice('Load the existing saved disclosure before saving changes with a design. Your draft is kept.');
      return;
    }
    if (draft.templateId && !retainsIdentity && !contacts.data) {
      setNotice('Load the saved Doctor Master contacts before saving this design, or choose later.');
      return;
    }
    openPdfAfterSave.current = ev.nativeEvent?.submitter?.value === 'open-pdf';
    const e = validate(); setErrors(e);
    if (Object.keys(e).length) { setNotice('Please fix the highlighted fields.'); requestAnimationFrame(() => document.querySelector('.spot-form [aria-invalid="true"]')?.focus()); return; }
    frozen.current = Object.freeze({
      requestId: newRequestId(), patientId: draft.patient.id, categoryId: draft.category.id, dosage: draft.dosage,
      outcome: draft.outcome, text: draft.text.trim(), comments: draft.comments.trim(), date: draft.date, rating: draft.rating,
      beforeImageId: images.before?.id || null, afterImageId: images.after?.id || null,
      templateId: draft.templateId || null,
      ...(initialRecord ? { expectedVersion: initialRecord.version, expectedDisclosureHash: initialRecord.disclosureHash } : {}),
    });
    void send();
  }
  async function reconcile() {
    if (busy.current || completed.current || !frozen.current) return;
    busy.current = true;
    setPhase('checking'); setNotice('');
    try {
      const res = initialRecord ? await reconcileEdit(initialRecord.id, frozen.current.requestId) : await reconcileTestimonial(frozen.current.requestId);
      if (!alive.current) return;
      if (res?.state === 'saved' && res.item && !matchesBody(res.item, frozen.current)) {
        setPhase('uncertain'); setNotice('A record exists for this submission ID but does not match this draft. Nothing will be retried automatically; contact support before resubmitting.'); return;
      }
      if (res?.state === 'saved' && res.item) {
        completed.current = true; setPhase('saved');
        frozen.current = null; release.current?.(); onSaved(res.item, { openPdf: openPdfAfterSave.current }); return;
      }
      setPhase('uncertain'); setNotice('No saved record found yet. That does not prove it failed; you may retry the identical submission or check again shortly.');
    } catch (e) {
      if (!alive.current) return;
      if (completed.current) { setNotice('Testimonial saved. Return to Testimonials to view the saved entry; do not submit a replacement.'); return; }
      setPhase('uncertain'); setNotice(errorText(e, 'Status check failed. The draft remains frozen; try again.'));
    } finally { busy.current = false; }
  }
  async function cancel() {
    if (busy.current) return;
    if (!dirty || await confirm(frozen.current ? 'This testimonial may already be saved. Discarding loses its retry identity. Review saved records before creating any replacement. Discard anyway?' : 'Discard this unsaved testimonial draft?', { actionLabel: 'Discard draft' })) {
      release.current?.(); onClose();
    }
  }
  const duration = draft.patient ? registrationDuration(draft.patient.registeredAt, today) : null;
  const err = (k) => errors[k] ? <p className="spot-err" id={`spot-err-${k}`}>{errors[k]}</p> : null;
  const pLabel = (p) => `${p.name} · ${p.code}`;

  return <div className="spot">
    <div className="admin-page-head spot-head">
      <div><p className="spot-eyebrow">Customer Spotlight</p><h1 id="spot-form-title" tabIndex={-1} ref={title}>{initialRecord ? 'Edit Testimonial' : 'Add Testimonial'}</h1></div>
      <button type="button" className="admin-button admin-button--secondary" disabled={phase === 'submitting' || phase === 'checking'} onClick={cancel} data-testid="button-back-testimonials"><ArrowLeft size={16} aria-hidden="true" /> Back to Testimonials</button>
    </div>
    {initialRecord && <p className="spot-notice is-warn">Editing saved revision {initialRecord.version}. The Patient and creating Doctor cannot change. Changes to patient-reviewed text, photos or design require a fresh consent request and remove prior marketing approval for the changed content. Comments and other undisclosed metadata do not create a new patient decision. Nothing is emailed automatically.</p>}
    <form className="spot-form" onSubmit={submit} noValidate aria-labelledby="spot-form-title" data-testid="form-testimonial">
    <fieldset disabled={locked} className="spot-grid">
      <div className="spot-field spot-span-2">
        <label className="spot-label" htmlFor="spot-patient">Patient <b aria-hidden="true">*</b></label>
        <SearchableControl id="spot-patient" name="patient" label="Patient" value={draft.patient?.id ?? ''} required invalid={Boolean(errors.patient)}
          selectedLabel={draft.patient ? pLabel(draft.patient) : ''} placeholder="Search your saved patients"
          choices={patients.items.map((p) => ({ value: p.id, label: pLabel(p) }))} onChange={choosePatient} onSearch={patients.search}
          loading={patients.loading} describedBy={errors.patient ? 'spot-err-patient' : 'spot-patient-help'} disabled={locked || Boolean(initialRecord)}
          feedback={patients.error || (patients.loading ? 'Searching…' : patients.capped ? 'Showing the first 100 matches. Refine your search.' : patients.partial ? 'Showing a partial page. Refine your search or load more.' : '')}
          action={patients.error ? { label: 'Retry', run: patients.retry } : patients.cursor ? { label: 'Load more patients', run: patients.more, pending: patients.loading } : undefined}
          testId="select-patient" />
        <p className="spot-help" id="spot-patient-help">{initialRecord ? 'Original saved Patient, retained for this testimonial. Current assignment is checked again when saving.' : <>Only patients currently assigned to you. <Link href="/doctor/patients/new" className="spot-inline-link" data-testid="link-add-patient"><UserPlus size={14} aria-hidden="true" /> Add Patient</Link></>}</p>
        {err('patient')}
      </div>
      <div className="spot-field spot-span-2 spot-duration" aria-live="polite">
        <span className="spot-label" id="spot-duration-label">Time since patient registration</span>
        <output aria-labelledby="spot-duration-label" data-testid="text-duration">
          {!draft.patient ? 'Choose a patient to calculate' : duration ? duration.text : 'Unavailable — no usable registration date on record'}
        </output>
        <span className="spot-help">{duration ? `From registration on ${duration.from} to today, ${today} (Asia/Kolkata). Not treatment duration.` : 'Calculated from the saved registration timestamp to the current Kolkata day.'}</span>
      </div>
      <div className="spot-field">
        <label className="spot-label" htmlFor="spot-dosage">Dosage <b aria-hidden="true">*</b></label>
        <select id="spot-dosage" className="spot-input" value={draft.dosage} onChange={(e) => set('dosage', e.target.value)} aria-invalid={Boolean(errors.dosage)} aria-describedby={errors.dosage ? 'spot-err-dosage' : undefined} required data-testid="select-dosage">
          <option value="">Choose dosage</option>{DOSES.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>{err('dosage')}
      </div>
      <div className="spot-field">
        <label className="spot-label" htmlFor="spot-category">Allergen Category <b aria-hidden="true">*</b></label>
        <SearchableControl id="spot-category" name="category" label="Allergen Category" value={draft.category?.id ?? ''} required invalid={Boolean(errors.category)}
          selectedLabel={draft.category?.name || ''} placeholder="Search categories" disabled={locked}
          choices={categories.items.map((c) => ({ value: c.id, label: c.name }))}
          onChange={(id) => { const c = categories.items.find((x) => x.id === id); if (c) set('category', c); }} onSearch={categories.search}
          loading={categories.loading} describedBy={errors.category ? 'spot-err-category' : undefined}
          feedback={categories.error || (categories.loading ? 'Searching…' : categories.capped ? 'Showing the first 100 matches. Refine your search.' : '')}
          action={categories.error ? { label: 'Retry', run: categories.retry } : categories.cursor ? { label: 'Load more categories', run: categories.more, pending: categories.loading } : undefined}
          testId="select-category" />{err('category')}
      </div>
      <fieldset className="spot-field spot-span-2 spot-outcomes" aria-describedby={errors.outcome ? 'spot-err-outcome' : undefined}>
        <legend className="spot-label">Outcome <b aria-hidden="true">*</b></legend>
        <div className="spot-chips">{OUTCOMES.map((o) => <label key={o} className={`spot-chip-opt spot-chip--${o.toLowerCase()}${draft.outcome === o ? ' is-on' : ''}`}>
          <input type="radio" name="outcome" value={o} required checked={draft.outcome === o} onChange={() => set('outcome', o)} aria-invalid={Boolean(errors.outcome)} data-testid={`radio-outcome-${o.toLowerCase()}`} />{o}</label>)}</div>
        {err('outcome')}
      </fieldset>
      <div className="spot-field">
        <label className="spot-label" htmlFor="spot-date">Testimonial date <b aria-hidden="true">*</b></label>
        <input id="spot-date" type="date" className="spot-input" max={today} value={draft.date} onChange={(e) => set('date', e.target.value)} aria-invalid={Boolean(errors.date)} aria-describedby={errors.date ? 'spot-err-date' : undefined} required data-testid="input-date" />
        {err('date')}
      </div>
      <div className="spot-field">
        <span className="spot-label" id="spot-rating-label">Rating <b aria-hidden="true">*</b></span>
        <RatingInput value={draft.rating} onChange={(n) => set('rating', n)} disabled={locked} invalid={Boolean(errors.rating)} />
        {err('rating')}
      </div>
      <div className="spot-field spot-span-2">
        <label className="spot-label" htmlFor="spot-text">Testimonial <b aria-hidden="true">*</b></label>
        <textarea id="spot-text" className="spot-input" rows={4} maxLength={8000} value={draft.text} onChange={(e) => set('text', e.target.value)} placeholder="Record the patient’s shared experience" aria-invalid={Boolean(errors.text)} aria-describedby={errors.text ? 'spot-err-text' : undefined} required data-testid="input-text" />
        {err('text')}
      </div>
      <div className="spot-field spot-span-2">
        <label className="spot-label" htmlFor="spot-comments">Comments <em>optional</em></label>
        <textarea id="spot-comments" className="spot-input" rows={2} maxLength={4000} value={draft.comments} onChange={(e) => set('comments', e.target.value)} aria-invalid={Boolean(errors.comments)} aria-describedby={errors.comments ? 'spot-err-comments' : undefined} data-testid="input-comments" />{err('comments')}
      </div>
      <div className="spot-span-2 spot-slots">
        {['before', 'after'].map((w) => <ImageSlot key={w} label={w === 'before' ? 'Before' : 'After'} slot={images[w]} testimonialId={initialRecord?.id} disabled={locked} needsPatient={!draft.patient}
          onPick={(f) => { dropImage(w); void upload(w, f); }} onRemove={() => dropImage(w)} onRetry={() => upload(w, images[w].file, images[w])} />)}
        {errors.images && <p className="spot-err spot-span-2">{errors.images}</p>}
      </div>
      <fieldset className="spot-field spot-span-2 spt-form">
        <legend className="spot-label">Presentation design <em>optional</em></legend>
        <p className="spot-help">{consent.available === true
          ? 'Choose one of your Settings templates now, or later from the saved entry. A design is presentation only; it is not marketing permission. After saving, use Design & PDF on the saved testimonial to download its PDF.'
          : consent.available === false
            ? 'Consent persistence is not active. Save the testimonial without a design; saved designs, PDFs, requests and history are unavailable.'
            : consent.error || 'Confirming consent availability. Optional saved designs and PDFs are unavailable until confirmed.'}
          {initialRecord && ' Verified saved and newly selected photos are shown where the design supports images.'}</p>
        <DoctorContactsStatus contacts={contacts} disabled={locked} />
        {retainsIdentity && <p className="spot-help">This editor retains the existing disclosure’s Doctor contacts, Patient name and layout, even if Master contacts changed. Use the separate saved-record Design action to explicitly adopt current contacts.</p>}
        {retainsIdentity && !savedDesign.data && <div className="spot-notice" role={savedDesign.error ? 'alert' : 'status'}>
          {savedDesign.error || 'Loading the existing saved disclosure for this edit…'}
          {savedDesign.error && <button type="button" className="admin-button admin-button--secondary" disabled={locked}
            onClick={() => setSavedDesign((s) => ({ ...s, attempt: s.attempt + 1 }))}>Retry saved disclosure</button>}
        </div>}
        {consent.error && <button type="button" className="admin-button admin-button--secondary" disabled={locked} onClick={() => setCapabilityAttempt((n) => n + 1)}>Retry availability</button>}
        {(consent.available !== true || !designIdentityAvailable) && draft.templateId && <button type="button" className="admin-button admin-button--secondary" disabled={locked} onClick={() => set('templateId', null)}>Continue without a design</button>}
        {designIdentityAvailable ? <TemplatePicker allowNone value={draft.templateId} disabled={locked || consent.available !== true} onChange={(v) => set('templateId', v)} name="spot-new-template"
          data={preview} /> : <p className="spot-help">Design previews are unavailable until the authoritative contact snapshot loads. Your template choice is kept.</p>}
        {draft.templateId && designIdentityAvailable && <div className="spc-stage" aria-live="polite" data-testid="preview-new-template">
          <StoryTemplate id={draft.templateId} watermark data={{ ...preview,
            photos: storyTemplate(draft.templateId)?.photos ? preview.photos : [] }} />
        </div>}
      </fieldset>
      <p className="spot-help spot-span-2">Optional Before and After images: verified JPEG, PNG or WebP, up to 5 MiB each. Private storage and a clean malware scan are required.</p>
    </fieldset>
    {notice && <div className={`spot-notice${phase === 'uncertain' ? ' is-warn' : ''}`} role="alert" data-testid="status-form">{notice}</div>}
    <div className="spot-form__actions">
      {phase === 'saved' ? <>
        <p role="status">Testimonial saved.</p>
        <button type="button" className="admin-button" onClick={onClose}>Return to Testimonials</button>
      </> : phase === 'uncertain' || phase === 'checking' ? <>
        <button type="button" className="admin-button admin-button--secondary" disabled={phase === 'checking'} onClick={reconcile} data-testid="button-check-status">{phase === 'checking' ? 'Checking…' : 'Check saved status'}</button>
        <button type="button" className="admin-button" disabled={phase === 'checking'} onClick={() => void send()} data-testid="button-retry-same">Retry identical submission</button>
      </> : <>
        <button type="button" className="admin-button admin-button--secondary" onClick={cancel} disabled={phase === 'submitting'} data-testid="button-cancel">Cancel</button>
        <button type="submit" value="open-pdf" className="admin-button admin-button--secondary"
          disabled={consent.available !== true || !draft.templateId || phase === 'submitting' || Object.values(images).some((s) => s && s.status !== 'ready')}
          data-testid="button-save-open-pdf">Save and open PDF</button>
        <button type="submit" className="admin-button" disabled={phase === 'submitting' || Object.values(images).some((s) => s && s.status !== 'ready')} data-testid="button-submit">{phase === 'submitting' ? 'Saving…' : initialRecord ? 'Save changes' : 'Submit testimonial'}</button>
      </>}
    </div>
    </form>
  </div>;
}
