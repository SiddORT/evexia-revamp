import { useEffect, useRef, useState } from 'react';
export const MAX_OPTIONS = 100;

// Bounded remote search with explicit "load more" cursor paging. Each open
// issues a fresh query, so newly saved patients appear without cache bridging.
export default function useRemoteChoices(fetcher, formatError) {
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [partial, setPartial] = useState(false);
  const [capped, setCapped] = useState(false);
  const ctrl = useRef(null);
  const query = useRef('');
  const timer = useRef(null);
  const fetchRef = useRef(fetcher);
  const errorRef = useRef(formatError);
  const currentItems = useRef([]);
  fetchRef.current = fetcher;
  errorRef.current = formatError;
  useEffect(() => () => { ctrl.current?.abort(); clearTimeout(timer.current); }, []);
  function run(q, after) {
    ctrl.current?.abort();
    const c = new AbortController(); ctrl.current = c;
    setLoading(true); setError('');
    fetchRef.current(q, after, c.signal).then((page) => {
      if (c.signal.aborted) return;
      const next = after ? [...currentItems.current, ...page.items] : page.items;
      const full = next.length >= MAX_OPTIONS;
      currentItems.current = next.slice(0, MAX_OPTIONS);
      setItems(currentItems.current);
      setCursor(full ? null : page.nextCursor || null); setCapped(Boolean(full && page.nextCursor)); setPartial(Boolean(page.partial));
    }).catch((e) => { if (!c.signal.aborted && e?.name !== 'AbortError') setError(errorRef.current?.(e) || 'Choices could not be loaded.'); })
      .finally(() => { if (!c.signal.aborted) setLoading(false); });
  }
  function search(q) {
    query.current = q.trim(); clearTimeout(timer.current);
    // Drop old-query choices immediately; never show them during the debounce.
    ctrl.current?.abort(); currentItems.current = []; setItems([]); setCursor(null); setPartial(false); setCapped(false); setError(''); setLoading(true);
    timer.current = setTimeout(() => run(query.current, null), q ? 250 : 0);
  }
  const more = () => { if (cursor && !loading) run(query.current, cursor); };
  const retry = () => { clearTimeout(timer.current); run(query.current, null); };
  return { items, cursor, loading, error, partial, capped, search, more, retry };
}
