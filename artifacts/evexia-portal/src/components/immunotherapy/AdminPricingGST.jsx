import { useEffect, useState } from 'react';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { getSession, sessionEpoch } from '../../auth/adminSession.js';
import { useAdminDateFormatters } from '../admin/adminPreferences.js';
import { loadGSTSettings } from '../../services/serverGSTSettings.js';

// Current policy context only: never part of editor values or order mutations.
// Mounted only by the saved Admin editor's Pricing card.
export default function AdminPricingGST({ ownerId }) {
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
    <div role="status" data-testid="status-imm-pricing-gst">
      <span>GST (%)</span><span>{label}</span>
    </div>
    <p className="imm-hint" data-testid="text-imm-pricing-gst-context">
      {gst ? <>Shared GST Settings as of <time dateTime={gst.business_date}>{date(gst.business_date)}</time> (Asia/Kolkata).
        {gst.requires_confirmation && ' Confirm the policy in GST Settings before a percentage can be shown.'}</>
        : loading ? 'Loading shared GST Settings; no percentage is confirmed yet.'
          : 'Shared GST Settings unavailable; no percentage is shown.'}
      {' '}Display only, not historical applied tax. GST is not added to MRP or Total.
      {!loading && key && (current?.error || gst?.requires_confirmation) && <>
        {' '}<button type="button" className="imm-link-btn" data-testid="button-imm-retry-gst"
          onClick={() => setAttempt((n) => n + 1)}>Retry GST Settings</button>
      </>}
    </p>
  </>;
}
