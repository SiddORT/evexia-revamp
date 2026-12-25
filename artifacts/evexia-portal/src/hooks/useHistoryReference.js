import { useEffect, useState } from 'react';
import { historyReferenceRequest } from '../auth/adminSession.js';

export default function useHistoryReference(kind, id) {
  const [state, setState] = useState({ record: null, error: '', loading: true });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({ record: null, error: '', loading: true });
    historyReferenceRequest(kind, id, { signal: controller.signal })
      .then((record) => { if (!controller.signal.aborted) setState({ record, error: '', loading: false }); })
      .catch((cause) => { if (!controller.signal.aborted) setState({ record: null, error: cause.message, loading: false }); });
    return () => controller.abort();
  }, [kind, id, revision]);
  return { ...state, retry: () => setRevision((value) => value + 1) };
}
