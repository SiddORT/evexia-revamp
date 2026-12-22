import { useEffect, useState } from 'react';
import SearchableSelect from '../SearchableSelect.jsx';
import { getAdminDashboardOptions } from '../../../services/serverAdminDashboard.js';
import { sessionEpoch } from '../../../auth/adminSession.js';

export default function DashboardRemoteSelect({ resource, label, value, onChange, placeholder, owner, showPageCount = true }) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(null);
  const [history, setHistory] = useState([]);
  const [page, setPage] = useState(null);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const epoch = sessionEpoch();
    let active = true;
    setBusy(true); setError(null); setPage(null);
    const timer = setTimeout(() => {
      getAdminDashboardOptions({ resource, query, cursor, signal: controller.signal }).then((data) => {
        if (active && sessionEpoch() === epoch) setPage(data);
      }).catch((e) => { if (active && !controller.signal.aborted) setError(e); })
        .finally(() => { if (active) setBusy(false); });
    }, 250);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [resource, query, cursor, owner, retry]);
  const retained = selected?.value === value ? selected : value ? {
    value, label: resource === 'years' ? `FY ${value}-${String(Number(value) + 1).slice(-2)}`
      : `Saved ${resource === 'mrs' ? 'MR' : 'Zone'} selection (${value})`,
  } : null;
  const options = [...(retained && !page?.items.some((r) => r.value === value) ? [retained] : []), ...(page?.items || [])];
  return <div>
    <SearchableSelect id={`dash-${resource}`} label={label} value={value} options={options}
      placeholder={placeholder} searchOptions={() => options}
      onSearch={(q) => { setQuery(q); setCursor(null); setHistory([]); }}
      onChange={(v) => { setSelected(options.find((o) => o.value === v) || null); onChange(v); }} />
    <div className="dash-option-status" aria-live="polite">
      {busy ? 'Loading saved choices…' : error ? <><span>{error.message}</span> <button type="button" onClick={() => setRetry((n) => n + 1)}>Retry choices</button></> : <>
        {showPageCount && <span>{page?.items.length || 0} choices on this page</span>}
        {history.length > 0 && <button type="button" onClick={() => {
          setCursor(history[history.length - 1]); setHistory((h) => h.slice(0, -1));
        }}>Previous choices</button>}
        {page?.nextCursor && <button type="button" onClick={() => {
          setHistory((h) => [...h, cursor]); setCursor(page.nextCursor);
        }}>More choices</button>}
      </>}
    </div>
  </div>;
}
