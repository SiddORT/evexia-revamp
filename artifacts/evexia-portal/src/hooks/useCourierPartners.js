import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import * as service from '../services/serverCouriers.js';
import { getSession, reportingIdentityGuard, subscribeSession } from '../auth/adminSession.js';
import { canReadResource } from '../auth/capabilities.js';

const EMPTY = { items: [], total: 0, filtered: 0 };

export default function useCourierPartners(query, status, page, pageSize) {
  const session = useSyncExternalStore(subscribeSession, getSession, getSession);
  const readable = session.status === 'authenticated' && canReadResource(session.user, 'courier');
  const [snapshot, setSnapshot] = useState({ session: null, data: EMPTY, error: '', loading: true });
  const [feedback, setFeedback] = useState(null);
  const [revision, refresh] = useState(0);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const mounted = useRef(false);
  const attempts = useRef(0);
  const retry = useCallback(() => refresh((value) => value + 1), []);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  // A successful read resets this budget. A persistent 401/403 can itself
  // trigger verification, so allow only one automatic recovery read before
  // requiring an explicit retry (or a change to the requested directory).
  useEffect(() => { attempts.current = 0; }, [query, status, page, pageSize, revision]);
  useEffect(() => {
    if (!readable) {
      setSnapshot({ session, data: EMPTY, loading: false, error: session.status === 'authenticated' ? 'Courier partner read access is not granted. Check saved access before retrying.' : '' });
      return;
    }
    if (attempts.current >= 2) {
      setSnapshot({ session, data: EMPTY, loading: false, error: 'Courier records could not be confirmed after session verification. Try again to reload records; if this continues, ask an administrator to check saved access.' });
      return;
    }
    const controller = new AbortController();
    // Invalidate synchronously, even if React batches renewing -> authenticated.
    // Retained editor drafts belong to the boundary, not to this read cache.
    const unsubscribe = subscribeSession(() => controller.abort());
    const current = () => !controller.signal.aborted && getSession() === session;
    setSnapshot({ session, data: EMPTY, error: '', loading: true });
    const timer = setTimeout(() => {
      if (!current()) return;
      attempts.current += 1;
      service.listCouriers({ query, status, limit: pageSize, offset: (page - 1) * pageSize }, controller.signal)
        .then((result) => {
          if (current()) {
            attempts.current = 0;
            setSnapshot({ session, data: result, error: '', loading: false });
          }
        })
        .catch((cause) => {
          if (current()) setSnapshot({ session, data: EMPTY, error: cause.message || 'Courier partners could not be loaded. Please retry.', loading: false });
        });
    }, 200);
    return () => { unsubscribe(); clearTimeout(timer); controller.abort(); };
  }, [query, status, page, pageSize, revision, session, readable]);
  useEffect(() => {
    const listener = () => { if (document.visibilityState === 'visible') retry(); };
    window.addEventListener('focus', listener);
    return () => window.removeEventListener('focus', listener);
  }, [retry]);
  async function apply(work, message) {
    if (busy.current) return { success: false, error: 'A save is already pending.' };
    const active = getSession();
    if (active.status !== 'authenticated' || !canReadResource(active.user, 'courier')) {
      return { success: false, error: 'Courier access must be verified before saving. Your draft is preserved.' };
    }
    const guard = reportingIdentityGuard();
    busy.current = true;
    setPending(true);
    try {
      await work();
      guard();
      if (!mounted.current) return { success: false, ambiguous: true, error: 'The page was closed before the save could be confirmed. Inspect shared records before retrying.' };
      setFeedback({ session: getSession(), message });
      retry();
      return { success: true };
    } catch (cause) {
      return { success: false, error: cause.message, code: cause.code, ambiguous: cause.ambiguous || cause.status === 401 };
    } finally { busy.current = false; if (mounted.current) setPending(false); }
  }
  // Never render the previous authorization snapshot while waiting for effects.
  const current = readable && snapshot.session === session;
  const data = current ? snapshot.data : EMPTY;
  return {
    records: data.items, total: data.total, filtered: data.filtered,
    loading: readable && (!current || snapshot.loading), pending,
    error: snapshot.session === session ? snapshot.error : '',
    feedback: readable && feedback?.session === session ? feedback.message : '', retry,
    clearFeedback: () => setFeedback(null),
    add: (values) => apply(() => service.createCourier(values), 'Courier partner added to shared records.'),
    edit: (record, values) => apply(() => service.editCourier(record, values), 'Courier partner updated.'),
    remove: (record) => apply(() => service.deleteCourier(record), 'Courier partner deleted. Server deletion history retained.'),
    changeStatus: (record, status) => apply(() => service.statusCourier(record, status), 'Courier partner status updated.'),
  };
}
