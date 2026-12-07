import { useEffect, useState } from 'react';
import { doctorPatientsRequest } from '../auth/adminSession.js';
import { Link } from 'wouter';
import { Plus, RefreshCw } from 'lucide-react';
import StatusBadge from '../components/admin/StatusBadge.jsx';

const LIMIT = 25;
const GENDER = { male: 'Male', female: 'Female', other: 'Other', 'prefer not to say': 'Prefer not to say' };

export default function Patients({ saved = false }) {
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ status: 'loading', data: null, message: '' });
  useEffect(() => {
    const ctrl = new AbortController();
    setState({ status: 'loading', data: null, message: '' });
    doctorPatientsRequest({ limit: LIMIT, offset, signal: ctrl.signal })
      .then((data) => { if (!ctrl.signal.aborted) setState({ status: 'ready', data, message: '' }); })
      .catch((e) => {
        if (ctrl.signal.aborted || e?.name === 'AbortError') return;
        setState({ status: 'error', data: null, message: e?.message || 'Patients could not be loaded.' });
      });
    return () => ctrl.abort();
  }, [offset, attempt]);
  const data = state.data;
  const total = data?.total ?? 0;
  const items = data?.items ?? [];
  // If the current page became empty (e.g. records unassigned), step back safely.
  useEffect(() => {
    if (state.status === 'ready' && !items.length && offset > 0) {
      setOffset(Math.max(0, Math.ceil(total / LIMIT) - 1) * LIMIT);
    }
  }, [state.status, items.length, offset, total]);
  const from = items.length ? offset + 1 : 0;
  const to = offset + items.length;
  return <>
    <div className="admin-page-head"><div><h1 tabIndex={-1}>Patient Master</h1>
      <p className="admin-page-head__description">Saved patients currently assigned to you.</p></div>
      <div className="admin-mr-head-actions">
        <button type="button" className="admin-button admin-button--secondary" disabled={state.status === 'loading'} onClick={() => setAttempt((n) => n + 1)}><RefreshCw size={16} aria-hidden="true" /> Refresh</button>
        <Link href="/doctor/patients/new" className="admin-button" data-testid="button-add-patient"><Plus size={16} aria-hidden="true" /> Add Patient</Link>
      </div></div>
    {saved && <p className="admin-feedback admin-feedback--success" role="status">Patient added to the shared directory.</p>}
    <section className="admin-panel drw-patients" aria-labelledby="drw-patients-title" aria-busy={state.status === 'loading'}>
      <h2 id="drw-patients-title" className="sr-only" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>Assigned patients</h2>
      {state.status === 'loading' && <div role="status" aria-label="Loading patients" style={{ padding: 20, display: 'grid', gap: 14 }}>
        {[72, 88, 64, 80, 70].map((w, i) => <div key={i} className="drw-skel" style={{ width: `${w}%` }} />)}
      </div>}
      {state.status === 'error' && <div className="mrw-empty" role="alert">
        <strong>Patients could not be loaded.</strong><span>{state.message}</span>
        <button type="button" className="admin-button" onClick={() => setAttempt((n) => n + 1)} data-testid="button-retry-patients">Retry</button>
      </div>}
      {state.status === 'ready' && !items.length && total === 0 && <div className="mrw-empty" data-testid="text-patients-empty">
        <strong>No assigned patients</strong><span>Patients assigned to you will appear here. Use Add Patient to create a new record.</span>
      </div>}
      {state.status === 'ready' && !items.length && total > 0 && <p className="mrw-empty" role="status">Assignments changed. Loading the available page…</p>}
      {state.status === 'ready' && items.length > 0 && <>
        <div className="mrw-scroll">
          <table className="admin-table drw-table">
            <thead><tr><th scope="col">Code</th><th scope="col">Name</th><th scope="col">Gender</th><th scope="col">Status</th><th scope="col">View</th></tr></thead>
            <tbody>{items.map((p) => <tr key={p.id} data-testid={`row-patient-${p.id}`}>
              <td><span className="drw-label" aria-hidden="true">Code</span><span className="drw-code">{p.code}</span></td>
              <td><span className="drw-label" aria-hidden="true">Name</span><span>{p.name}</span></td>
              <td><span className="drw-label" aria-hidden="true">Gender</span><span>{GENDER[p.gender] ?? p.gender}</span></td>
              <td><span className="drw-label" aria-hidden="true">Status</span><StatusBadge status={p.status} kind="patient" id={p.id} /></td>
              <td><span className="drw-label" aria-hidden="true">View</span><Link href={`/doctor/patients/${encodeURIComponent(p.id)}/360`} className="admin-button admin-button--secondary" aria-label={`View 360 for ${p.name}`} data-testid={`link-patient-360-${p.id}`}>View 360</Link></td>
            </tr>)}</tbody>
          </table>
        </div>
        <nav className="drw-pager" aria-label="Patients pages">
          <span aria-live="polite" data-testid="text-patients-range">{from}–{to} of {total}</span>
          <div className="mrw-actions">
            <button type="button" className="admin-button admin-button--secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - LIMIT))} data-testid="button-patients-prev">Previous</button>
            <button type="button" className="admin-button admin-button--secondary" disabled={to >= total || offset + LIMIT > 1000000} onClick={() => setOffset(offset + LIMIT)} data-testid="button-patients-next">Next</button>
          </div>
        </nav>
      </>}
    </section>
  </>;
}
