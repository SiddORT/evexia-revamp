import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import ConfirmationDialog from '../../../components/admin/ConfirmationDialog.jsx';
import { getLibrarySeedStatus, seedLibraryStep } from '../../../services/stellergoTemplates.js';

const explanation = 'Initialize this development library from the reviewed 200 source entries with English, Marathi and Hindi names and 198 private photographs. Seven uncertain Marathi names remain blank; Histamine and Saline have no source photo. Missing selected-language names may print blank under current template rules; the two photo-less rows cannot be selected for new templates. No translations or photographs are invented. Existing names, inactive status, photographs, templates and PDFs are never replaced. This is first-time setup, not a reset. Nothing writes until you confirm.';

export default function useLibrarySeed(onRefresh, nonce, locked) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState(false);
  const [running, setRunning] = useState(false);
  const button = useRef(null);
  const alive = useRef(true);
  const busy = useRef(false);
  const paused = useRef(false);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;
  useEffect(() => { alive.current = true; return () => { alive.current = false; paused.current = true; }; }, []);
  useEffect(() => {
    const controller = new AbortController();
    if (!busy.current) {
      setLoading(true);
      setStatus(null);
      getLibrarySeedStatus(controller.signal).then((data) => {
        if (!controller.signal.aborted) { setStatus(data); setError(''); }
      }).catch((e) => { if (!controller.signal.aborted) setError(e.message || 'Setup status is unavailable.'); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }
    return () => controller.abort();
  }, [nonce]);

  async function reconcile(open = false) {
    if (busy.current) return;
    busy.current = true;
    setLoading(true); setStatus(null); setError(''); setNotice('');
    try {
      const data = await getLibrarySeedStatus();
      if (!alive.current) return;
      setStatus(data);
      setNotice('Authoritative setup status reconciled. No setup write was made. Review it before explicitly continuing.');
      if (open && data.can_seed) setDialog(true);
    } catch (e) {
      if (alive.current) setError(e.message || 'Setup status could not be reconciled.');
    } finally {
      busy.current = false;
      if (alive.current) setLoading(false);
    }
  }

  async function start() {
    if (busy.current || !status?.can_seed || loading || error || locked) return;
    busy.current = true; paused.current = false;
    setDialog(false); setRunning(true); setError(''); setNotice('');
    let current = status;
    try {
      while (current.can_seed && alive.current && !paused.current) {
        // One explicit confirmed run, one atomic source row per request. Never
        // retry a failed request, and never auto-resume on mount or reconciliation.
        current = await seedLibraryStep(current);
        if (alive.current) setStatus(current);
      }
      if (alive.current) setNotice(current.state === 'already_seeded'
        ? 'Setup finished. All source entries are accounted for; intentional blanks and existing changes are preserved.'
        : 'Setup paused. Saved rows are retained. Reconcile status before explicitly resuming.');
    } catch (e) {
      if (alive.current) {
        setStatus(null);
        setError(`${e.message || 'Setup stopped.'} No automatic retry was made. A request may have committed even if its response was lost. Use Reconcile setup status before resuming.`);
      }
    } finally {
      busy.current = false;
      if (alive.current) { setRunning(false); refresh.current(); }
    }
  }

  const label = loading ? 'Checking setup…' : running ? 'Seeding allergens…'
    : error ? 'Setup unavailable' : status?.state === 'already_seeded' ? 'Already seeded'
      : status?.can_seed ? status.state === 'partial' ? 'Resume setup' : 'Seed allergens'
        : status?.state === 'conflicting' ? 'Setup conflicts' : 'Setup blocked';
  const control = <button ref={button} type="button" className="admin-button admin-button--secondary"
    disabled={loading || running || locked || !!error || !status?.can_seed}
    onClick={() => reconcile(true)} data-testid="button-seed-allergens">{label}</button>;
  const feedback = <>
    <section className="admin-panel stg-section" aria-label="First-time library setup" data-testid="status-library-seed">
      <div className="stg-section__body">
        <strong>First-time library setup</strong>
        <p role="status" aria-live="polite">{loading ? 'Checking authoritative source identities, independently of listing filters…'
          : status ? `${status.state === 'already_seeded' ? 'Already seeded. ' : ''}${status.counts.imported} imported source entries · ${status.counts.skipped} existing equivalents skipped · ${status.counts.conflicting} conflicting · ${status.counts.pending} pending · ${status.counts.incomplete} incomplete.`
            : error ? 'Setup unavailable. Seeding is disabled; no eligibility or source counts are claimed.'
              : 'Setup eligibility is unconfirmed. Seeding is disabled.'}</p>
        {running && <><progress max={200} value={200 - (status?.counts.pending || 0)} aria-label="Source entries accounted for" />
          <p>Saving one source row at a time. Leaving this page stops further requests; the current row may still finish.</p>
          <button type="button" className="admin-button admin-button--secondary" onClick={() => {
            paused.current = true; setNotice('Pause requested. The current row may still finish; no next row will be requested.');
          }}>Pause after current row</button></>}
        {notice && <p role="status">{notice}</p>}
        {error && <p className="stg-err" role="alert">{error}</p>}
        {status?.blockers.map((b) => <p key={b} className="stg-err">{b}</p>)}
        {status?.counts.incomplete > 0 && <p>Incomplete reflects missing names/photos in saved source entries and exact equivalents, or reviewed source gaps for unsaved/unresolved rows. Blank language cells are allowed in templates; a verified photograph is still required.</p>}
        {status && (status.counts.conflicting > 0 || status.counts.incomplete > 0) && <details>
          <summary>Review conflicting and incomplete source rows</summary>
          <ul>{status.rows.filter((r) => r.outcome === 'conflicting' || r.incomplete).map((r) =>
            <li key={r.number}>Source row {r.number}: {r.outcome}{r.incomplete ? ', incomplete' : ''}{r.reason ? ` — ${r.reason}` : ''}.</li>)}</ul>
        </details>}
        <div className="stg-actions">
          <button type="button" className="admin-button admin-button--secondary" disabled={running || loading}
            onClick={() => reconcile()} data-testid="button-reconcile-library-seed">Reconcile setup status</button>
          {!!status?.blockers.some((b) => b.includes('Language Master')) &&
            <Link href="/admin/languages" className="admin-button admin-button--secondary">Open Language Master separately</Link>}
        </div>
        <p className="stg-meta">Development only. Adding Marathi is a separate, explicit Language Master action, never part of this confirmation.</p>
      </div>
    </section>
    {dialog && <ConfirmationDialog title={status?.state === 'partial' ? 'Resume first-time library setup?' : 'Seed allergens?'}
      description={explanation} actionLabel={status?.state === 'partial' ? 'Resume setup' : 'Seed 200 source entries'}
      blocked={!status?.can_seed || loading || !!error || locked} returnFocusRef={button}
      onClose={() => setDialog(false)} onConfirm={start} />}
  </>;
  return { control, feedback, running };
}
