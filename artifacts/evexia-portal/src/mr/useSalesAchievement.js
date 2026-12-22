import { useEffect, useState } from 'react';
import { useAdminSession } from '../auth/AdminBoundary.jsx';
import { contactReadScope, getSession, sessionEpoch } from '../auth/adminSession.js';
import { getMRSales, getMRSalesYears } from '../services/serverMRSales.js';

// Every read belongs to identity + period + search + page. Hiding old data happens during
// render, not only after an effect, so a late response cannot flash old figures.
function useSalesRead(kind, { year, period = 'all', search = '', offset = 0 } = {}) {
  const { status, user } = useAdminSession();
  const scope = contactReadScope(user);
  const epoch = sessionEpoch();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [summaryResult, setSummaryResult] = useState(null);
  const key = JSON.stringify([scope, epoch, kind, year, period, search, offset, revision]);
  const aggregateKey = JSON.stringify([scope, epoch, kind, year, period, revision]);
  useEffect(() => {
    if (status !== 'authenticated' || user?.identity_kind !== 'mr') {
      setResult(null);
      setSummaryResult(null);
      return undefined;
    }
    const controller = new AbortController();
    const params = { year, period, search, offset, limit: 25, mrId: user.mr_id, signal: controller.signal };
    const read = kind === 'years' ? getMRSalesYears(params) : getMRSales(params);
    const current = () => !controller.signal.aborted && sessionEpoch() === epoch
      && contactReadScope(getSession().user) === scope && getSession().status === 'authenticated';
    read.then((data) => {
      if (current()) {
        setResult({ key, aggregateKey, data });
        setSummaryResult({ aggregateKey, data });
      }
    })
      .catch((error) => { if (current()) setResult({ key, aggregateKey, error: error.message }); });
    return () => controller.abort();
  }, [key, status, scope, epoch, kind, year, period, search, offset, user?.mr_id]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setRevision((n) => n + 1); };
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('evexia:sales-history-change', refresh);
    const historyChannel = typeof window.BroadcastChannel === 'function' ? new window.BroadcastChannel('evexia-sales-history') : null;
    if (historyChannel) historyChannel.onmessage = refresh;
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('evexia:sales-history-change', refresh);
      historyChannel?.close();
    };
  }, []);
  const visible = status === 'authenticated' && result?.key === key ? result : null;
  const summary = status === 'authenticated' && summaryResult?.aggregateKey === aggregateKey ? summaryResult.data : null;
  return { data: visible?.data, error: visible?.error, loading: !visible,
    summaryData: summary, refresh: () => setRevision((n) => n + 1) };
}

export function useSalesAchievement(params) {
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);
  const report = useSalesRead('report', { ...params, search: query });
  return { ...report, search: searchInput, query,
    setSearch: (value) => setSearchInput(String(value).slice(0, 100)) };
}
export const useSalesYears = (offset) => useSalesRead('years', { offset });
