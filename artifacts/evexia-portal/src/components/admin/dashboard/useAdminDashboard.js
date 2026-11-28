import { useEffect, useState } from 'react';
import { useAdminSession } from '../../../auth/AdminBoundary.jsx';
import { getSession, sessionEpoch, subscribeSession } from '../../../auth/adminSession.js';
import { isSuperAdminIdentity } from '../../../auth/capabilities.js';
import { getAdminDashboard, INITIAL_FILTERS } from '../../../services/serverAdminDashboard.js';

export default function useAdminDashboard({ filters = INITIAL_FILTERS, search: initialSearch = '' } = {}) {
  const session = useAdminSession();
  const epoch = sessionEpoch();
  const owner = `${session.user?.id || ''}/${epoch}/${session.status}`;
  const [applied, setApplied] = useState(filters);
  const [draft, setDraft] = useState(filters);
  const [query, setQuery] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch.trim());
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(true);
  const scopeKey = JSON.stringify([owner, applied]);
  const key = JSON.stringify([owner, applied, search]);
  const requestKey = JSON.stringify([key, refresh]);
  useEffect(() => subscribeSession(() => {
    const current = getSession();
    if (sessionEpoch() !== epoch || current.status !== 'authenticated'
        || current.user?.id !== session.user?.id || !isSuperAdminIdentity(current.user)) {
      setResult(null);
    }
  }), [epoch, session.user?.id]);
  useEffect(() => {
    const timer = setTimeout(() => { setSearch(query.trim()); }, 300);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setError(null); setBusy(true);
    if (session.status !== 'authenticated' || !isSuperAdminIdentity(session.user)) {
      setResult(null); setBusy(false);
      return () => controller.abort();
    }
    getAdminDashboard({ filters: applied, search, signal: controller.signal }).then((data) => {
      if (active && sessionEpoch() === epoch) setResult({ scopeKey, requestKey, data });
    }).catch((e) => {
      if (active && !controller.signal.aborted && sessionEpoch() === epoch) {
        if (e.status === 401 || e.status === 403) setResult(null);
        setError(e);
      }
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; controller.abort(); };
  }, [key, refresh]);
  const reset = () => {
    setApplied(INITIAL_FILTERS); setDraft(INITIAL_FILTERS); setQuery(''); setSearch('');
    setRefresh((n) => n + 1);
  };
  const data = session.status === 'authenticated' && isSuperAdminIdentity(session.user)
    && result?.scopeKey === scopeKey ? result.data : null;
  const current = Boolean(data && !busy && !error && result.requestKey === requestKey
    && query.trim() === search && data.mrDue.search === search);
  // Recheck synchronous auth state at the download gesture, not just render.
  const canExport = () => current && sessionEpoch() === epoch
    && getSession().status === 'authenticated' && getSession().user?.id === session.user?.id
    && isSuperAdminIdentity(getSession().user)
    && data.mrDue.complete && data.mrDue.aggregate.complete
    && data.mrDue.offset === 0 && data.mrDue.total === data.mrDue.items.length;
  return { draft, setDraft, applied, apply: () => { setApplied({ ...draft }); },
    reset, query, setQuery, busy, error, current, canExport, data,
    reload: () => setRefresh((n) => n + 1), owner };
}
