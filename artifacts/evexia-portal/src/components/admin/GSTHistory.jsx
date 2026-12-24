import { useEffect, useRef, useState } from 'react';
import { loadGSTHistory } from '../../services/serverGSTSettings.js';
import { useAdminDateFormatters } from './adminPreferences.js';

const rateOn = (periods, day) => [...periods].reverse().find((p) => p.applicable_from <= day)?.rate;
export default function GSTHistory({ refreshKey, owner, baseline }) {
  const { date, timestamp } = useAdminDateFormatters();
  const [page, setPage] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [cursors, setCursors] = useState([null]), [index, setIndex] = useState(0);
  const sequence = useRef(0);
  async function load(before = null, target = 0) {
    const seq = ++sequence.current; setBusy(true); setError('');
    try {
      const next = await loadGSTHistory(before);
      if (seq !== sequence.current) return;
      setPage(next); setIndex(target); setCursors((old) => [...old.slice(0, target), before]);
    } catch (cause) { if (seq === sequence.current) setError(cause.message); }
    finally { if (seq === sequence.current) setBusy(false); }
  }
  useEffect(() => { setPage(null); setIndex(0); setCursors([null]); load(); return () => { sequence.current++; }; }, [refreshKey, owner]);
  const schedule = (periods) => periods.map((p) => `${p.rate}% from ${p.applicable_from === '0001-01-01' ? 'opening period' : date(p.applicable_from)}`).join('; ');
  return <section className="gst-settings__history" aria-labelledby="gst-history" aria-busy={busy}>
    <div className="gst-settings__heading">
      <h3 id="gst-history">GST change history</h3>
      <button type="button" className="gst-settings__quiet" disabled={busy} onClick={() => load()}>Refresh history</button>
    </div>
    {busy && <p className="gst-settings__notice" role="status">Loading GST history…</p>}
    {error && <div className="gst-settings__notice gst-settings__notice--error"><p role="alert">{error}</p><div className="gst-settings__actions"><button type="button" className="admin-button admin-button--secondary" disabled={busy} onClick={() => load(cursors[index], index)}>Retry history</button></div></div>}
    {!error && page && <><ol className="gst-settings__revisions">{page.items.map((r) => <li key={r.version}>
      <details className="gst-settings__disclosure">
        <summary>
          <strong>{r.action === 'add' ? `GST change: ${rateOn(r.prior, r.effective_date)}% → ${rateOn(r.new, r.effective_date)}%` : 'Opening policy confirmed'}</strong>
          <span>Effective {date(r.effective_date)}</span>
          <span className="gst-settings__secondary">Recorded by {r.actor_label}, <time dateTime={r.recorded_at}>{timestamp(r.recorded_at)}</time></span>
        </summary>
        <dl className="gst-settings__history-details">
          {r.action === 'add' && <div><dt>Prior schedule</dt><dd>{schedule(r.prior)}</dd></div>}
          <div><dt>New schedule</dt><dd>{schedule(r.new)}</dd></div>
          <div><dt>Policy revision</dt><dd>{r.version}</dd></div>
          <div><dt>Authenticated account</dt><dd>{r.actor_id}</dd></div>
        </dl>
      </details>
    </li>)}</ol>{!page.items.length && <p className="gst-settings__secondary">No recorded changes.</p>}</>}
    {(index > 0 || page?.next_before_version) && <div className="gst-settings__actions">
      {index > 0 && <button type="button" className="admin-button admin-button--secondary" disabled={busy} onClick={() => load(cursors[index - 1], index - 1)}>Newer changes</button>}
      {page?.next_before_version && <button type="button" className="admin-button admin-button--secondary" disabled={busy} onClick={() => load(page.next_before_version, index + 1)}>Older changes</button>}
      <span className="gst-settings__secondary" role="status">History page {index + 1}</span>
    </div>}
    <details className="gst-settings__disclosure gst-settings__baseline">
      <summary><strong>Opening baseline (not the current schedule)</strong></summary>
      <p>{baseline.source === 'stored_configuration' ? `Stored legacy rates (legacy version ${baseline.legacy_version})` : 'Approved initial policy'}: <strong>{baseline.before_rate}%</strong> before {date(baseline.cutoff_date)}; <strong>{baseline.on_after_rate}%</strong> on or after {date(baseline.cutoff_date)}.</p>
      <p className="gst-settings__secondary">The original author and recorded time are unknown.</p>
    </details>
  </section>;
}
