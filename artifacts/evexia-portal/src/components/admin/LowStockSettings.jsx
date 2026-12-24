import { useEffect, useRef, useState } from 'react';
import { useAdminSession, useMountedAdminOwner } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import { loadLowStockSettings, saveLowStockSettings, reconcileLowStockSettings } from '../../services/serverLowStock.js';
import { configuration, sameConfiguration, validConfiguration, WEEKDAYS, nextRunLabel, formatRun, formatDay, scheduleLabel } from '../../services/lowStockSchedule.js';
import './LowStockSettings.css';

export default function LowStockSettings({ onGuardChange }) {
  const { user } = useAdminSession();
  const can = useResourceActions('setting_cron');
  const allowed = can.mountedRead;
  const owner = useMountedAdminOwner();
  const confirm = usePlatformConfirm();
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pending = useRef(null);
  const state = useRef({});
  const sequence = useRef(0);
  const dirty = Boolean(saved && draft) && JSON.stringify(draft) !== JSON.stringify(configuration(saved));
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setClock(new Date()), 60000); return () => clearInterval(timer); }, []);
  const edit = (values) => { setDraft((value) => ({ ...value, ...values })); setNotice(''); };
  state.current = { busy, dirty, phase };
  async function load(keep = false) {
    if (state.current.busy || pending.current) return;
    state.current.busy = true; setBusy(true); setError(''); setNotice('');
    const seq = ++sequence.current;
    try {
      const result = await loadLowStockSettings();
      if (seq !== sequence.current) return;
      setSaved(result);
      if (!keep) setDraft(configuration(result));
      setPhase(keep ? 'compare' : 'idle');
      if (keep) setNotice('Saved settings reloaded. Your edits are kept; compare before saving.');
    } catch (cause) {
      if (seq === sequence.current) setError(cause.message || 'Couldn’t load alert settings.');
    } finally {
      if (seq === sequence.current) { state.current.busy = false; setBusy(false); }
    }
  }
  useEffect(() => {
    pending.current = null; state.current.busy = false;
    setSaved(null); setDraft(null); setPhase('idle'); setError(''); setNotice('');
    if (allowed) load();
    return () => { sequence.current++; };
  }, [allowed, owner]);
  useEffect(() => {
    onGuardChange?.(async () => {
      if (state.current.busy) return false;
      if (pending.current) { setError('Check the unconfirmed save outcome before leaving.'); return false; }
      const ok = !state.current.dirty || await confirm('Discard unsaved Cron Jobs changes?');
      return ok && !state.current.busy && !pending.current;
    });
    return () => onGuardChange?.(null);
  }, [confirm, onGuardChange]);
  function uncertain(cause) {
    return cause?.ambiguous || !cause?.status || cause.status >= 500 || cause.status === 408;
  }
  async function save(event) {
    event.preventDefault();
    if (state.current.busy || pending.current || !saved || !dirty || phase === 'stale') return;
    const config = configuration(draft);
    if (!validConfiguration(config) || draft.additional_emails.some((email) => !email.trim())) {
      setError('Complete the schedule and enter valid emails (up to 20). Remove empty rows.'); return;
    }
    if (!await confirm('Save this schedule and recipient list? No test email is sent.')
        || state.current.busy || pending.current) return;
    const body = Object.freeze({ request_id: crypto.randomUUID(), expected_version: saved.version, ...config });
    pending.current = body; state.current.busy = true; setBusy(true); setError(''); setNotice('');
    const seq = ++sequence.current;
    try {
      const result = await saveLowStockSettings(body);
      if (seq !== sequence.current) return;
      pending.current = null; setSaved(result.saved); setDraft(configuration(result.saved)); setPhase('idle');
      setNotice('Saved. No email was sent.');
    } catch (cause) {
      if (seq !== sequence.current) return;
      if (uncertain(cause)) {
        setPhase('uncertain'); setError('Save outcome unknown. Your edit is kept. Check the outcome; nothing is resent automatically.');
      } else {
        pending.current = null;
        if (cause.status === 409) setPhase('stale');
        setError(cause.status === 422 ? 'Schedule or email list not accepted. Fix it and save again; your edits are kept.'
          : cause.message || 'Couldn’t save. Your edits are kept.');
      }
    } finally {
      if (seq === sequence.current) { state.current.busy = false; setBusy(false); }
    }
  }
  async function reconcile() {
    if (!pending.current || state.current.busy) return;
    state.current.busy = true; setBusy(true); setError(''); setNotice('');
    const seq = ++sequence.current;
    const request = pending.current;
    try {
      const result = await reconcileLowStockSettings(request.request_id);
      if (seq !== sequence.current) return;
      pending.current = null; setSaved(result.saved);
      // A later version must not silently discard this tab's edits.
      if (result.outcome === 'committed' && result.committed_version === result.saved.version
          && sameConfiguration(request, result.saved)) {
        setDraft(configuration(result.saved)); setPhase('idle'); setNotice('Earlier save confirmed.');
      } else {
        setPhase('compare');
        setNotice(result.outcome === 'committed' ? 'The earlier save went through, but newer settings exist. Your edit is kept; compare before saving.'
          : 'The earlier save was cancelled and not applied. Your edit is kept; compare before saving.');
      }
    } catch (cause) {
      if (seq === sequence.current) setError(cause.message || 'Couldn’t check the outcome. Your edit is kept.');
    } finally {
      if (seq === sequence.current) { state.current.busy = false; setBusy(false); }
    }
  }
  if (!allowed) return <p role="alert">Only the protected Super Admin can manage low-stock alert emails.</p>;
  const blocked = saved?.runtime_status === 'blocked';
  return <section className="admin-panel admin-settings__section cron-settings" aria-busy={busy} aria-labelledby="cron-settings-heading">
    <header className="cron-settings__header">
      <h2 id="cron-settings-heading">Cron Jobs</h2>
      <p className="cron-settings__intro">Email low-stock alerts on a schedule, in India time (IST).</p>
    </header>
    {!saved && <div className="cron-settings__status cron-settings__status--unconfirmed">
      <p className="cron-settings__status-headline" role="status">Settings not loaded, so delivery status is unknown. If loading fails, reload or ask an operator to check schema activation approval.</p>
    </div>}
    {busy && <p className="cron-settings__feedback cron-settings__feedback--busy" role="status">Loading, saving or checking…</p>}
    {error && <p className="cron-settings__feedback cron-settings__feedback--error" role="alert">{error}</p>}
    {notice && <p className="cron-settings__feedback" role="status">{notice}</p>}
    {saved && <div className={`cron-settings__status ${blocked ? 'cron-settings__status--blocked' : 'cron-settings__status--eligible'}`}>
      <p className="cron-settings__status-headline" role="status">
        <strong>{blocked ? 'Scheduled emails are not being sent.' : 'Setup checks passed; delivery is not verified.'}</strong>{' '}
        {saved.runtime_message}
      </p>
      <dl className="cron-settings__meta">
        <div>
          <dt>Saved schedule · v{saved.version}</dt>
          <dd>{scheduleLabel(saved)}</dd>
        </div>
        <div>
          <dt>Start date</dt>
          <dd>{formatDay(saved.start_date)}</dd>
        </div>
        <div>
          <dt>Next run</dt>
          <dd>{blocked ? 'None while blocked' : formatRun(saved.next_run_at)}</dd>
        </div>
        <div>
          <dt>Extra recipients</dt>
          <dd>{saved.additional_emails.join(', ') || 'None'}</dd>
        </div>
      </dl>
    </div>}
    <form noValidate onSubmit={save}>
      {draft && <fieldset className="cron-settings__fieldset" disabled={!can.edit || busy || phase === 'uncertain' || phase === 'stale'}>
        <legend className="cron-settings__sr-only">Low Stock Alert settings</legend>
        <div className="cron-settings__card">
          <div className="cron-settings__card-head">
            <h3>Low Stock Alert schedule</h3>
          </div>
          <div className="cron-settings__grid">
            <div className="cron-settings__field">
              <label htmlFor="cron-frequency">Repeats</label>
              <select id="cron-frequency" value={draft.frequency} onChange={(e) => edit({
                frequency: e.target.value, weekday: e.target.value === 'weekly' ? 0 : null, month_day: e.target.value === 'monthly' ? 1 : null,
              })}>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>
            {draft.frequency === 'weekly' && <div className="cron-settings__field">
              <label htmlFor="cron-weekday">Weekday</label>
              <select id="cron-weekday" value={draft.weekday} onChange={(e) => edit({ weekday: Number(e.target.value) })}>
                {WEEKDAYS.map((day, i) => <option key={day} value={i}>{day}</option>)}
              </select>
            </div>}
            {draft.frequency === 'monthly' && <div className="cron-settings__field">
              <label htmlFor="cron-month-day">Day of month</label>
              <input id="cron-month-day" type="number" min="1" max="31" aria-describedby="cron-month-day-help" value={draft.month_day} onChange={(e) => edit({ month_day: e.target.value === '' ? '' : Number(e.target.value) })} />
              <p id="cron-month-day-help" className="cron-settings__help">Months without this day are skipped.</p>
            </div>}
            <div className="cron-settings__field">
              <label htmlFor="cron-time">Send time (IST)</label>
              <input id="cron-time" type="time" step="60" value={draft.local_time} onChange={(e) => edit({ local_time: e.target.value })} />
            </div>
            <div className="cron-settings__field">
              <label htmlFor="cron-start">Start date</label>
              <input id="cron-start" type="date" max="9998-12-31" aria-describedby="cron-start-help" value={draft.start_date} onChange={(e) => edit({ start_date: e.target.value })} />
              <p id="cron-start-help" className="cron-settings__help">No sends before this. Missed dates are skipped.</p>
            </div>
          </div>
          <p className="cron-settings__preview" aria-live="polite">
            {dirty ? 'Unsaved schedule preview' : 'Schedule preview'}: <strong>{nextRunLabel(configuration(draft), clock)}</strong>
            <span className="cron-settings__preview-note">A week already handled by the old weekly schedule may be skipped.</span>
          </p>
        </div>
        <div className="cron-settings__card">
          <div className="cron-settings__card-head">
            <h3>Recipients</h3>
            <span className="cron-settings__count">{draft.additional_emails.length} / 20 extra</span>
          </div>
          <p className="cron-settings__card-sub">The active Super Admin’s current account email always receives alerts and can’t be removed.</p>
          {draft.additional_emails.length > 0 && <div className="cron-settings__recipients">
            {draft.additional_emails.map((email, index) => <div className="cron-settings__recipient-row" key={index}>
              <div className="cron-settings__recipient-field">
                <label htmlFor={`cron-email-${index}`}>Additional email {index + 1}</label>
                <input id={`cron-email-${index}`} className="cron-settings__recipient-input" type="email" autoComplete="off" maxLength={254} placeholder="name@example.com" value={email}
                  onChange={(e) => edit({ additional_emails: draft.additional_emails.map((v, i) => i === index ? e.target.value : v) })} />
              </div>
              <button type="button" className="admin-button admin-button--secondary" aria-label={`Remove additional email ${index + 1}`}
                onClick={() => edit({ additional_emails: draft.additional_emails.filter((_, i) => i !== index) })}>Remove</button>
            </div>)}
          </div>}
          <div className="cron-settings__add-row">
            <button type="button" className="admin-button admin-button--secondary" disabled={draft.additional_emails.length >= 20}
              onClick={() => edit({ additional_emails: [...draft.additional_emails, ''] })}>Add email</button>
          </div>
          <details className="cron-settings__policy">
            <summary>How delivery works</summary>
            <ul className="cron-settings__policy-list">
              <li>You can add up to 20 extra addresses. They are shared and stored encrypted.</li>
              <li>Each recipient gets a separate, private email. A duplicate address gets only one per run.</li>
              <li>Only the selected Communication Email SMTP is used.</li>
              <li>No empty alerts, test emails, backlog of missed runs or automatic resends.</li>
              <li>Saving affects future runs only.</li>
            </ul>
          </details>
        </div>
      </fieldset>}
      <div className="cron-settings__actions">
        <button type="button" className="admin-button admin-button--secondary cron-settings__actions-start" disabled={busy || Boolean(pending.current)} onClick={() => load(dirty)}>{dirty ? 'Compare with saved' : 'Reload'}</button>
        {dirty && <button type="button" className="admin-button admin-button--secondary" disabled={busy || Boolean(pending.current)} onClick={async () => {
          if (await confirm('Discard unsaved Cron Jobs changes?') && !state.current.busy && !pending.current) {
            setDraft(configuration(saved)); setPhase('idle'); setError(''); setNotice('');
          }
        }}>Cancel edits</button>}
        {phase === 'uncertain' && <button type="button" className="admin-button" disabled={!can.edit || busy} onClick={reconcile}>Check save outcome</button>}
        <button type="submit" className="admin-button" disabled={!can.edit || busy || !dirty || Boolean(pending.current) || phase === 'stale'}>{phase === 'compare' ? 'Save my edit' : 'Save schedule'}</button>
      </div>
    </form>
  </section>;
}
