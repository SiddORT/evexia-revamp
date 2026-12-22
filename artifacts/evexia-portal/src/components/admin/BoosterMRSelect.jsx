import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import SearchableSelect from './SearchableSelect.jsx';
import { listBoosterMRChoices } from '../../services/boosterReports.js';

export default function BoosterMRSelect({ id, admin = false, value = [], onChange, label = 'MR' }) {
  const [query, setQuery] = useState('');
  const [choices, setChoices] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const sequence = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    const current = ++sequence.current;
    const timer = setTimeout(() => {
      setLoading(true); setError('');
      listBoosterMRChoices({ search: query, admin, offset: 0, limit: 50, signal: controller.signal })
        .then((data) => {
          if (sequence.current !== current) return;
          setChoices(data.items); setTotal(data.total);
        })
        .catch((cause) => { if (!controller.signal.aborted && sequence.current === current) setError(cause.message); })
        .finally(() => { if (sequence.current === current) setLoading(false); });
    }, query ? 220 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, admin, revision]);
  const selectedOptions = useMemo(() => value.map((item) => typeof item === 'object'
    ? item : choices.find((choice) => String(choice.value) === String(item)) || { value: item, label: String(item) }), [value, choices]);
  const options = useMemo(() => {
    const map = new Map(selectedOptions.map((item) => [String(item.value), item]));
    choices.forEach((item) => map.set(String(item.value), item));
    return [...map.values()];
  }, [choices, selectedOptions]);
  const selection = selectedOptions.map((item) => String(item.value));
  async function loadMore() {
    if (loadingMore || choices.length >= total) return;
    const current = sequence.current;
    setLoadingMore(true); setError('');
    try {
      const data = await listBoosterMRChoices({
        search: query, admin, offset: choices.length, limit: 50,
      });
      if (sequence.current === current) {
        setChoices((old) => [...old, ...data.items.filter((item) =>
          !old.some((saved) => String(saved.value) === String(item.value)))]);
        setTotal(data.total);
      }
    } catch (cause) {
      if (sequence.current === current) setError(cause.message);
    } finally {
      if (sequence.current === current) setLoadingMore(false);
    }
  }
  return <div className="booster-mr-select">
    <SearchableSelect id={id} label={label} value="" values={selection} options={options} multiple
      onChange={(next) => {
        const option = options.find((item) => String(item.value) === String(next));
        if (!option) return;
        const nextItems = selection.includes(String(next))
          ? selectedOptions.filter((item) => String(item.value) !== String(next))
          : [...selectedOptions, option];
        onChange(nextItems);
      }} placeholder={selection.length ? `${selection.length} selected` : `All ${label}s`}
      onSearch={setQuery} loading={loading} viewportMenu emptyMessage={loading ? 'Loading authorized MRs…' : 'No matching MRs'}
      testId={`select-${id}`} />
    {choices.length < total && <button type="button" className="booster-load-more"
      disabled={loading || loadingMore} onClick={loadMore}>
      {loadingMore ? 'Loading MRs…' : `Load more MRs (${choices.length} of ${total})`}
    </button>}
    {selection.length > 0 && <div className="booster-chips" aria-label={`Selected ${label}s`}>
      {selectedOptions.map((item) => <button type="button" key={item.value} onClick={() => onChange(selectedOptions.filter((s) => s.value !== item.value))} aria-label={`Remove ${item.label}`}>
        {item.label}<X size={13} aria-hidden="true" />
      </button>)}
      <button type="button" className="booster-clear" onClick={() => onChange([])}>Clear</button>
    </div>}
    {error && <div className="booster-choice-error" role="alert">{error}<button type="button" onClick={() => setRevision((n) => n + 1)}>Retry</button></div>}
  </div>;
}
