import { useEffect, useRef, useState } from 'react';
import SearchableControl from './SearchableControl.jsx';
import { listZoneChoices } from '../../services/serverHeadquarters.js';
import { getSession, reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';

/** Read-only, HQ-authorized references; never invent or create a zone. */
export default function HeadquarterImportZones({ disabled }) {
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const gen = useRef(0);
  const mounted = useRef(true);
  const request = useRef(null);
  const timer = useRef(null);
  const known = useRef(new Map());
  const moreFlight = useRef(null);

  function cancelInFlight() {
    gen.current += 1;
    clearTimeout(timer.current);
    timer.current = null;
    request.current?.abort();
    request.current = null;
    moreFlight.current = null;
    setLoading(false);
  }

  function search(next) {
    if (disabled || getSession().status !== 'authenticated') return;
    gen.current += 1;
    clearTimeout(timer.current);
    timer.current = null;
    request.current?.abort();
    request.current = null;
    moreFlight.current = null;
    setItems([]);
    setTotal(0);
    setLoading(true);
    setError('');
    setQuery(next);
    setTick((v) => v + 1);
  }

  useEffect(() => {
    mounted.current = true;
    let owner = getSession().user?.id;
    const unsubscribe = subscribeSession(() => {
      const nextOwner = getSession().user?.id;
      if (nextOwner !== owner) {
        owner = nextOwner;
        gen.current += 1;
        clearTimeout(timer.current);
        timer.current = null;
        request.current?.abort();
        request.current = null;
        moreFlight.current = null;
        known.current.clear();
        setSelected(null);
        setQuery('');
        setItems([]);
        setTotal(0);
        setLoading(false);
        setError('');
        setTick(0);
      }
    });
    return () => {
      mounted.current = false;
      gen.current += 1;
      clearTimeout(timer.current);
      timer.current = null;
      request.current?.abort();
      request.current = null;
      moreFlight.current = null;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (disabled) cancelInFlight();
  }, [disabled]);

  useEffect(() => {
    if (!tick || getSession().status !== 'authenticated') return undefined;
    const controller = new AbortController();
    request.current = controller;
    const guard = reportingIdentityGuard();
    const mine = ++gen.current;
    setLoading(true);
    setError('');
    timer.current = setTimeout(() => {
      timer.current = null;
      listZoneChoices({ query: query.trim(), limit: 100, offset: 0 }, controller.signal)
        .then((result) => {
          guard();
          if (!controller.signal.aborted && mounted.current && gen.current === mine) {
            result.items.forEach((zone) => known.current.set(zone.id, zone));
            setItems(result.items);
            setTotal(result.total);
          }
        })
        .catch((cause) => {
          try { guard(); } catch { return; }
          if (!controller.signal.aborted && mounted.current && gen.current === mine) setError(cause.message);
        })
        .finally(() => {
          if (request.current === controller) request.current = null;
          if (!controller.signal.aborted && mounted.current && gen.current === mine) setLoading(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer.current);
      timer.current = null;
      controller.abort();
      if (request.current === controller) request.current = null;
    };
  }, [query, tick]);

  async function more() {
    if (disabled || loading || getSession().status !== 'authenticated' || moreFlight.current === gen.current) return;
    const controller = new AbortController();
    request.current = controller;
    const guard = reportingIdentityGuard();
    const mine = gen.current;
    moreFlight.current = mine;
    setLoading(true);
    setError('');
    try {
      const result = await listZoneChoices({ query: query.trim(), limit: 100, offset: items.length }, controller.signal);
      guard();
      if (controller.signal.aborted || !mounted.current || gen.current !== mine) return;
      result.items.forEach((zone) => known.current.set(zone.id, zone));
      setItems((cur) => [...cur, ...result.items.filter((zone) => !cur.some((existing) => existing.id === zone.id))]);
      setTotal(result.total);
    } catch (cause) {
      try { guard(); } catch { return; }
      if (!controller.signal.aborted && mounted.current && gen.current === mine) setError(cause.message);
    } finally {
      if (request.current === controller) request.current = null;
      if (moreFlight.current === mine) moreFlight.current = null;
      if (!controller.signal.aborted && mounted.current && gen.current === mine) setLoading(false);
    }
  }

  function handleSelect(zoneId) {
    const zone = known.current.get(zoneId) || items.find((item) => item.id === zoneId) || null;
    setSelected(zone);
  }

  const choices = items.map((zone) => ({ value: zone.id, label: zone.name }));

  return <div className="admin-hq-import-zones">
    <label htmlFor="headquarter-import-zones" className="admin-hq-import-zones__label">
      Browse saved active Zone names for your file
    </label>
    <SearchableControl
      id="headquarter-import-zones"
      label="Saved active Zone names"
      value={selected?.id || ''}
      selectedLabel={selected?.name || ''}
      choices={choices}
      onChange={handleSelect}
      onSearch={search}
      onDismiss={cancelInFlight}
      searchMaxLength={200}
      placeholder="Search saved active Zone names"
      disabled={disabled}
      loading={loading}
      testId="select-headquarter-import-zones"
      feedback={error ? `Zones could not be loaded. ${error}` : loading ? 'Loading zones…'
        : `Showing ${items.length} of ${total} active zones${!items.length ? (query.trim() ? '. No matches found.' : '. No active zones available.') : '.'}`}
      action={error ? { label: items.length ? 'Retry load more zones' : 'Retry', pending: loading || disabled,
        run: items.length ? more : () => search(query) }
        : items.length < total ? { label: loading ? 'Loading…' : 'Load more zones', pending: loading || disabled, run: more } : null}
    />
  </div>;
}
