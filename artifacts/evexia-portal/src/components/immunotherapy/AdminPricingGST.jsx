import { useEffect, useState } from 'react';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { getSession, sessionEpoch } from '../../auth/adminSession.js';
import { loadGSTReference } from '../../services/serverGSTSettings.js';
import { formatRatePercent } from '../../services/immunotherapyFinancials.js';

export function useOrderGSTReference({ ownerId, orderDate = null, enabled = true }) {
  const session = useAdminSession();
  const owner = session.user?.id;
  const epoch = sessionEpoch();
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState(null);
  const key = enabled && owner && owner === ownerId && session.status === 'authenticated'
    ? JSON.stringify([owner, epoch, orderDate || '', attempt]) : null;
  const current = key && response?.key === key ? response : null;
  const gst = current?.value || null;
  const loading = Boolean(key && !current);
  const unavailable = Boolean(enabled && (!key || current?.error));
  const requiresConfirmation = Boolean(!unavailable && !loading && gst?.requires_confirmation);
  const rate = !unavailable && !loading && gst && !gst.requires_confirmation ? gst.current.rate : null;

  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    const stillCurrent = () => !controller.signal.aborted
      && getSession().status === 'authenticated'
      && getSession().user?.id === owner && sessionEpoch() === epoch;
    loadGSTReference(controller.signal, orderDate)
      .then((value) => { if (stillCurrent()) setResponse({ key, value }); })
      .catch(() => { if (stillCurrent()) setResponse({ key, error: true }); });
    return () => controller.abort();
  }, [key, owner, epoch, orderDate]);

  return {
    loading,
    unavailable,
    requiresConfirmation,
    rate,
    rateLabel: rate ? formatRatePercent(rate) : '',
    applicableFrom: gst?.current?.applicable_from || null,
    canRetry: Boolean(!loading && key && (current?.error || gst?.requires_confirmation)),
    retry: () => setAttempt((n) => n + 1),
  };
}

export default useOrderGSTReference;
