import { useCallback, useEffect, useRef, useState } from 'react';
import { allergyScheduleRequest } from '../../auth/adminSession.js';
import { UUID, scheduleReadFailure } from './schedulingUtils.js';

const LIMIT = 50;

// Read ownership lives above the form so page refresh never remounts its draft.
export default function useScheduleOptions(enabled) {
  const [options, setOptions] = useState({
    loading: true, error: '', failure: '', verified: false, hasData: false,
    patients: [], total: 0, mr: null, venue: '', guidance: [], more: false,
  });
  const ctrl = useRef(null);
  const load = useCallback(async (offset = 0) => {
    // A synchronous guard also covers repeated clicks before React renders.
    if (ctrl.current && !ctrl.current.signal.aborted) return;
    const ac = new AbortController(); ctrl.current = ac;
    setOptions((o) => ({ ...o, loading: true, error: '', more: !!offset, verified: false }));
    try {
      const d = await allergyScheduleRequest('/options', { params: { limit: LIMIT, offset }, signal: ac.signal });
      if (ac.signal.aborted) return;
      if (!d || !Array.isArray(d.patients) || !Number.isSafeInteger(d.total) || d.total < 0
          || d.limit !== LIMIT || d.offset !== offset || d.patients.length > LIMIT
          || d.patients.length !== Math.min(LIMIT, Math.max(0, d.total - offset))
          || new Set(d.patients.map((p) => p?.id)).size !== d.patients.length
          || typeof d.venue !== 'string'
          || d.patients.some((p) => typeof p?.id !== 'string' || !UUID.test(p.id) || typeof p.name !== 'string' || typeof p.code !== 'string')
          || (d.mr !== null && (typeof d.mr?.id !== 'string' || !UUID.test(d.mr.id) || typeof d.mr.name !== 'string'))) {
        throw new Error('Booking options returned an invalid response. Retry.');
      }
      setOptions((o) => {
        const base = offset ? o.patients : [];
        const seen = new Set(base.map((p) => p.id));
        if (offset && (d.total !== o.total || d.patients.some((p) => seen.has(p.id)))) {
          return { ...o, loading: false, more: false, failure: 'changed',
            error: 'Patient assignments changed. Retry booking options from the start.' };
        }
        return { loading: false, error: '', failure: '', verified: true, hasData: true, more: false,
          patients: [...base, ...d.patients], total: d.total, mr: d.mr, venue: d.venue,
          guidance: Array.isArray(d.guidance) ? d.guidance.filter((g) => typeof g === 'string').slice(0, 10) : [] };
      });
    } catch (e) {
      if (ac.signal.aborted) return;
      setOptions((o) => ({ ...o, loading: false, more: false, failure: scheduleReadFailure(e),
        error: e?.message || 'Booking options could not be loaded. Retry.' }));
    } finally {
      if (ctrl.current === ac) ctrl.current = null;
    }
  }, []);
  useEffect(() => {
    if (enabled) void load(0);
    return () => ctrl.current?.abort();
  }, [enabled, load]);
  return [options, load];
}
