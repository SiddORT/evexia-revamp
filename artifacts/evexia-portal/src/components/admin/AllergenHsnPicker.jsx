import { useEffect, useRef, useState } from 'react';
import { lookupAllergenHsn, normalGst } from '../../services/serverHsn.js';
import { getSession, reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import AllergenSearchableSelect from './AllergenSearchableSelect.jsx';

const PAGE = 25;

function formatHsn(item, saved = false) {
  return `${item.code} · GST ${item.gst}%${saved ? ' (saved)' : ''}`;
}

export default function AllergenHsnPicker({
  id,
  label = 'HSN code',
  value,
  onChange,
  retained = null,
  matched = null,
  invalid = false,
  testId,
  disabled = false,
  describedBy,
}) {
  const [request, setRequest] = useState({ search: '', offset: 0, revision: 0 });
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const selectedValue = useRef(value);
  selectedValue.current = value;

  useEffect(() => {
    const owner = getSession().user?.id;
    return subscribeSession(() => {
      const session = getSession();
      if (session.user?.id !== owner || !['authenticated', 'renewing', 'renewal-error'].includes(session.status)) {
        generation.current++;
        setItems([]);
        setSelected(null);
        setTotal(0);
        setError('');
      }
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const current = ++generation.current;
    let guard;
    try { guard = reportingIdentityGuard(); } catch { return undefined; }
    setLoading(true);
    setError('');
    const timer = setTimeout(() => {
      lookupAllergenHsn({ query: request.search.trim(), limit: PAGE, offset: request.offset }, controller.signal)
        .then((page) => {
          guard();
          if (controller.signal.aborted || generation.current !== current) return;
          const active = (page.items || []).filter((item) => !item.status || item.status === 'active');
          const known = active.find((item) => item.code === selectedValue.current);
          if (known) setSelected(known);
          setItems((previous) => (
            request.offset
              ? [...previous, ...active.filter((item) => !previous.some((old) => old.code === item.code))]
              : active
          ));
          setTotal(typeof page.filtered === 'number' ? page.filtered : active.length);
        })
        .catch((cause) => {
          try { guard(); } catch { return; }
          if (!controller.signal.aborted && generation.current === current) setError(cause.message);
        })
        .finally(() => {
          if (!controller.signal.aborted && generation.current === current) setLoading(false);
        });
    }, request.offset ? 0 : 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [request]);

  function search(text) {
    if (text === request.search) return;
    generation.current++;
    setItems([]);
    setTotal(0);
    setLoading(true);
    setError('');
    setRequest((previous) => ({ ...previous, search: text, offset: 0 }));
  }

  const options = items.map((item) => ({ value: item.code, label: formatHsn(item), item }));
  const inItems = items.find((item) => item.code === value) || null;
  const activeKnown = inItems || (matched?.code === value ? matched : null) || (selected?.code === value ? selected : null);
  const retainedMatchesValue = Boolean(retained?.code && retained.code === value);
  const retainedDiffersFromActive = retainedMatchesValue && (!activeKnown || normalGst(activeKnown.gst) !== normalGst(retained.gst));

  let selectedLabel;
  if (value) {
    if (retainedDiffersFromActive) selectedLabel = formatHsn(retained, true);
    else if (activeKnown) selectedLabel = formatHsn(activeKnown);
    else if (retainedMatchesValue) selectedLabel = formatHsn(retained);
    else selectedLabel = value;
  }

  const query = request.search.trim().toLocaleLowerCase();
  const matchesQuery = (item) => !query || item.code.toLocaleLowerCase().includes(query) || String(item.gst).toLocaleLowerCase().includes(query);

  if (retainedMatchesValue && !options.some((option) => option.value === retained.code) && matchesQuery(retained)) {
    options.unshift({ value: retained.code, label: formatHsn(retained, true), item: retained });
  } else if (activeKnown && !options.some((option) => option.value === activeKnown.code) && matchesQuery(activeKnown)) {
    options.unshift({ value: activeKnown.code, label: formatHsn(activeKnown), item: activeKnown });
  }

  options.unshift({ value: '', label: 'Select HSN code' });

  return (
    <AllergenSearchableSelect
      id={id}
      label={label}
      value={value}
      options={options}
      selectedLabel={selectedLabel}
      empty={!items.length && !(retainedMatchesValue && matchesQuery(retained))}
      invalid={invalid}
      describedBy={describedBy}
      disabled={disabled}
      testId={testId}
      placeholder="Select HSN code"
      onSearch={search}
      onChange={(next) => {
        const option = options.find((entry) => entry.value === next);
        const item = option?.item || null;
        setSelected(item);
        onChange(next, item);
      }}
      loading={loading}
      error={error}
      onRetry={() => setRequest((previous) => ({ ...previous, revision: previous.revision + 1 }))}
      remaining={Math.max(0, total - items.length)}
      onMore={() => {
        setLoading(true);
        setRequest((previous) => ({ ...previous, offset: items.length }));
      }}
    />
  );
}
