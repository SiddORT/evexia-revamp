import { useEffect, useRef, useState } from 'react';
import { lookupAllergenHsn, normalGst } from '../../services/serverHsn.js';
import { getSession, reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import AllergenSearchableSelect from './AllergenSearchableSelect.jsx';

const PAGE = 25;

function formatGst(item, saved = false) {
  return `${item.gst}%${item.code ? ` · HSN ${item.code}` : ''}${saved ? ' (saved)' : ''}`;
}

function sameGst(a, b) {
  if (String(a ?? '') === String(b ?? '')) return true;
  const na = normalGst(a);
  const nb = normalGst(b);
  return na !== null && nb !== null && na === nb;
}

export default function AllergenGstPicker({
  id,
  label = 'GST (%)',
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
    const searchTerm = request.search.trim().replace(/%$/, '').trim();
    const timer = setTimeout(() => {
      lookupAllergenHsn({ query: searchTerm, limit: PAGE, offset: request.offset }, controller.signal)
        .then((page) => {
          guard();
          if (controller.signal.aborted || generation.current !== current) return;
          const active = (page.items || []).filter((item) => !item.status || item.status === 'active');
          const known = selectedValue.current
            ? active.find((item) => sameGst(item.gst, selectedValue.current))
            : null;
          if (known) setSelected(known);
          setItems((previous) => (
            request.offset
              ? [...previous, ...active.filter((item) => !previous.some((old) => sameGst(old.gst, item.gst)))]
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

  const stringValue = value === null || value === undefined ? '' : String(value);
  const options = items.map((item) => ({ value: String(item.gst), label: formatGst(item), item }));
  const inItems = stringValue ? (items.find((item) => sameGst(item.gst, stringValue)) || null) : null;
  const activeKnown = inItems
    || (stringValue && matched && sameGst(matched.gst, stringValue) ? matched : null)
    || (stringValue && selected && sameGst(selected.gst, stringValue) ? selected : null);
  const retainedMatchesValue = Boolean(stringValue && retained && String(retained.gst ?? '') !== '' && sameGst(retained.gst, stringValue));
  const retainedDiffersFromActive = retainedMatchesValue
    && (!activeKnown || String(activeKnown.code || '') !== String(retained.code || ''));

  let selectedLabel;
  if (stringValue) {
    if (retainedDiffersFromActive) selectedLabel = formatGst(retained, true);
    else if (activeKnown) selectedLabel = formatGst(activeKnown);
    else if (retainedMatchesValue) selectedLabel = formatGst(retained);
    else selectedLabel = `${stringValue}%`;
  }

  const query = request.search.trim().replace(/%$/, '').trim().toLocaleLowerCase();
  const matchesQuery = (item) => !query
    || String(item.gst).toLocaleLowerCase().includes(query)
    || Boolean(item.code && item.code.toLocaleLowerCase().includes(query));

  if (retainedMatchesValue && !options.some((option) => sameGst(option.value, retained.gst)) && matchesQuery(retained)) {
    options.unshift({ value: String(retained.gst), label: formatGst(retained, true), item: retained });
  } else if (activeKnown && !options.some((option) => sameGst(option.value, activeKnown.gst)) && matchesQuery(activeKnown)) {
    options.unshift({ value: String(activeKnown.gst), label: formatGst(activeKnown), item: activeKnown });
  }

  options.unshift({ value: '', label: 'Select GST (%)' });

  return (
    <AllergenSearchableSelect
      id={id}
      label={label}
      value={stringValue}
      options={options}
      selectedLabel={selectedLabel}
      empty={!items.length && !(retainedMatchesValue && matchesQuery(retained))}
      invalid={invalid}
      describedBy={describedBy}
      disabled={disabled}
      testId={testId}
      placeholder="Select GST (%)"
      onSearch={search}
      onChange={(next) => {
        const option = options.find((entry) => entry.value === next);
        const item = option?.item || null;
        setSelected(item?.status === 'active' ? item : null);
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
