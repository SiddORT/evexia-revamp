import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MailCheck, RotateCcw, Send, ShieldAlert, UserRound } from 'lucide-react';
import SpotDialog from './SpotDialog.jsx';
import ConsentDisclosure from './ConsentDisclosure.jsx';
import { DELIVERY_TEXT } from './consentUi.jsx';
import { displayDate, errorText, newRequestId, reviewConsent, sendConsentRequests } from './spotlightApi.js';

/**
 * Explicit review of exactly the selected records, grouped by saved Patient,
 * then an explicit send. A frozen body is reused verbatim after ambiguity;
 * nothing is ever resent automatically.
 */
export default function ConsentRequest({ ids, onClose, onDone }) {
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState('review'); // review | sending | uncertain | done
  const [notice, setNotice] = useState('');
  const [results, setResults] = useState(null);
  const frozen = useRef(null);
  const busy = useRef(false);
  const [ready, setReady] = useState({});
  const [designSaves, setDesignSaves] = useState({});
  const designBusy = Object.values(designSaves).some(Boolean);
  const savingDesign = useCallback((id, value) => setDesignSaves((previous) => ({ ...previous, [id]: value })), []);
  const disclosureReady = useCallback((id, hash) => setReady((previous) =>
    previous[id] === hash ? previous : { ...previous, [id]: hash }), []);
  const presentationSaved = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    setReview(null); setReady({}); setError('');
    reviewConsent(ids).then((d) => { if (live) setReview(d.items); })
      .catch((e) => { if (live) setError(errorText(e, 'The selected records could not be reviewed. Nothing was sent.')); });
    return () => { live = false; };
  }, [ids, attempt]);

  const groups = useMemo(() => {
    const m = new Map();
    (review || []).forEach((v) => { const k = v.patientId || `none-${v.testimonialId}`; if (!m.has(k)) m.set(k, []); m.get(k).push(v); });
    return [...m.values()];
  }, [review]);
  const eligible = (review || []).filter((v) => v.eligible && v.disclosureHash);
  const allReviewed = eligible.length > 0 && eligible.every((v) => ready[v.testimonialId] === v.disclosureHash);

  async function send() {
    if (busy.current || designBusy) return;
    if (!frozen.current) {
      if (!allReviewed) return;
      frozen.current = Object.freeze({ requestId: newRequestId(),
        items: eligible.map((v) => Object.freeze({ testimonialId: v.testimonialId, disclosureHash: v.disclosureHash, version: v.version })) });
    }
    busy.current = true; setPhase('sending'); setNotice('');
    try {
      const d = await sendConsentRequests(frozen.current);
      setResults(d.items); setPhase('done'); onDone?.();
    } catch (e) {
      if (e?.ambiguous) { setPhase('uncertain'); setNotice(e.message); onDone?.(); }
      else { frozen.current = null; setPhase('review'); setNotice(errorText(e, 'The request was not accepted. Nothing was sent.')); }
    } finally { busy.current = false; }
  }

  const byId = new Map((results || []).map((r) => [r.testimonialId, r]));
  const footer = phase === 'done'
    ? <button type="button" className="admin-button" onClick={onClose} data-testid="button-consent-close">Close</button>
    : phase === 'uncertain'
      ? <><button type="button" className="admin-button admin-button--secondary" onClick={onClose}>Close and review history</button>
        <button type="button" className="admin-button" onClick={send} data-testid="button-consent-retry"><RotateCcw size={15} aria-hidden="true" /> Retry this exact request</button></>
      : <><button type="button" className="admin-button admin-button--secondary" onClick={onClose} disabled={phase === 'sending' || designBusy}>Cancel</button>
        <button type="button" className="admin-button" onClick={send} disabled={phase === 'sending' || designBusy || !allReviewed || !review} data-testid="button-consent-send">
          <Send size={15} aria-hidden="true" /> {phase === 'sending' ? 'Sending…' : 'Send consent email'}</button></>;

  return <SpotDialog wide title={ids.length === 1 ? 'Get consent' : 'Request marketing consent'} busy={phase === 'sending' || designBusy} onClose={onClose} testId="dialog-consent" footer={footer}
    description={`${ids.length} testimonial${ids.length === 1 ? '' : 's'}. Review the saved recipient and disclosure before sending. Opening or closing never sends email.`}>
    {error ? <div className="spot-empty is-error" role="alert"><h2>Review unavailable</h2><p>{error}</p>
      <button type="button" className="admin-button" onClick={() => setAttempt((n) => n + 1)}><RotateCcw size={15} aria-hidden="true" /> Retry review</button></div>
      : !review ? <div className="spc-hist"><div className="spc-skel spot-shimmer" /><div className="spc-skel spot-shimmer" /><div className="spc-skel spot-shimmer" /></div>
      : <div className="spc-groups">
        {notice && <p className={`spot-notice${phase === 'uncertain' ? ' is-warn' : ''}`} role="alert" data-testid="status-consent">{notice}</p>}
        {phase === 'done' && <p className="spot-notice" role="status"><MailCheck size={15} aria-hidden="true" /> Per-record results are below. SMTP acceptance is not confirmed inbox delivery, and no result is an approval.</p>}
        {groups.map((g) => <section key={g[0].patientId || g[0].testimonialId} className="spc-group" aria-label={`Patient ${g[0].patientName}`}>
          <header><UserRound size={16} aria-hidden="true" /><strong>{g[0].patientName}</strong>
            <span>{g.length} testimonial{g.length === 1 ? '' : 's'} · Saved email: <bdi>{g[0].recipientHint || 'unavailable'}</bdi></span></header>
          <ul>{g.map((v) => { const r = byId.get(v.testimonialId); return <li key={v.testimonialId} className={v.eligible ? 'is-ok' : 'is-blocked'} data-testid={`row-consent-${v.testimonialId}`}>
            <span className="spc-ident"><strong>{v.testimonialDate ? displayDate(v.testimonialDate) : 'Date unavailable'}</strong>
              <q>{v.textPreview || 'Excerpt unavailable'}</q></span>
            {r ? <span className={`spc-result spc-result--${r.status}`}><b>{DELIVERY_TEXT[r.status] || r.status}</b> {r.message}</span>
              : v.eligible ? <span>Eligible. Review the disclosure below before sending.</span>
              : <span className="spc-reason"><ShieldAlert size={14} aria-hidden="true" /> {v.reason || 'Not eligible.'}</span>}
            {v.patientId && <ConsentDisclosure id={v.testimonialId} locked={phase !== 'review' || designBusy} refresh={phase === 'done' || phase === 'uncertain'}
              onReady={disclosureReady} onSaved={presentationSaved} onBusy={savingDesign} />}
          </li>; })}</ul>
        </section>)}
        <p className="spot-help">{eligible.length} eligible testimonial{eligible.length === 1 ? '' : 's'} will be included; blocked entries are excluded. Each Patient receives a separate email only at the saved address. Review every eligible disclosure before sending. You cannot record approval yourself; only the patient&apos;s explicit answer through the emailed link counts.</p>
      </div>}
  </SpotDialog>;
}
