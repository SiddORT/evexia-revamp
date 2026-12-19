import { useEffect, useId, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { reportingIdentityGuard } from '../../auth/adminSession.js';
import InfoDisclosure from '../admin/InfoDisclosure.jsx';
import './effectiveDoctorDays.css';

/** Current directory policy, not the immutable person snapshot on an old order. */
export default function EffectiveDoctorDays({ doctorId, request, compact = false, children }) {
  const infoId = useId();
  const [result, setResult] = useState(null), [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!doctorId) return undefined;
    const controller = new AbortController(), guard = reportingIdentityGuard();
    setResult(null);
    request('/references/doctors', { params: { selected: doctorId, limit: 1 }, signal: controller.signal })
      .then((data) => {
        guard();
        const doctor = data?.items?.find((item) => item.id === doctorId);
        if (!doctor || !Number.isInteger(doctor.doctorDaysLimit)) throw new Error('The current assigned MR setting is unavailable.');
        if (!controller.signal.aborted) setResult({ doctorId, days: doctor.doctorDaysLimit });
      }).catch((error) => { if (!controller.signal.aborted) setResult({ doctorId, error: error.message }); });
    return () => controller.abort();
  }, [doctorId, request, revision]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setRevision((n) => n + 1); };
    const timer = window.setInterval(refresh, 45000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  const current = result?.doctorId === doctorId ? result : null;
  // Kits entry opts in; other order families retain their existing presentation.
  if (typeof children === 'function') {
    const feedback = !doctorId ? <p>Choose a Doctor to see the inherited Doctor Days Limit.</p>
      : !current ? <p>Loading the current inherited Doctor Days Limit…</p>
        : current.error ? <p role="alert">{current.error} No unrestricted value is assumed.</p> : null;
    const explanation = <>
      {current && !current.error
        ? <p>Effective Doctor Days Limit: <strong>{current.days} days</strong>{current.days === 0 ? ' · disabled' : ' · prior positive unpaid balances block a new order when this age is reached'}. Inherited from the Doctor’s currently assigned MR, not an independently editable Doctor value.</p>
        : feedback}
      {(!current || current.error) && <p>Prior positive unpaid balances block a new order when this age is reached. Zero disables this restriction. Inherited from the Doctor’s currently assigned MR, not an independently editable Doctor value.</p>}
      {current && !current.error && current.days === 0 && <p>Zero disables this restriction: prior positive unpaid balances block a new order when a positive limit age is reached.</p>}
      {current && !current.error && current.days !== 0 && <p>Zero disables this restriction.</p>}
    </>;
    return children({
      controls: <InfoDisclosure id={infoId} title="Doctor Days Limit" text={explanation}>
        <button type="button" className="kits-entry__limit-refresh" aria-label="Refresh Doctor limit" title="Refresh Doctor limit"
          disabled={!doctorId} onClick={() => setRevision((n) => n + 1)}>
          <RefreshCw size={14} aria-hidden="true" />
        </button>
      </InfoDisclosure>,
      feedback: feedback && <div className="kits-entry__limit-feedback" aria-live="polite">{feedback}</div>,
    });
  }
  if (compact) {
    return <div className="effective-doctor-days--compact" aria-live="polite" data-testid="status-doctor-days-limit">
      {!doctorId ? <span className="effective-doctor-days__text">Doctor limit: select a doctor</span>
        : !current ? <span className="effective-doctor-days__text">Doctor limit: Loading…</span>
          : current.error ? <span className="effective-doctor-days__text effective-doctor-days__text--error" role="alert">Doctor limit: {current.error}</span>
            : <span className="effective-doctor-days__text">Doctor limit: <strong>{current.days === 0 ? '0 days (disabled)' : `${current.days} ${current.days === 1 ? 'day' : 'days'}`}</strong></span>}
      <button type="button" className="effective-doctor-days__refresh" aria-label="Refresh Doctor limit" title="Refresh Doctor limit"
        disabled={!doctorId} onClick={() => setRevision((n) => n + 1)} data-testid="button-refresh-doctor-limit">
        <RefreshCw size={14} aria-hidden="true" />
      </button>
    </div>;
  }
  return <div className="mrw-notice" aria-live="polite">
    {!doctorId ? <p>Choose a Doctor to see the inherited Doctor Days Limit.</p> : !current ? <p>Loading the current inherited Doctor Days Limit…</p>
      : current.error ? <p role="alert">{current.error} No unrestricted value is assumed.</p>
        : <p>Effective Doctor Days Limit: <strong>{current.days} days</strong>{current.days === 0 ? ' · disabled' : ' · prior positive unpaid balances block a new order when this age is reached'}. Inherited from the Doctor’s currently assigned MR, not an independently editable Doctor value.</p>}
    {doctorId && <button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((n) => n + 1)}>Refresh Doctor limit</button>}
  </div>;
}
