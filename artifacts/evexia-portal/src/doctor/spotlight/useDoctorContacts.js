import { useEffect, useState } from 'react';
import { doctorProfileRequest } from '../../auth/adminSession.js';

/** Authoritative, read-only owning Doctor Master contacts; no account fallback. */
export default function useDoctorContacts() {
  const [state, setState] = useState({ data: null, error: '', attempt: 0 });
  useEffect(() => {
    const controller = new AbortController();
    setState((s) => ({ ...s, data: null, error: '' }));
    doctorProfileRequest({ signal: controller.signal }).then((profile) => {
      if (!controller.signal.aborted) setState((s) => ({ ...s, data: {
        layoutVersion: 'spotlight-layout-v2', doctorName: profile.name || '',
        doctorEmail: profile.email || '', doctorPhone: profile.phone || '', doctorWebsite: profile.website || '',
      } }));
    }).catch((error) => {
      if (!controller.signal.aborted) setState((s) => ({ ...s, error: error?.message || 'Doctor Master contacts could not be loaded. Retry before saving a design.' }));
    });
    return () => controller.abort();
  }, [state.attempt]);
  return { ...state, retry: () => setState((s) => ({ ...s, attempt: s.attempt + 1 })) };
}
