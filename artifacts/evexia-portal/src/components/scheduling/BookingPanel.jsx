import { useEffect, useRef, useState } from 'react';
import { allergyScheduleRequest } from '../../auth/adminSession.js';
import { istDayKey, istTime, longDate, newRequestId, todayIst, validRecord } from './schedulingUtils.js';
import useConfirmedNavigation from '../../auth/useConfirmedNavigation.js';
import Dialog from '../admin/Dialog.jsx';

// Doctor booking form. A submitted body is frozen with its request_id until resolved;
// no new booking can start while a prior submission is unresolved.
export default function BookingPanel({ open, onClose, returnFocusRef, live, defaultDate, onSaved, opts, loadOptions }) {
  const [form, setForm] = useState({ patient: '', mr: '', date: '', time: '' });
  const [errors, setErrors] = useState({});
  const [frozen, setFrozen] = useState(null);
  const [phase, setPhase] = useState('idle'); // idle | sending | unresolved | checking | absent | saved | failed
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(null);
  const operation = useRef(false);
  const onSavedRef = useRef(onSaved); onSavedRef.current = onSaved;
  const navigation = useRef(null);
  navigation.current = {
    dirty: Object.values(form).some(Boolean),
    uncertain: !!frozen,
    busy: phase === 'sending' || phase === 'checking',
  };
  useConfirmedNavigation(() => navigation.current, (s) => s.uncertain
    ? 'Leave this unresolved booking? Its save may still complete. Leaving discards this tab’s request reference. Review saved schedules before starting another booking.'
    : 'Discard this unsaved Allergy Test booking and leave?',
  undefined, { actionLabel: (s) => s.uncertain ? 'Leave unresolved booking' : 'Discard draft' });
  useEffect(() => {
    const beforeUnload = (event) => {
      const state = navigation.current;
      if (!state.dirty && !state.uncertain && !state.busy) return;
      event.preventDefault(); event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, []);

  const locked = !!frozen;
  const set = (k) => (e) => { if (!locked) { setForm((f) => ({ ...f, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: '' })); } };
  const hasChoices = opts.hasData && opts.mr && opts.venue && opts.patients.length > 0;
  const ready = live && opts.verified && !opts.loading && !opts.error && hasChoices;

  async function send(body, retry = false) {
    if (operation.current || !live) return;
    operation.current = true;
    setPhase('sending'); setMessage('');
    try {
      const rec = await allergyScheduleRequest('', { method: 'POST', body });
      if (!validRecord(rec)) throw Object.assign(new Error('The save response could not be verified.'), { ambiguous: true });
      done(rec);
    } catch (e) {
      if (e?.ambiguous) { setPhase('unresolved'); setMessage(e.message); return; }
      // A retry of an unresolved request stays frozen: only Check status can resolve it.
      if (retry) { setPhase('unresolved'); setMessage(`${e?.message || 'The retry was not accepted.'} Check status before doing anything else.`); return; }
      // Definitive rejection of a first send: nothing was saved; release the body for editing.
      setFrozen(null); setPhase('failed'); setMessage(e?.message || 'The booking was not saved.');
    } finally { operation.current = false; }
  }
  function done(rec) {
    setFrozen(null); setSaved(rec); setPhase('saved'); setMessage('');
    setForm({ patient: '', mr: '', date: '', time: '' });
    onSavedRef.current(rec);
  }
  function submit(e) {
    e.preventDefault();
    if (!live || operation.current || locked || frozen || !ready) return;
    const x = {};
    if (!opts.patients.some((p) => p.id === form.patient)) x.patient = 'Select a currently available patient.';
    if (form.mr !== opts.mr.id) x.mr = 'Select the linked MR for this test.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) x.date = 'Select a date (IST).';
    else if (form.date < todayIst()) x.date = 'Select today or a future date.';
    if (!/^\d{2}:\d{2}$/.test(form.time)) x.time = 'Select a time (IST).';
    else if (Date.parse(`${form.date}T${form.time}:00+05:30`) <= Date.now()) x.time = 'Select a future time in IST.';
    setErrors(x);
    if (Object.keys(x).length) return;
    const id = newRequestId();
    if (!id) { setPhase('failed'); setMessage('This browser cannot create a safe request key. Use a current browser.'); return; }
    const body = Object.freeze({ request_id: id, patient_id: form.patient, mr_id: form.mr, scheduled_at: `${form.date}T${form.time}:00+05:30` });
    setFrozen(body); setSaved(null);
    void send(body);
  }
  async function check() {
    if (!frozen || !live || operation.current) return;
    operation.current = true;
    setPhase('checking');
    try {
      const r = await allergyScheduleRequest(`/requests/${frozen.request_id}`);
      if (r?.state === 'committed' && validRecord(r.appointment)) done(r.appointment);
      else if (r?.state === 'absent') { setPhase('absent'); setMessage('No saved booking was found for this request yet. It may still arrive. You can retry the same request; a new booking stays blocked until this is resolved.'); }
      else { setPhase('unresolved'); setMessage('Status could not be verified. Check again.'); }
    } catch (e) { setPhase('unresolved'); setMessage(e?.message || 'Status could not be checked. Check again.'); }
    finally { operation.current = false; }
  }

  const pname = (id) => opts.patients.find((p) => p.id === id)?.name || 'Selected patient';
  const busy = phase === 'sending' || phase === 'checking';

  // Keep this component (and its navigation guard) mounted while only the dialog
  // is hidden. Closing never discards the draft or creates a new request key.
  if (!open) return null;
  function close() {
    if (operation.current || navigation.current.uncertain || navigation.current.busy) return;
    onClose();
  }
  function containFallbackFocus(event) {
    // The shared dialog focuses its container when saving disables a field.
    // Contain Tab from that fallback too, without changing other dialogs.
    if (event.key !== 'Tab' || event.defaultPrevented || !event.target.matches('.sch-book-dialog')) return;
    const controls = [...event.target.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled)')]
      .filter((node) => !node.closest('[inert]') && node.getClientRects().length > 0);
    event.preventDefault();
    (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
  }

  return <div onKeyDownCapture={containFallbackFocus}><Dialog title="Book Allergy Test" eyebrow="Schedule Allergy Test" className="sch-book-dialog"
    onClose={close} dismissDisabled={busy || locked} returnFocusRef={returnFocusRef}>
    <div className="sch-book-dialog__body">
    {!live && <p className="sch-note" role="status">Session is being verified. Your draft and request reference are kept; booking is paused.</p>}
    <p className="sch-meta">Closing keeps your unsaved draft in this tab while you stay on this page. Unresolved bookings must be checked before closing.</p>
    <div className="sch-book" inert={!live ? true : undefined}>
    <p className="sch-meta">For your assigned Patient, with your linked MR. Date and time are IST (UTC+05:30).</p>
    {opts.loading && <p className="sch-meta" role="status">{opts.more ? 'Loading more Patients…' : 'Checking booking options…'}{opts.hasData ? ' Previous options are not currently verified; your draft is kept.' : ''}</p>}
    {opts.error && <div className="sch-error" role="alert"><p>{opts.error}</p>
      {opts.failure === 'unavailable' && <p>Scheduling service unavailable. Booking eligibility could not be verified. Ask an administrator to review service availability.</p>}
      <button type="button" className="admin-button" disabled={!live || opts.loading} onClick={() => loadOptions(0)} data-testid="button-retry-options">Retry booking options</button></div>}
    {(opts.error || !live) && <p className="sch-note">{opts.hasData ? 'Previous booking options are not currently verified. Your draft is kept; booking is paused.' : 'Booking options unavailable. Patient and MR eligibility has not been checked.'}</p>}
    {live && opts.verified && !opts.loading && !opts.error && !hasChoices && <div className="sch-guide" role="status" data-testid="text-booking-prerequisites">
          <p><strong>Booking is not available yet.</strong></p>
          <ul>
            {!opts.mr && <li>No active MR is linked to your Doctor account. Ask an administrator to link one.</li>}
            {!opts.venue && <li>No test venue is configured. Ask an administrator to set it.</li>}
            {opts.patients.length === 0 && <li>You have no active assigned patients. Add a Patient in Patient Master or ask an administrator to review assignments.</li>}
            {opts.guidance.map((g) => <li key={g}>{g}</li>)}
          </ul>
        </div>}
    {hasChoices && <form onSubmit={submit} noValidate>
            {opts.guidance.length > 0 && <ul className="sch-guidance">{opts.guidance.map((g) => <li key={g}>{g}</li>)}</ul>}
            <fieldset disabled={!ready || locked} className="sch-fields">
              <label className="sch-field"><span>Patient <em>required</em></span>
                <select value={form.patient} onChange={set('patient')} aria-invalid={!!errors.patient} data-testid="select-patient">
                  <option value="">Select a patient</option>
                  {opts.patients.map((p) => <option key={p.id} value={p.id}>{p.name}{p.code ? ` (${p.code})` : ''}</option>)}
                </select>
                {errors.patient && <small role="alert">{errors.patient}</small>}
              </label>
              {opts.patients.length < opts.total && <button type="button" className="admin-button admin-button--secondary sch-small" onClick={() => loadOptions(opts.patients.length)} disabled={opts.loading} data-testid="button-more-patients">
                {opts.more ? 'Loading…' : `Load more patients (${opts.patients.length} of ${opts.total})`}</button>}
              <label className="sch-field"><span>MR <em>required</em></span>
                <select value={form.mr} onChange={set('mr')} aria-invalid={!!errors.mr} data-testid="select-mr">
                  <option value="">Select MR</option>
                  <option value={opts.mr.id}>{opts.mr.name}</option>
                </select>
                {errors.mr && <small role="alert">{errors.mr}</small>}
              </label>
              <div className="sch-row">
                <label className="sch-field"><span>Date (IST) <em>required</em></span>
                  <input type="date" required min={todayIst()} value={form.date || ''} onChange={set('date')} onFocus={() => { if (!form.date && !locked) setForm((f) => ({ ...f, date: defaultDate })); }} aria-invalid={!!errors.date} data-testid="input-date" />
                  {errors.date && <small role="alert">{errors.date}</small>}
                </label>
                <label className="sch-field"><span>Time (IST) <em>required</em></span>
                  <input type="time" required value={form.time} onChange={set('time')} aria-invalid={!!errors.time} data-testid="input-time" />
                  {errors.time && <small role="alert">{errors.time}</small>}
                </label>
              </div>
              <label className="sch-field"><span>Venue</span>
                <input type="text" readOnly value={opts.venue} aria-readonly="true" data-testid="text-venue" />
              </label>
            </fieldset>
            {!locked && <button type="submit" className="admin-button sch-submit" disabled={!ready || busy} data-testid="button-book">Book Allergy Test</button>}
          </form>}

    {frozen && <div className="sch-error" role="alert" data-testid="status-booking-unresolved">
      <p><strong>{phase === 'sending' ? 'Saving…' : phase === 'checking' ? 'Checking status…' : 'Booking not yet confirmed'}</strong></p>
      <p>{pname(frozen.patient_id)}, {longDate(frozen.scheduled_at.slice(0, 10))} at {istTime(frozen.scheduled_at)} IST. Details are locked until this request is resolved. Avoid leaving or reloading this tab while the save is unchecked.</p>
      {message && <p>{message}</p>}
      {!busy && <div className="sch-actions">
        <button type="button" className="admin-button" disabled={!live} onClick={check} data-testid="button-check-request">Check status</button>
        {phase === 'absent' && <button type="button" className="admin-button admin-button--secondary" disabled={!live} onClick={() => send(frozen, true)} data-testid="button-retry-same">Retry same request</button>}
      </div>}
    </div>}
    {phase === 'failed' && !frozen && message && <p className="sch-error" role="alert">{message}</p>}
    {phase === 'saved' && saved && <p className="sch-ok" role="status" data-testid="status-booking-saved">
      Saved: {saved.patient_name}, {longDate(istDayKey(saved.scheduled_at))} at {istTime(saved.scheduled_at)} IST. Status when saved: {saved.status === 'pending' ? 'Pending confirmation' : 'Confirmed'}. Any notification is sent separately.</p>}
    </div>
    </div>
  </Dialog></div>;
}
