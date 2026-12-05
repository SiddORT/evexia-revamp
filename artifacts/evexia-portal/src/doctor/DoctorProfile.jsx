import { useEffect, useState } from 'react';
import { IdCard, RotateCw } from 'lucide-react';
import { doctorProfileRequest, SessionError } from '../auth/adminSession.js';
import './doctorSettings.css';

function Value({ v, testid }) {
  return v ? <dd data-testid={testid}>{v}</dd> : <dd className="dst-empty" data-testid={testid}>Not provided</dd>;
}

function SavedProfile({ authorized, identityKey }) {
  const [state, setState] = useState({ status: 'loading', data: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setState({ status: 'loading', data: null, identityKey });
    if (!authorized) return undefined;
    const ctrl = new AbortController();
    doctorProfileRequest({ signal: ctrl.signal })
      .then((data) => { if (!ctrl.signal.aborted) setState({ status: 'ready', data, identityKey }); })
      .catch((error) => {
        if (!ctrl.signal.aborted) setState({
          status: 'error', data: null, identityKey,
          message: error instanceof SessionError ? error.message
            : 'Your saved profile and patient count could not be verified. Please retry.',
        });
      });
    return () => ctrl.abort();
  }, [authorized, identityKey, attempt]);

  if (!authorized || state.identityKey !== identityKey || state.status === 'loading') return <div className="dst-profile" role="status" aria-label="Loading Doctor profile">
    {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="dst-skel-row"><span className="drw-skel" /><span className="drw-skel" /></div>)}
  </div>;
  if (state.status === 'error') return <div className="dst-error" role="alert">
    <p>{state.message}</p>
    <button type="button" className="admin-button admin-button--secondary" onClick={() => setAttempt((n) => n + 1)} data-testid="button-retry-profile"><RotateCw size={15} aria-hidden="true" /> Retry</button>
  </div>;
  const p = state.data;
  const mr = p.associatedMr ? [p.associatedMr.name, p.associatedMr.number].filter(Boolean).join(' · ') : null;
  return <dl className="dst-profile">
    <div><dt>Name</dt><Value v={p.name} testid="text-profile-name" /></div>
    <div><dt>Email</dt><Value v={p.email} testid="text-profile-email" /></div>
    <div><dt>Phone</dt><Value v={p.phone} testid="text-profile-phone" /></div>
    <div><dt>Website</dt><Value v={p.website} testid="text-profile-website" /></div>
    <div><dt>Associated MR</dt><Value v={mr} testid="text-profile-mr" /></div>
    <div className="dst-profile__count"><dt>Assigned patients</dt><dd data-testid="text-profile-patient-count">
      <strong>{p.patientCount.toLocaleString()}</strong>
      <small>Active and inactive patients assigned to you</small></dd></div>
  </dl>;
}

export default function DoctorProfile({ authorized, identityKey }) {
  return <div className="dst" data-testid="page-doctor-profile">
    <div className="mrw-head"><div><h1 tabIndex={-1}>Profile</h1></div></div>
    <section className="dst-card" aria-labelledby="dst-profile" data-testid="card-doctor-profile">
      <header className="dst-card__head">
        <span className="dst-card__icon" aria-hidden="true"><IdCard size={20} /></span>
        <div><h2 id="dst-profile">Doctor Profile</h2>
          <p>Your saved directory details. Read-only — contact your administrator to change them.</p></div>
      </header>
      <div className="dst-card__body"><SavedProfile authorized={authorized} identityKey={identityKey} /></div>
    </section>
  </div>;
}
