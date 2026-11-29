import { useEffect, useRef, useState } from 'react';
import { reportingIdentityGuard } from '../../auth/adminSession.js';
import { creditEligible, inr, listSettlements } from '../../services/serverSettlements.js';
import CreditNoteDialog from './CreditNoteDialog.jsx';

/** Noncash candidate control, deliberately separate from cash transactions. */
export default function LupinCreditOrders({ date, onCommitted }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState(null);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState(null);
  const returnRef = useRef(null);
  const sectionRef = useRef(null);
  const close = () => {
    setChosen(null);
    requestAnimationFrame(() => (returnRef.current?.isConnected ? returnRef.current : sectionRef.current)?.focus());
  };
  const key = JSON.stringify([search, offset, revision]);
  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    const guard = reportingIdentityGuard();
    setError('');
    listSettlements({ kind: 'Lupin', credit_candidates: true, search },
      { offset, limit: 25, signal: controller.signal }).then((page) => {
      guard();
      if (!controller.signal.aborted) setResponse({ key, page });
    }).catch((err) => {
      if (controller.signal.aborted) return;
      try { guard(); } catch { return; }
      setError(err.message || 'Lupin credit candidates could not be loaded.');
    });
    return () => controller.abort();
  }, [open, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const page = response?.key === key ? response.page : null;
  return <section ref={sectionRef} tabIndex={-1} className="admin-panel" aria-label="Lupin noncash credit notes">
    <button type="button" className="admin-button admin-button--secondary" aria-expanded={open}
      onClick={() => setOpen((v) => !v)}>Lupin noncash credit notes</button>
    {open && <>
      <p>Lupin is excluded from cash settlements. Existing balances and protected credit-note rules are unchanged.</p>
      <label>Find saved Lupin order <input type="search" value={search} maxLength={100}
        onChange={(e) => { setSearch(e.target.value); setOffset(0); }} /></label>
      {error ? <p role="alert">{error} <button type="button" onClick={() => setRevision((v) => v + 1)}>Retry</button></p>
        : !page ? <p role="status">Loading saved orders…</p> : <>
          <ul>{page.items.map((row) => <li key={row.key}>
            <strong>{row.number}</strong> · {date(row.date)} · {row.status} · Balance {inr(row.balance)}
            {creditEligible(row) ? <button type="button" className="admin-button admin-button--secondary"
              onClick={(e) => { returnRef.current = e.currentTarget; setChosen(row); }}>Add credit note</button> : <span> · Not eligible for a new credit</span>}
          </li>)}</ul>
          {!page.total && <p>No matching saved Lupin orders.</p>}
          <button type="button" disabled={!offset} onClick={() => setOffset((v) => Math.max(0, v - 25))}>Previous</button>
          <span> {offset + 1 > page.total ? 0 : offset + 1}–{Math.min(offset + 25, page.total)} of {page.total} </span>
          <button type="button" disabled={offset + 25 >= page.total} onClick={() => setOffset((v) => v + 25)}>Next</button>
        </>}
    </>}
    {chosen && <CreditNoteDialog row={chosen} onClose={close} onCommitted={(note) => {
      close(); setRevision((v) => v + 1); onCommitted(note);
    }} />}
  </section>;
}
