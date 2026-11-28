import { useEffect, useState } from 'react';
import { useAdminSession } from '../../../auth/AdminBoundary.jsx';
import { sessionEpoch } from '../../../auth/adminSession.js';
import { getAdminDashboard, INITIAL_FILTERS } from '../../../services/serverAdminDashboard.js';

export default function useAdminDashboard() {
  const session = useAdminSession();
  const epoch = sessionEpoch();
  const owner = `${session.user?.id || ''}/${epoch}/${session.status}`;
  const [applied, setApplied] = useState(INITIAL_FILTERS);
  const [draft, setDraft] = useState(INITIAL_FILTERS);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(true);
  const scopeKey = JSON.stringify([owner, applied]);
  const key = JSON.stringify([owner, applied, search]);
  useEffect(() => {
    const timer = setTimeout(() => { setSearch(query.trim()); }, 300);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setError(null); setBusy(true);
    if (session.status !== 'authenticated') return () => controller.abort();
    getAdminDashboard({ filters: applied, search, signal: controller.signal }).then((data) => {
      if (active && sessionEpoch() === epoch) setResult({ scopeKey, data });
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
  return { draft, setDraft, applied, apply: () => { setApplied({ ...draft }); },
    reset, query, setQuery, busy, error,
    data: result?.scopeKey === scopeKey ? result.data : null,
    reload: () => setRefresh((n) => n + 1), owner };
}
