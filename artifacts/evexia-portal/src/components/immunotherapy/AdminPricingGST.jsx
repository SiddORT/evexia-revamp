import { useEffect, useState } from 'react';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { getSession, sessionEpoch } from '../../auth/adminSession.js';
import { useAdminDateFormatters } from '../admin/adminPreferences.js';
import { loadGSTSettings } from '../../services/serverGSTSettings.js';
import { money } from '../../services/serverImmunotherapy.js';

// Current policy estimate only: never part of editor values or order mutations.
// Mounted only by the saved Admin editor's Pricing card.
export default function AdminPricingGST({ ownerId, subtotal, draft = false }) {
  const session = useAdminSession();
  const owner = session.user?.id;
  const epoch = sessionEpoch();
  const { date } = useAdminDateFormatters();
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState(null);
  const key = owner && owner === ownerId && session.status === 'authenticated'
    ? JSON.stringify([owner, epoch, attempt]) : null;
  const current = key && response?.key === key ? response : null;
  const gst = current?.value;
  const unavailable = !key || current?.error;
  const loading = Boolean(key && !current);
  const label = unavailable ? 'Unavailable' : loading ? 'Loading…'
    : gst.requires_confirmation ? 'Unconfirmed' : `${gst.current.rate}%`;
  // loadGSTSettings validates the dated policy and its decimal-string rate.
  // Rate hundredths / 10,000 converts subtotal paise to GST paise.
  // Round once on the whole subtotal, half-up, without floating-point money.
  const rateParts = gst && !gst.requires_confirmation ? gst.current.rate.split('.') : null;
  const rateHundredths = rateParts
    ? BigInt(rateParts[0]) * 100n + BigInt((rateParts[1] || '').padEnd(2, '0')) : null;
  const tax = subtotal !== null && rateHundredths !== null
    ? (subtotal * rateHundredths + 5000n) / 10000n : null;
  const estimateLabel = unavailable ? 'Unavailable' : loading ? 'Loading…'
    : gst.requires_confirmation ? 'Unconfirmed' : 'Awaiting pricing';
  const draftLabel = draft ? ' (draft)' : '';

  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    const stillCurrent = () => !controller.signal.aborted
      && getSession().status === 'authenticated'
      && getSession().user?.id === owner && sessionEpoch() === epoch;
    loadGSTSettings(controller.signal)
      .then((value) => { if (stillCurrent()) setResponse({ key, value }); })
      .catch(() => { if (stillCurrent()) setResponse({ key, error: true }); });
    return () => controller.abort();
  }, [key, owner, epoch]);

  return <>
    <div><span>Order amount{draftLabel}</span><span data-testid="text-imm-total">{money(subtotal)}</span></div>
    <div role="status" data-testid="status-imm-pricing-gst">
      <span>GST (%)</span><span>{label}</span>
    </div>
    <div><span>GST amount{draftLabel}</span><span data-testid="text-imm-gst-amount">{tax === null ? estimateLabel : money(tax)}</span></div>
    <div className="imm-total"><span>Total order amount including GST{draftLabel}</span>
      <span data-testid="text-imm-total-including-gst">{tax === null ? estimateLabel : money(subtotal + tax)}</span></div>
    <p className="imm-hint" data-testid="text-imm-pricing-gst-context">
      {gst ? <>Shared GST Settings: server business date <time dateTime={gst.business_date}>{date(gst.business_date)}</time> (Asia/Kolkata).
        {gst.requires_confirmation && ' Confirm the policy in GST Settings before a percentage can be shown.'}</>
        : loading ? 'Loading shared GST Settings; no percentage is confirmed yet.'
          : 'Shared GST Settings unavailable; no percentage is shown.'}
      {' '}GST amount and tax-inclusive total are display-only estimates, not saved or applied tax and not added to the saved payable balance.
      {draft && ' Draft estimates use the displayed Order amount; saved figures remain unchanged.'}
      {!loading && key && (current?.error || gst?.requires_confirmation) && <>
        {' '}<button type="button" className="imm-link-btn" data-testid="button-imm-retry-gst"
          onClick={() => setAttempt((n) => n + 1)}>Retry GST Settings</button>
      </>}
    </p>
  </>;
}
