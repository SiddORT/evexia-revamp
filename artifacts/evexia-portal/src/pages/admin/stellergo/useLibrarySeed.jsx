import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import Dialog from '../../../components/admin/Dialog.jsx';
import { getLibrarySeedStatus, seedLibraryStep } from '../../../services/stellergoTemplates.js';

const SUMMARY = 'Loads 200 reviewed source allergens (English, Marathi, Hindi) and 198 private photos into this development library.';

const RULES = [
  { label: 'No overwrites', text: 'Existing entries, names, inactive status, photos, templates, and PDFs are never replaced.' },
  { label: 'Reviewed gaps', text: 'Seven uncertain Marathi names stay blank; Histamine and Saline have no photo and cannot be used in new templates.' },
  { label: 'Nothing invented', text: 'Missing selected-language names may print blank under current template rules; no translations or photos are generated.' },
  { label: 'Development only', text: 'First-time setup, not a reset. Nothing writes until you confirm; adding Marathi is a separate Language Master action.' },
];

export default function useLibrarySeed(onRefresh, nonce, locked) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState(false);
  const [running, setRunning] = useState(false);
  const [pauseRequested, setPauseRequested] = useState(false);
  const [needsReconcile, setNeedsReconcile] = useState(false);
  const button = useRef(null);
  const alive = useRef(true);
  const busy = useRef(false);
  const paused = useRef(false);
  const mountController = useRef(null);
  const skipNextNonce = useRef(false);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      paused.current = true;
    };
  }, []);

  useEffect(() => {
    if (skipNextNonce.current) {
      skipNextNonce.current = false;
      return;
    }
    const controller = new AbortController();
    mountController.current = controller;
    if (!busy.current) {
      setLoading(true);
      setStatus(null);
      getLibrarySeedStatus(controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) {
            setStatus(data);
            setError('');
            setNeedsReconcile(false);
          }
        })
        .catch((e) => {
          if (!controller.signal.aborted) {
            setError(e.message || 'Setup status is unavailable.');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
          if (mountController.current === controller) mountController.current = null;
        });
    }
    return () => {
      controller.abort();
      if (mountController.current === controller) mountController.current = null;
    };
  }, [nonce]);

  async function reconcile({ silentNotice = false } = {}) {
    if (busy.current) return;
    mountController.current?.abort();
    busy.current = true;
    setLoading(true);
    setStatus(null);
    setError('');
    setNotice('');
    try {
      const data = await getLibrarySeedStatus();
      if (!alive.current) return;
      setStatus(data);
      setNeedsReconcile(false);
      if (!silentNotice) {
        setNotice('Authoritative setup status reconciled. No setup write was made. Review it before explicitly continuing.');
      }
    } catch (e) {
      if (alive.current) {
        setError(e.message || 'Setup status could not be reconciled.');
      }
    } finally {
      busy.current = false;
      if (alive.current) setLoading(false);
    }
  }

  function openModal() {
    setDialog(true);
    if (!running && !busy.current) {
      reconcile({ silentNotice: true });
    }
  }

  async function start() {
    if (busy.current || !status?.can_seed || loading || error || locked || needsReconcile) return;
    busy.current = true;
    paused.current = false;
    setPauseRequested(false);
    setRunning(true);
    setError('');
    setNotice('');
    let current = status;
    try {
      while (current.can_seed && alive.current && !paused.current) {
        // One explicit confirmed run, one atomic source row per request. Never
        // retry a failed request, and never auto-resume on mount or reconciliation.
        current = await seedLibraryStep(current);
        if (alive.current) setStatus(current);
      }
      if (alive.current) {
        const finished = current.state === 'already_seeded';
        setNeedsReconcile(!finished);
        setNotice(finished
          ? 'Setup finished. All source entries are accounted for; intentional blanks and existing changes are preserved.'
          : 'Setup paused. Saved rows are retained. Reconcile status before explicitly resuming.');
      }
    } catch (e) {
      if (alive.current) {
        setStatus(null);
        setNeedsReconcile(true);
        setError(`${e.message || 'Setup stopped.'} No automatic retry was made. A request may have committed even if its response was lost. Use Reconcile status before resuming.`);
      }
    } finally {
      busy.current = false;
      if (alive.current) {
        setRunning(false);
        setPauseRequested(false);
        skipNextNonce.current = true;
        refresh.current();
      }
    }
  }

  const label = loading && !dialog ? 'Checking setup…'
    : running ? 'Seeding allergens…'
      : error ? 'Setup unavailable'
        : status?.state === 'already_seeded' ? 'Already seeded'
          : status?.can_seed ? (status.state === 'partial' ? 'Resume setup' : 'Seed allergens')
            : status?.state === 'conflicting' ? 'Setup conflicts'
              : status ? 'Setup blocked' : 'Seed allergens';

  const modalTitle = running ? 'Seeding allergen library'
    : status?.state === 'already_seeded' ? 'Allergen library already seeded'
      : status?.state === 'partial' ? 'Resume allergen library setup'
        : status?.state === 'conflicting' ? 'Allergen library setup conflicts'
          : status?.state === 'blocked' ? 'Allergen library setup blocked'
            : 'Seed allergen library';

  const totalRows = status?.source_rows || 200;
  const accountedRows = status ? totalRows - status.counts.pending : 0;
  const issueRows = status ? status.rows.filter((r) => r.outcome === 'conflicting' || r.incomplete) : [];
  const needsLanguageMaster = !!status?.blockers.some((b) => b.includes('Language Master'));
  const canConfirm = !!status?.can_seed && !loading && !error && !locked && !needsReconcile;

  const control = (
    <button
      ref={button}
      type="button"
      className="admin-button admin-button--secondary"
      disabled={locked}
      onClick={openModal}
      data-testid="button-seed-allergens"
    >
      {label}
    </button>
  );

  const modal = dialog ? (
    <Dialog
      title={modalTitle}
      eyebrow="Development setup"
      description={SUMMARY}
      className="stg-seed-dialog admin-dialog--scroll"
      dismissDisabled={running}
      returnFocusRef={button}
      onClose={() => setDialog(false)}
      footer={running ? (
        <button
          type="button"
          className="admin-button admin-button--secondary"
          disabled={pauseRequested}
          onClick={() => {
            paused.current = true;
            setPauseRequested(true);
            setNotice('Pause requested. The current row may still finish; no next row will be requested.');
          }}
          data-testid="button-pause-library-seed"
        >
          {pauseRequested ? 'Pausing…' : 'Pause after current row'}
        </button>
      ) : (
        <>
          {needsLanguageMaster && (
            <Link href="/admin/languages" className="admin-button admin-button--secondary" onClick={() => setDialog(false)}>
              Open Language Master
            </Link>
          )}
          <button
            type="button"
            className="admin-button admin-button--secondary"
            disabled={loading}
            onClick={() => reconcile()}
            data-testid="button-reconcile-library-seed"
          >
            {loading ? 'Checking…' : 'Reconcile status'}
          </button>
          <button
            type="button"
            className="admin-button admin-button--secondary"
            onClick={() => setDialog(false)}
            data-testid="button-cancel-confirmation"
          >
            {status?.can_seed && !needsReconcile ? 'Cancel' : 'Close'}
          </button>
          {status?.can_seed && !needsReconcile && (
            <button
              type="button"
              className="admin-button"
              disabled={!canConfirm}
              onClick={start}
              data-testid="button-confirm-action"
            >
              {status.state === 'partial' ? 'Resume setup' : `Seed ${totalRows} source entries`}
            </button>
          )}
        </>
      )}
    >
      <div className="admin-dialog__body stg-seed" data-testid="status-library-seed">
        {running && (
          <div className="stg-seed-progress" role="status" aria-live="polite">
            <div className="stg-seed-progress__head">
              <span>Accounted for {accountedRows} of {totalRows} source entries</span>
              <span>{Math.round((accountedRows / totalRows) * 100)}%</span>
            </div>
            <progress max={totalRows} value={accountedRows} aria-label="Source entries accounted for" />
            <p>Saving one source row at a time. Leaving this page stops further requests; the current row may still finish.</p>
          </div>
        )}

        {loading && !status && (
          <p className="stg-meta" role="status" aria-live="polite">Checking authoritative setup status…</p>
        )}

        {notice && <div className="admin-feedback" role="status">{notice}</div>}

        {error && (
          <div className="stg-banner stg-banner--error" role="alert">
            <strong>Setup unavailable</strong>
            <span>{error}</span>
          </div>
        )}

        {status && status.blockers.length > 0 && (
          <div className="stg-banner stg-banner--error" role="alert">
            <strong>Setup blocked</strong>
            <ul className="stg-seed-list">
              {status.blockers.map((b) => <li key={b}>{b}</li>)}
            </ul>
          </div>
        )}

        {status && (
          <div className="stg-seed-stats" role="status" aria-live="polite" aria-label="Setup source counts">
            <div className="stg-seed-stat">
              <span className="stg-seed-stat__value">{status.counts.imported}</span>
              <span className="stg-seed-stat__label">Imported</span>
            </div>
            <div className="stg-seed-stat">
              <span className="stg-seed-stat__value">{status.counts.skipped}</span>
              <span className="stg-seed-stat__label">Skipped</span>
            </div>
            <div className="stg-seed-stat">
              <span className="stg-seed-stat__value">{status.counts.pending}</span>
              <span className="stg-seed-stat__label">Pending</span>
            </div>
            <div className={`stg-seed-stat${status.counts.conflicting > 0 ? ' stg-seed-stat--danger' : ''}`}>
              <span className="stg-seed-stat__value">{status.counts.conflicting}</span>
              <span className="stg-seed-stat__label">Conflicts</span>
            </div>
            <div className={`stg-seed-stat${status.counts.incomplete > 0 ? ' stg-seed-stat--warn' : ''}`}>
              <span className="stg-seed-stat__value">{status.counts.incomplete}</span>
              <span className="stg-seed-stat__label">Incomplete</span>
            </div>
          </div>
        )}

        {!running && (
          <ul className="stg-seed-rules">
            {RULES.map((rule) => (
              <li key={rule.label}><strong>{rule.label}:</strong> {rule.text}</li>
            ))}
          </ul>
        )}

        {status && issueRows.length > 0 && (
          <details className="stg-seed-details">
            <summary>Review conflicting and incomplete source rows ({issueRows.length})</summary>
            {status.counts.incomplete > 0 && (
              <p className="stg-seed-details__note">
                Incomplete rows reflect missing names or photos in saved entries, or reviewed source gaps. Blank language cells are allowed in templates; a verified photograph is still required.
              </p>
            )}
            <ul className="stg-seed-rows">
              {issueRows.map((r) => (
                <li key={r.number}>
                  Source row {r.number}: {r.outcome}{r.incomplete ? ', incomplete' : ''}{r.reason ? ` — ${r.reason}` : ''}.
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Dialog>
  ) : null;

  return { control, modal, running };
}
