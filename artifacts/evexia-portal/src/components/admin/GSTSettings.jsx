import { useEffect, useRef, useState } from 'react';
import { useAdminSession, useMountedAdminOwner } from '../../auth/AdminBoundary.jsx';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import { loadGSTSettings, saveGSTSettings, validGSTDate, validGSTRate } from '../../services/serverGSTSettings.js';
import GSTHistory from './GSTHistory.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { useAdminDateFormatters } from './adminPreferences.js';

const blank = () => ({ rate: '', applicable_from: '' });
export default function GSTSettings({ onGuardChange }) {
  const session = useAdminSession();
  const can = useResourceActions('setting_gst');
  const allowed = can.mountedRead;
  const owner = useMountedAdminOwner();
  const confirm = usePlatformConfirm();
  const { date } = useAdminDateFormatters();
  const [saved, setSaved] = useState(null), [draft, setDraft] = useState(blank);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [pending, setPending] = useState(null), [compared, setCompared] = useState(true);
  const sequence = useRef(0), state = useRef({});
  const dirty = Boolean(draft.rate || draft.applicable_from);
  state.current = { busy, dirty, pending };

  async function load() {
    if (state.current.busy) return;
    state.current.busy = true; setBusy(true); setError('');
    const seq = ++sequence.current;
    try {
      const next = await loadGSTSettings();
      if (seq !== sequence.current) return;
      setSaved(next); setBlocked(false);
      if (state.current.dirty) {
        setCompared(false);
        setNotice('Your draft is kept. Compare it with the loaded schedule, then confirm the comparison before saving.');
      }
    } catch (cause) {
      if (seq === sequence.current) { setError(cause.message); setBlocked(true); }
    } finally {
      if (seq === sequence.current) { state.current.busy = false; setBusy(false); }
    }
  }
  useEffect(() => {
    state.current.busy = false;
    setSaved(null); setDraft(blank()); setPending(null); setAdding(false);
    setError(''); setNotice(''); setBlocked(false); setCompared(true);
    if (allowed) load();
    return () => { sequence.current++; };
  }, [allowed, owner]);
  useEffect(() => {
    onGuardChange?.(async () => {
      if (state.current.busy || state.current.pending) return false;
      return !state.current.dirty || await confirm('Discard unsaved Applicable GST changes?');
    });
    return () => onGuardChange?.(null);
  }, [onGuardChange, confirm]);

  async function save(action) {
    if (!can.edit || state.current.busy || !saved || (!pending && (blocked || !compared))) return;
    if (!pending && action === 'add' && (!validGSTDate(draft.applicable_from) || !validGSTRate(draft.rate))) {
      setError('Enter a valid Applicable from calendar date and an exact GST percentage from 0 to 100 with up to two decimal places.'); return;
    }
    // Freeze immediately, including while the platform confirmation is open.
    state.current.busy = true; setBusy(true); setError(''); setNotice('');
    const seq = ++sequence.current;
    try {
      if (!pending && action === 'adopt_approved' && !await confirm('Use 12% through 21 September 2025 and 5% from 22 September 2025? The existing configuration stays as opening provenance. Saved order amounts will not change.')) return;
      const body = pending || {
        action, expected_version: saved.version, request_id: crypto.randomUUID(),
        ...(action === 'add' ? draft : {}),
      };
      setPending(body);
      const next = await saveGSTSettings(body);
      if (seq !== sequence.current) return;
      setSaved(next); setPending(null); setDraft(blank()); setAdding(false);
      setBlocked(false); setCompared(true);
      setNotice('Applicable GST saved with durable history. Saved priced orders are unchanged; future changes apply only from their effective dates.');
    } catch (cause) {
      if (seq !== sequence.current) return;
      setError(cause.message);
      if (cause.ambiguous || !cause.status || cause.status >= 500) {
        setNotice('Keep this editor open. Retry the unchanged save to confirm its outcome; do not record another change.');
      } else {
        setPending(null);
        if (cause.status === 409) { setBlocked(true); setCompared(false); }
      }
    } finally {
      if (seq === sequence.current) { state.current.busy = false; setBusy(false); }
    }
  }
  const frozen = !can.edit || busy || Boolean(pending);
  if (!allowed) return <section className="admin-panel admin-settings__section gst-settings"><h2>Applicable GST</h2><p className="gst-settings__notice gst-settings__notice--error" role="alert">Only the protected Super Admin can manage Applicable GST.</p></section>;
  return <section className="admin-panel admin-settings__section gst-settings" aria-busy={busy}>
    <header className="gst-settings__header">
      <h2>Applicable GST</h2>
      <p>The rate applies when a Kit order is first priced; already priced orders do not change.</p>
    </header>
    {busy && <p className="gst-settings__notice" role="status">Loading or saving Applicable GST…</p>}
    {error && <p className="gst-settings__notice gst-settings__notice--error" role="alert">{error}</p>}
    {notice && <p className={`gst-settings__notice${pending ? ' gst-settings__notice--warning' : ''}`} role="status">{notice}</p>}
    {saved && <>
      <section className={`gst-settings__current${saved.requires_confirmation ? ' gst-settings__current--unconfirmed' : ''}`} aria-labelledby="gst-current">
        <h3 id="gst-current">Current rate</h3>
        <p className="gst-settings__rate">{saved.current.rate}%</p>
        <p>{saved.current.applicable_from === '0001-01-01' ? 'Applies from the opening period' : `Applies from ${date(saved.current.applicable_from)}`}</p>
        {saved.requires_confirmation && <p className="gst-settings__unconfirmed">Unconfirmed · First pricing blocked</p>}
        <p className="gst-settings__secondary gst-settings__meta">As of {date(saved.business_date)} (Asia/Kolkata) · Policy revision {saved.version}</p>
      </section>
      {(!saved.configured || saved.requires_confirmation) && <section className={`gst-settings__notice${saved.requires_confirmation ? ' gst-settings__notice--warning' : ''}`} aria-labelledby="gst-opening">
        <div role={saved.requires_confirmation ? 'alert' : undefined}>
          <h3 id="gst-opening">Opening policy needs confirmation</h3>
          {saved.requires_confirmation && <p>Existing saved configuration conflicts with the approved policy. First pricing is blocked until you intentionally confirm the approved opening policy.</p>}
          <p>Approved opening policy: <strong>12% through {date('2025-09-21')}; 5% from {date('2025-09-22')} inclusive.</strong></p>
        </div>
        {!saved.configured && <div className="gst-settings__actions"><button type="button" className="admin-button" disabled={frozen || blocked} onClick={() => save('adopt_approved')}>Confirm approved opening policy</button></div>}
      </section>}
      <section className="gst-settings__card" aria-labelledby="gst-schedule">
        <div className="gst-settings__heading">
          <h3 id="gst-schedule">Rate schedule</h3>
          <button type="button" className="admin-button admin-button--secondary" disabled={frozen || saved.requires_confirmation} onClick={() => setAdding(true)}>Add GST change</button>
        </div>
        <ol className="gst-settings__periods">{saved.periods.map((p, i) => {
          const next = saved.periods[i + 1];
          const status = p.applicable_from > saved.business_date ? 'Scheduled' : p.applicable_from === saved.current.applicable_from ? 'Current' : 'Past';
          const range = p.applicable_from === '0001-01-01'
            ? next ? `Opening period, before ${date(next.applicable_from)}` : 'Opening period onward'
            : next ? `From ${date(p.applicable_from)}, before ${date(next.applicable_from)}` : `From ${date(p.applicable_from)} onward`;
          return <li key={p.applicable_from}>
            <strong>{p.rate}%</strong><span>{range}</span><span className={`gst-settings__status gst-settings__status--${status.toLowerCase()}`}>{status}</span>
          </li>;
        })}</ol>
      </section>
    </>}
    {adding && <form className="gst-settings__editor" onSubmit={(e) => { e.preventDefault(); save('add'); }} noValidate>
      <fieldset className="gst-settings__fields" disabled={frozen || !saved}>
        <legend>Add GST change</legend>
        <div className="gst-settings__field"><label htmlFor="gst-rate">GST percentage (%)</label>
          <input id="gst-rate" value={draft.rate} inputMode="decimal" maxLength={6} aria-describedby="gst-help" onChange={(e) => setDraft((d) => ({ ...d, rate: e.target.value }))} /></div>
        <div className="gst-settings__field"><label htmlFor="gst-from">Applicable from</label>
          <input id="gst-from" type="date" min="0001-01-01" max="9999-12-31" value={draft.applicable_from} aria-describedby="gst-help" onChange={(e) => setDraft((d) => ({ ...d, applicable_from: e.target.value }))} /></div>
      </fieldset>
      <p id="gst-help" className="gst-settings__secondary">Use 0–100 with up to two decimal places. Calendar dates include future dates. Each effective date must be distinct. A future change does not replace today's rate.</p>
      {!compared && <label className="gst-settings__comparison"><input type="checkbox" disabled={frozen} checked={compared} onChange={(e) => setCompared(e.target.checked)} /> <span>I compared my draft against the loaded saved schedule.</span></label>}
      <div className="gst-settings__actions">
        <button type="submit" className="admin-button" disabled={frozen || blocked || !compared || !dirty}>Save GST change</button>
        <button type="button" className="admin-button admin-button--secondary" disabled={frozen} onClick={async () => {
          if (dirty && !await confirm('Discard unsaved GST change?')) return;
          setDraft(blank()); setAdding(false); setCompared(true); setError('');
        }}>Cancel edits</button>
      </div>
    </form>}
    {blocked && <p className="gst-settings__notice gst-settings__notice--warning" role="alert">Load saved policy and compare before saving again. Your draft is preserved.</p>}
    <div className="gst-settings__actions">
      <button type="button" className={blocked || error ? 'admin-button admin-button--secondary' : 'gst-settings__quiet'} disabled={frozen} onClick={load}>Load saved policy</button>
      {pending && <button type="button" className="admin-button" disabled={busy} onClick={() => save(pending.action)}>Retry unchanged GST save</button>}
    </div>
    {saved && can.history && <GSTHistory refreshKey={saved.version} owner={owner} baseline={saved.baseline} />}
  </section>;
}
