import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, CircleSlash, Lock, RotateCcw, ShieldCheck } from 'lucide-react';
import { StoryTemplate } from '../doctor/StoryTemplates.jsx';
import { storyTemplate } from '../doctor/storyCatalogue.js';
import { consentRequest } from '../auth/spotlightConsentTransport.js';
import './consentPage.css';

function uuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const b = new Uint8Array(16); globalThis.crypto.getRandomValues(b);
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Photos fetched through the token-scoped endpoint only; URLs revoked on unmount. */
function usePhotos(token, item) {
  const [urls, setUrls] = useState({});
  const [retry, setRetry] = useState(0);
  const photos = useMemo(() => (storyTemplate(item.templateId)?.photos ? item.photos : []), [item]);
  useEffect(() => {
    const ctrl = new AbortController(); const made = [];
    setUrls({});
    photos.forEach((p) => {
      consentRequest('/image', { token, testimonialId: item.testimonialId, imageId: p.id }, { signal: ctrl.signal, image: true })
        .then(async (blob) => {
          if (ctrl.signal.aborted) return;
          const u = URL.createObjectURL(blob); made.push(u);
          const decoded = new Image();
          try { decoded.src = u; await decoded.decode(); }
          finally { decoded.src = ''; }
          if (!ctrl.signal.aborted) setUrls((s) => ({ ...s, [p.id]: u }));
        })
        .catch(() => { if (!ctrl.signal.aborted) setUrls((s) => ({ ...s, [p.id]: null })); });
    });
    return () => { ctrl.abort(); made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [token, item.testimonialId, photos, retry]);
  const list = photos.map((p) => ({ ...p, url: urls[p.id] || '' }));
  const failed = photos.some((p) => urls[p.id] === null);
  const ready = photos.every((p) => urls[p.id]);
  return { list, failed, ready, retry: () => setRetry((n) => n + 1) };
}

function Item({ token, item, index, count, choice, onChoose, picked, onPick, locked, onReady }) {
  const shown = usePhotos(token, item);
  const photos = shown.list;
  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  useEffect(() => { readyRef.current(item.testimonialId, shown.ready); }, [item.testimonialId, shown.ready]);
  const decided = item.decision;
  return <article className={`cns-item${decided ? ' is-decided' : ''}`} aria-labelledby={`cns-h-${item.testimonialId}`} data-testid={`card-consent-${item.testimonialId}`}>
    <header className="cns-item__head">
      {!decided && count > 1 && <label className="cns-pick"><input type="checkbox" checked={picked} disabled={locked} onChange={onPick} data-testid={`check-consent-${item.testimonialId}`} /> Select</label>}
      <h2 id={`cns-h-${item.testimonialId}`}>Testimonial {index + 1}{count > 1 ? ` of ${count}` : ''}</h2>
      {decided && <span className={`cns-tag cns-tag--${decided.toLowerCase()}`}>{decided === 'Approved' ? <CheckCircle2 size={14} aria-hidden="true" /> : <CircleSlash size={14} aria-hidden="true" />} {decided} — recorded</span>}
    </header>
    <div className="cns-doc"><StoryTemplate id={item.templateId} data={{ doctorName: item.doctorName, patientName: item.patientName, text: item.text, photos, approved: item.approved === true }} watermark={!item.approved} /></div>
    {shown.failed && <p className="cns-state is-error" role="alert">A photo in this testimonial could not be shown. You cannot approve until every photo is visible.
      <button type="button" className="cns-btn cns-btn--ghost" onClick={shown.retry}><RotateCcw size={15} aria-hidden="true" /> Show photos again</button></p>}
    {!shown.ready && !shown.failed && <p className="cns-meta" role="status">Loading photos. Approve becomes available once they are shown.</p>}
    {photos.length > 0 && <p className="cns-photo-note" role="note"><strong>This testimonial includes {photos.length === 1 ? 'a photo' : `${photos.length} photos`}.</strong> Approving also covers the photo{photos.length === 1 ? '' : 's'} shown above.</p>}
    <p className="cns-wording" data-testid={`text-wording-${item.testimonialId}`}>{item.wording}</p>
    {!decided && <fieldset className="cns-choice" disabled={locked}>
      <legend>Your choice for testimonial {index + 1}</legend>
      <label className={choice === 'Approved' ? 'is-on is-yes' : ''}><input type="radio" name={`c-${item.testimonialId}`} disabled={!shown.ready} checked={choice === 'Approved'} onChange={() => onChoose('Approved')} data-testid={`radio-approve-${item.testimonialId}`} /> Approve</label>
      <label className={choice === 'Declined' ? 'is-on is-no' : ''}><input type="radio" name={`c-${item.testimonialId}`} checked={choice === 'Declined'} onChange={() => onChoose('Declined')} data-testid={`radio-decline-${item.testimonialId}`} /> Decline</label>
      {choice && <button type="button" className="cns-link" onClick={() => onChoose(null)}>Clear</button>}
    </fieldset>}
  </article>;
}

export default function ConsentPage({ token: initial }) {
  const token = useRef(initial || '').current;
  const [data, setData] = useState(null);
  const [error, setError] = useState(token ? '' : 'This page needs the secure link from your Doctor\u2019s email. Open the link from that email directly.');
  const [attempt, setAttempt] = useState(0);
  const [choices, setChoices] = useState({});
  const [picked, setPicked] = useState(() => new Set());
  const [phase, setPhase] = useState('choosing'); // choosing | sending | uncertain
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useState(null);
  const frozen = useRef(null);
  const busy = useRef(false);
  const [ready, setReady] = useState({});
  const onReady = (id, ok) => setReady((r) => (r[id] === ok ? r : { ...r, [id]: ok }));

  useEffect(() => {
    if (!token) return undefined;
    const ctrl = new AbortController();
    setData(null); setError('');
    // Reading never records a decision.
    consentRequest('/review', { token }, { signal: ctrl.signal }).then((d) => { if (!ctrl.signal.aborted) setData(d); })
      .catch((e) => { if (!ctrl.signal.aborted) setError(e.message || 'This review could not be loaded.'); });
    return () => ctrl.abort();
  }, [token, attempt]);

  const open = (data?.items || []).filter((i) => !i.decision);
  const chosen = open.filter((i) => choices[i.testimonialId]);
  // Approval requires the exact disclosure, including every photo, to be visible.
  const unseen = chosen.filter((i) => choices[i.testimonialId] === 'Approved' && !ready[i.testimonialId]);
  const locked = phase !== 'choosing';

  function apply(decision) {
    setChoices((c) => { const n = { ...c }; picked.forEach((id) => { if (decision !== 'Approved' || ready[id]) n[id] = decision; }); return n; });
  }
  async function submit() {
    if (busy.current) return;
    if (!frozen.current) {
      if (!chosen.length || unseen.length) return;
      frozen.current = Object.freeze({ token, requestId: uuid(),
        choices: chosen.map((i) => Object.freeze({ testimonialId: i.testimonialId, decision: choices[i.testimonialId] })) });
    }
    busy.current = true; setPhase('sending'); setNotice('');
    try {
      const r = await consentRequest('/decisions', frozen.current);
      frozen.current = null; setSaved(r.items); setChoices({}); setPicked(new Set()); setPhase('choosing');
      setAttempt((n) => n + 1);
    } catch (e) {
      if (e.ambiguous) { setPhase('uncertain'); setNotice(e.message); }
      else { frozen.current = null; setPhase('choosing'); setNotice(e.message || 'Your answer was not saved.'); }
    } finally { busy.current = false; }
  }

  const expires = data && new Date(data.expiresAt);
  return <div className="cns">
    <header className="cns-top">
      <img src={`${import.meta.env.BASE_URL}images/evexia-logo.png`} alt="EVEXIA Life Sciences" width="126" height="66" referrerPolicy="no-referrer" />
      <span><Lock size={14} aria-hidden="true" /> Private review link</span>
    </header>
    <main className="cns-main" aria-labelledby="cns-title">
      <p className="cns-eyebrow">Testimonial permission</p>
      <h1 id="cns-title" tabIndex={-1}>{data ? `Dr ${data.items[0].doctorName} asked for your permission` : 'Your testimonial review'}</h1>
      <p className="cns-lede">Please read each testimonial exactly as it would appear. Permission is voluntary and is for the Doctor&apos;s marketing and promotional use. Your choice does not affect your care. Nothing is recorded until you choose and press Send.</p>

      {error ? <section className="cns-state is-error" role="alert"><h2>We can&apos;t show this review</h2><p>{error}</p>
        {token && <button type="button" className="cns-btn cns-btn--ghost" onClick={() => setAttempt((n) => n + 1)}><RotateCcw size={15} aria-hidden="true" /> Try again</button>}</section>
        : !data ? <div className="cns-skel" role="status" aria-label="Loading"><span /><span /><span /></div>
        : <>
          {expires && <p className="cns-meta">This link works until {expires.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}.</p>}
          {saved && <p className="cns-state is-ok" role="status"><ShieldCheck size={16} aria-hidden="true" /> Saved: {saved.map((s) => s.decision).join(', ')}. You may close this page.</p>}
          {notice && <p className={`cns-state${phase === 'uncertain' ? ' is-warn' : ' is-error'}`} role="alert">{notice}</p>}
          {open.length > 1 && <div className="cns-bulk" role="group" aria-label="Apply one choice to selected testimonials">
            <span>{picked.size} selected</span>
            <button type="button" className="cns-btn cns-btn--ghost" disabled={locked || !picked.size} onClick={() => apply('Approved')} data-testid="button-apply-approve">Approve selected</button>
            <button type="button" className="cns-btn cns-btn--ghost" disabled={locked || !picked.size} onClick={() => apply('Declined')} data-testid="button-apply-decline">Decline selected</button>
          </div>}
          {data.items.map((item, i) => <Item key={item.testimonialId} token={token} item={item} index={i} count={data.items.length} locked={locked}
            onReady={onReady} choice={choices[item.testimonialId] || null} picked={picked.has(item.testimonialId)}
            onPick={() => setPicked((s) => { const n = new Set(s); if (n.has(item.testimonialId)) n.delete(item.testimonialId); else n.add(item.testimonialId); return n; })}
            onChoose={(v) => setChoices((c) => { const n = { ...c }; if (v) n[item.testimonialId] = v; else delete n[item.testimonialId]; return n; })} />)}
          {open.length > 0 ? <div className="cns-send">
            <p>{chosen.length ? `${chosen.length} answer${chosen.length === 1 ? '' : 's'} ready. Testimonials without a choice stay unanswered.` : 'Choose Approve or Decline for at least one testimonial.'}{unseen.length ? ' Waiting for photos to be shown before an approval can be sent.' : ''}</p>
            {phase === 'uncertain'
              ? <button type="button" className="cns-btn" onClick={submit} data-testid="button-resend-same">Send again (same answer)</button>
              : <button type="button" className="cns-btn" onClick={submit} disabled={locked || !chosen.length || unseen.length > 0} data-testid="button-send-decisions">{phase === 'sending' ? 'Sending…' : 'Send my answer'}</button>}
          </div> : <p className="cns-state is-ok" role="status">Every testimonial in this request has an answer. Thank you.</p>}
        </>}
      <p className="cns-fine">This link is personal and short-lived. Answers are recorded as a response through the emailed link. To change your mind later, contact your Doctor.</p>
    </main>
  </div>;
}
