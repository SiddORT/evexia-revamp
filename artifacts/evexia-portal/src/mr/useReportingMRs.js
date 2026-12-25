import { useEffect, useState } from 'react';
import { useAdminSession } from '../auth/AdminBoundary.jsx';
import { contactReadScope, getSession, sessionEpoch } from '../auth/adminSession.js';
import { getDirectReportOrders, getDirectReports, getDirectReportsAvailability } from '../services/serverMRDirectReports.js';

function useScoped(load, parts, enabled = true, keepAvailability = false) {
  const { status, user } = useAdminSession();
  const scope = contactReadScope(user);
  const epoch = sessionEpoch();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const key = JSON.stringify([scope, epoch, revision, ...parts]);
  const ok = enabled && status === 'authenticated' && user?.identity_kind === 'mr';
  useEffect(() => {
    if (!ok) { setResult(null); return undefined; }
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && sessionEpoch() === epoch
      && contactReadScope(getSession().user) === scope && getSession().status === 'authenticated';
    load({ mrId: user.mr_id, signal: controller.signal })
      .then((data) => { if (current()) setResult({ key, scope, epoch, data }); })
      .catch((error) => { if (current()) setResult({ key, scope, epoch, error: error.message }); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ok, user?.mr_id]);
  const visible = ok && result?.key === key ? result : null;
  // Keep an established tab mounted during same-session availability refresh,
  // not across identities/errors. Performance rows never use this retention.
  const retained = keepAvailability && ok && result?.scope === scope && result?.epoch === epoch ? result?.data : null;
  return { data: visible?.data ?? retained, error: visible?.error, loading: ok && !visible, scope,
    refresh: () => setRevision((n) => n + 1) };
}

export function useReportingAvailability(refreshKey = 0) {
  return useScoped((o) => getDirectReportsAvailability(o), ['availability', refreshKey], true, true);
}

export function useReportingMRs({ year = null, period = 'all', offset = 0, refreshKey = 0, enabled = false }) {
  return useScoped((o) => getDirectReports({ ...o, year, period, offset }), ['reports', year, period, offset, refreshKey], enabled);
}

export function useReportingMROrders({ reportMrId, year, period, offset = 0, refreshKey = 0 }) {
  return useScoped((o) => getDirectReportOrders({ ...o, reportMrId, year, period, offset }),
    ['report-orders', reportMrId, year, period, offset, refreshKey]);
}
