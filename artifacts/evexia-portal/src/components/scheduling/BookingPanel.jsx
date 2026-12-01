import { useCallback, useEffect, useRef, useState } from 'react';
import { allergyScheduleRequest } from '../../auth/adminSession.js';
import { UUID, istDayKey, istTime, longDate, newRequestId, todayIst, validRecord } from './schedulingUtils.js';
import useConfirmedNavigation from '../../auth/useConfirmedNavigation.js';

const LIMIT = 50;

// Doctor booking form. A submitted body is frozen with its request_id until resolved;
// no new booking can start while a prior submission is unresolved.
export default function BookingPanel({ live, defaultDate, onSaved }) {
  const [opts, setOpts] = useState({ loading: true, error: '', patients: [], total: 0, mr: null, venue: '', guidance: [], more: false });
  const [form, setForm] = useState({ patient: '', mr: '', date: '', time: '' });
  const [errors, setErrors] = useState({});
  const [frozen, setFrozen] = useState(null);
  const [phase, setPhase] = useState('idle'); // idle | sending | unresolved | checking | absent | saved | failed
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(null);
  const ctrl = useRef(null);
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

  const loadOptions = useCallback(async (offset) => {
    ctrl.current?.abort();
    const ac = new AbortController(); ctrl.current = ac;
    setOpts((o) => ({ ...o, loading: true, error: '', more: !!offset }));
    try {
      const d = await allergyScheduleRequest('/options', { params: { limit: LIMIT, offset }, signal: ac.signal });
      if (ac.signal.aborted) return;
      if (!d || !Array.isArray(d.patients) || !Number.isSafeInteger(d.total) || d.total < 0
          || d.limit !== LIMIT || d.offset !== offset || d.patients.length > LIMIT
          || d.patients.length !== Math.min(LIMIT, Math.max(0, d.total - offset))
          || new Set(d.patients.map((p) => p?.id)).size !== d.patients.length
          || typeof d.venue !== 'string'
          || d.patients.some((p) => typeof p?.id !== 'string' || !UUID.test(p.id) || typeof p.name !== 'string' || typeof p.code !== 'string')
          || (d.mr !== null && (typeof d.mr?.id !== 'string' || !UUID.test(d.mr.id) || typeof d.mr.name !== 'string'))) throw new Error('Booking options returned an invalid response. Retry.');
      setOpts((o) => {
        const base = offset ? o.patients : [];
        const seen = new Set(base.map((p) => p.id));
        if (offset && (d.total !== o.total || d.patients.some((p) => seen.has(p.id)))) {
          return { ...o, loading: false, more: false, error: 'Patient assignments changed. Refresh booking options from the start.' };
        }
        return { loading: false, error: '', more: false, patients: [...base, ...d.patients.filter((p) => !seen.has(p.id))], total: d.total,
          mr: d.mr, venue: typeof d.venue === 'string' ? d.venue : '', guidance: Array.isArray(d.guidance) ? d.guidance.filter((g) => typeof g === 'string').slice(0, 10) : [] };
      });
    } catch (e) {
      if (ac.signal.aborted) return;
      setOpts((o) => ({ ...o, loading: false, more: false, error: e?.message || 'Booking options could not be loaded. Retry.' }));
    }
  }, []);
  useEffect(() => { if (live) void loadOptions(0); return () => ctrl.current?.abort(); }, [live, loadOptions]);

  const locked = !!frozen;
  const set = (k) => (e) => { if (!locked) { setForm((f) => ({ ...f, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: '' })); } };
  const ready = !opts.loading && !opts.error && opts.mr && opts.venue && opts.patients.length > 0;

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

  return <section className="mrw-card sch-book" aria-labelledby="sch-book-h">
    <h2 id="sch-book-h">Book an Allergy Test</h2>
    <button type="button" className="admin-button admin-button--secondary" disabled={!live || opts.loading || locked}
      onClick={() => loadOptions(0)}>Refresh booking options</button>
    {opts.loading && !opts.more ? <div className="sch-skel" aria-hidden="true"><span /><span /><span /></div>
      : opts.error ? <div className="sch-error" role="alert"><p>{opts.error}</p>
        <button type="button" className="admin-button" onClick={() => loadOptions(0)} data-testid="button-retry-options">Retry</button></div>
        : !ready ? <div className="sch-guide" role="status" data-testid="text-booking-prerequisites">
          <p><strong>Booking is not available yet.</strong></p>
          <ul>
            {!opts.mr && <li>No active MR is linked to your Doctor account. Ask an administrator to link one.</li>}
            {!opts.venue && <li>No test venue is configured. Ask an administrator to set it.</li>}
            {opts.patients.length === 0 && <li>You have no active assigned patients. Add a Patient in Patient Master or ask an administrator to review assignments.</li>}
            {opts.guidance.map((g) => <li key={g}>{g}</li>)}
          </ul>
        </div>
          : <form onSubmit={submit} noValidate>
            {opts.guidance.length > 0 && <ul className="sch-guidance">{opts.guidance.map((g) => <li key={g}>{g}</li>)}</ul>}
            <fieldset disabled={!live || locked} className="sch-fields">
              <label className="sch-field"><span>Patient <em>required</em></span>
                <select value={form.patient} onChange={set('patient')} aria-invalid={!!errors.patient} data-testid="select-patient">
                  <option value="">Select a patient</option>
                  {opts.patients.map((p) => <option key={p.id} value={p.id}>{p.name}{p.code ? ` (${p.code})` : ''}</option>)}
                </select>
                {errors.patient && <small role="alert">{errors.patient}</small>}
              </label>
              {opts.patients.length < opts.total && <button type="button" className="admin-button admin-button--secondary sch-small" onClick={() => loadOptions(opts.patients.length)} disabled={opts.more} data-testid="button-more-patients">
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
            {!locked && <button type="submit" className="admin-button sch-submit" disabled={!live || busy} data-testid="button-book">Book Allergy Test</button>}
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
      Saved: {saved.patient_name}, {longDate(istDayKey(saved.scheduled_at))} at {istTime(saved.scheduled_at)} IST. Status {saved.status === 'pending' ? 'Pending confirmation' : 'Confirmed'}. Any notification is sent separately.</p>}
  </section>;
}
