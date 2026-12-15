import { useCallback, useEffect, useRef, useState } from 'react';
import * as service from '../services/serverVendors.js';

const EMPTY_FILTERS = { states: [], cities: [], citiesByState: {} };

export default function useVendors(query, status, page, pageSize, state = 'all', city = 'all') {
  const [data, setData] = useState({ items: [], total: 0, filtered: 0 });
  const [filterChoices, setFilterChoices] = useState(EMPTY_FILTERS);
  const [filterError, setFilterError] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');
  const [revision, refresh] = useState(0);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const retry = useCallback(() => refresh((value) => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    service.vendorFilterChoices(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setFilterChoices({ states: result.states, cities: result.cities, citiesByState: result.citiesByState });
          setFilterError('');
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setFilterChoices(EMPTY_FILTERS);
          setFilterError(cause.message || 'Vendor State and City filter choices could not be loaded.');
        }
      });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      service.listVendors({ query, status, state, city, limit: pageSize, offset: (page - 1) * pageSize }, controller.signal)
        .then((result) => { if (!controller.signal.aborted) { setData(result); setError(''); } })
        .catch((cause) => { if (!controller.signal.aborted) { setData({ items: [], total: 0, filtered: 0 }); setError(cause.message || 'Vendors could not be loaded.'); } })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, status, state, city, page, pageSize, revision]);
  useEffect(() => {
    const listener = () => { if (document.visibilityState === 'visible') retry(); };
    window.addEventListener('focus', listener);
    return () => window.removeEventListener('focus', listener);
  }, [retry]);
  async function apply(work, message) {
    if (busy.current) return { success: false, error: 'A save is already pending.' };
    busy.current = true;
    setPending(true);
    try {
      await work();
      setFeedback(message);
      retry();
      return { success: true };
    } catch (cause) {
      return { success: false, error: cause.message || 'Vendor request failed.', code: cause.code, ambiguous: cause.ambiguous, fields: cause.fields || cause.fieldErrors };
    } finally { busy.current = false; setPending(false); }
  }
  return {
    records: data.items, total: data.total, filtered: data.filtered,
    states: filterChoices.states, cities: filterChoices.cities, citiesByState: filterChoices.citiesByState, filterError,
    loading, pending, error, feedback, retry,
    clearFeedback: () => setFeedback(''),
    add: (values) => apply(() => service.createVendor(values), 'Vendor added to shared records.'),
    edit: (record, values) => apply(() => service.editVendor(record, values), 'Vendor updated.'),
    remove: (record) => apply(() => service.deleteVendor(record), 'Vendor deleted. Server deletion history retained.'),
    changeStatus: (record, status) => apply(() => service.statusVendor(record, status), 'Vendor status updated.'),
  };
}
