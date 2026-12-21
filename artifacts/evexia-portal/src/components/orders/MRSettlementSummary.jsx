import { useEffect, useState } from 'react';
import { reportingIdentityGuard } from '../../auth/adminSession.js';
import { fetchHistory, inr, paymentLabel, verifyLabel } from '../../services/serverSettlements.js';
import { useAdminDateFormatters } from '../admin/adminPreferences.js';
import './mrSettlementSummary.css';

const NA = 'Unavailable';

function amount(value, paymentStatus) {
  return value == null
    ? <span className="mr-settlement__na">{paymentStatus === 'Pending pricing' ? 'Pending pricing' : NA}</span>
    : inr(value);
}

export default function MRSettlementSummary({ kind, orderId }) {
  const [record, setRecord] = useState(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const { date } = useAdminDateFormatters();

  useEffect(() => {
    const controller = new AbortController();
    const guard = reportingIdentityGuard();
    setRecord(null);
    setError('');
    fetchHistory(kind, orderId, controller.signal).then((result) => {
      guard();
      if (!controller.signal.aborted && result.kind === kind && result.id === orderId) setRecord(result);
    }).catch((cause) => {
      if (controller.signal.aborted) return;
      try { guard(); } catch { return; }
      setError(cause.message || 'Payment details could not be loaded.');
    });
    return () => controller.abort();
  }, [kind, orderId, revision]);

  if (error) return <section className="admin-panel mr-settlement" aria-labelledby="mr-settlement-title">
    <h2 id="mr-settlement-title">Payment details</h2>
    <p role="alert">{error}</p>
    <button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((n) => n + 1)}>Retry payment details</button>
  </section>;

  if (!record) return <section className="admin-panel mr-settlement" aria-labelledby="mr-settlement-title" aria-busy="true">
    <h2 id="mr-settlement-title">Payment details</h2>
    <p role="status">Loading saved payment history…</p>
  </section>;

  const transactions = record.transactions || [];
  const credits = record.credits || [];
  const cashStatus = paymentLabel(record) || record.paymentStatus;
  return <section className="admin-panel mr-settlement" aria-labelledby="mr-settlement-title" data-testid="mr-payment-summary">
    <h2 id="mr-settlement-title">Payment details</h2>
    <dl className="mr-settlement__totals">
      <div><dt>Saved total</dt><dd>{amount(record.total, record.paymentStatus)}</dd></div>
      <div><dt>Recorded payments</dt><dd>{inr(record.paid)}</dd></div>
      <div><dt>Active credits</dt><dd>{inr(record.credited)}</dd></div>
      <div><dt>Remaining balance</dt><dd>{amount(record.balance, record.paymentStatus)}</dd></div>
      <div><dt>Payment status</dt><dd><span className="mr-settlement__status">{cashStatus}</span></dd></div>
      <div><dt>Transaction verification</dt><dd><span className="mr-settlement__status">{verifyLabel(record.verification)}</span></dd></div>
    </dl>

    {kind === 'Lupin' && <p className="mr-settlement__note">Lupin orders do not accept cash payments. Any credits below are non-cash credits.</p>}

    <section className="mr-settlement__history" aria-labelledby="mr-settlement-transactions">
      <h3 id="mr-settlement-transactions">Recorded payments</h3>
      {transactions.length === 0
        ? <p className="mr-settlement__empty">No payment transactions have been recorded for this order.</p>
        : <ul className="mr-settlement__list">{transactions.map((transaction) => <li key={transaction.id}>
          <div className="mr-settlement__entry">
            <strong>{inr(transaction.amount)}</strong>
            <span>{date(transaction.date)} · {transaction.mode}</span>
            <span>Reference: {transaction.reference || 'Not supplied'}</span>
          </div>
          <span className={`mr-settlement__badge${transaction.verification === 'Verified' ? ' mr-settlement__badge--verified' : ' mr-settlement__badge--pending'}`}>
            {verifyLabel(transaction.verification)}
          </span>
        </li>)}</ul>}
    </section>

    {credits.length > 0 && <section className="mr-settlement__history" aria-labelledby="mr-settlement-credits">
      <h3 id="mr-settlement-credits">Credit notes (not cash)</h3>
      <ul className="mr-settlement__list">{credits.map((credit) => <li key={credit.id}>
        <div className="mr-settlement__entry">
          <strong>{inr(credit.amount)}</strong>
          <span>{credit.number} · {date(credit.date)}{credit.invoiceReference ? ` · Invoice ${credit.invoiceReference}` : ''}</span>
          {credit.status === 'Reverted' && <span>No longer reduces the balance.</span>}
        </div>
        <span className={`mr-settlement__badge${credit.status === 'Active' ? ' mr-settlement__badge--verified' : ''}`}>{credit.status === 'Active' ? 'Active credit' : 'Reverted'}</span>
      </li>)}</ul>
    </section>}
  </section>;
}
