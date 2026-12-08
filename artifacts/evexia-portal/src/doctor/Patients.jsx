import { useEffect, useState } from 'react';
import { doctorPatientsRequest } from '../auth/adminSession.js';
import { Link } from 'wouter';
import { Plus, RefreshCw, Search, X } from 'lucide-react';
import StatusBadge from '../components/admin/StatusBadge.jsx';

const LIMIT = 25;
const GENDER = { male: 'Male', female: 'Female', other: 'Other', 'prefer not to say': 'Prefer not to say' };

export default function Patients({ saved = false }) {
  const [offset, setOffset] = useState(0);
  const [draftQuery, setDraftQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ status: 'loading', data: null, message: '' });

  useEffect(() => {
    const ctrl = new AbortController();
    setState({ status: 'loading', data: null, message: '' });
    doctorPatientsRequest({ limit: LIMIT, offset, query: activeQuery, signal: ctrl.signal })
      .then((data) => { if (!ctrl.signal.aborted) setState({ status: 'ready', data, message: '' }); })
      .catch((e) => {
        if (ctrl.signal.aborted || e?.name === 'AbortError') return;
        setState({ status: 'error', data: null, message: e?.message || 'Patients could not be loaded.' });
      });
    return () => ctrl.abort();
  }, [offset, activeQuery, attempt]);

  const data = state.data;
  const total = data?.total ?? 0;
  const items = data?.items ?? [];

  // If the current page became empty (e.g. records unassigned), step back safely.
  useEffect(() => {
    if (state.status === 'ready' && !items.length && offset > 0) {
      setOffset(Math.max(0, Math.ceil(total / LIMIT) - 1) * LIMIT);
    }
  }, [state.status, items.length, offset, total]);

  function handleSearch(e) {
    e.preventDefault();
    const next = draftQuery.trim();
    if (next === activeQuery && offset === 0) {
      setAttempt((n) => n + 1);
      return;
    }
    setOffset(0);
    setActiveQuery(next);
  }

  function handleClear() {
    setDraftQuery('');
    if (activeQuery || offset !== 0) {
      setOffset(0);
      setActiveQuery('');
    }
  }

  const from = items.length ? offset + 1 : 0;
  const to = offset + items.length;
  const hasSearch = activeQuery.length > 0;

  return <div className="drw-patients-page">
    <div className="admin-page-head">
      <div>
        <h1 tabIndex={-1}>Patient Master</h1>
        <p className="admin-page-head__description">Saved patients currently assigned to you.</p>
      </div>
      <div className="admin-mr-head-actions">
        <button type="button" className="admin-button admin-button--secondary" disabled={state.status === 'loading'} onClick={() => setAttempt((n) => n + 1)}>
          <RefreshCw size={16} aria-hidden="true" /> Refresh
        </button>
        <Link href="/doctor/patients/new" className="admin-button" data-testid="button-add-patient">
          <Plus size={16} aria-hidden="true" /> Add Patient
        </Link>
      </div>
    </div>
    {saved && <p className="admin-feedback admin-feedback--success" role="status">Patient added to the shared directory.</p>}
    <section className="admin-panel drw-patients" aria-labelledby="drw-patients-title" aria-busy={state.status === 'loading'}>
      <h2 id="drw-patients-title" className="sr-only" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>Assigned patients</h2>
      <form className="drw-toolbar" role="search" onSubmit={handleSearch}>
        <div className="drw-search">
          <Search size={16} className="drw-search__icon" aria-hidden="true" />
          <input
            id="drw-patient-search"
            type="search"
            maxLength={200}
            value={draftQuery}
            onChange={(e) => setDraftQuery(e.target.value)}
            placeholder="Search by patient name or code…"
            aria-label="Search assigned patients by name or code"
            data-testid="input-patient-search"
          />
        </div>
        <div className="drw-toolbar__actions">
          <button type="submit" className="admin-button" disabled={state.status === 'loading'} data-testid="button-search-patients">
            <Search size={15} aria-hidden="true" /> Search
          </button>
          {hasSearch && (
            <button type="button" className="admin-button admin-button--secondary" disabled={state.status === 'loading'} onClick={handleClear} data-testid="button-clear-patient-search">
              <X size={15} aria-hidden="true" /> Clear
            </button>
          )}
        </div>
      </form>
      {state.status === 'loading' && <div role="status" aria-label="Loading patients" className="drw-loading">
        {[72, 88, 64, 80, 70].map((w, i) => <div key={i} className="drw-skel" style={{ width: `${w}%` }} />)}
      </div>}
      {state.status === 'error' && <div className="mrw-empty drw-empty" role="alert">
        <strong>Patients could not be loaded.</strong><span>{state.message}</span>
        <button type="button" className="admin-button" onClick={() => setAttempt((n) => n + 1)} data-testid="button-retry-patients">Retry</button>
      </div>}
      {state.status === 'ready' && !items.length && total === 0 && !hasSearch && <div className="mrw-empty drw-empty" data-testid="text-patients-empty">
        <strong>No assigned patients</strong><span>Patients assigned to you will appear here. Use Add Patient to create a new record.</span>
      </div>}
      {state.status === 'ready' && !items.length && total === 0 && hasSearch && <div className="mrw-empty drw-empty" data-testid="text-patients-search-empty">
        <strong>No matching patients found</strong>
        <span>No assigned patients match “{activeQuery}”. Try a different name or patient code, or clear the search.</span>
        <button type="button" className="admin-button admin-button--secondary" onClick={handleClear} data-testid="button-clear-empty-search">Clear search</button>
      </div>}
      {state.status === 'ready' && !items.length && total > 0 && <p className="mrw-empty drw-empty" role="status">Assignments changed. Loading the available page…</p>}
      {state.status === 'ready' && items.length > 0 && <>
        <div className="mrw-scroll">
          <table className="admin-table drw-table">
            <thead>
              <tr>
                <th scope="col" className="drw-col-sr">Sr No.</th>
                <th scope="col" className="drw-col-code">Code</th>
                <th scope="col" className="drw-col-name">Name</th>
                <th scope="col" className="drw-col-gender">Gender</th>
                <th scope="col" className="drw-col-status">Status</th>
                <th scope="col" className="drw-col-action">View</th>
              </tr>
            </thead>
            <tbody>{items.map((p, index) => <tr key={p.id} data-testid={`row-patient-${p.id}`}>
              <td className="drw-col-sr"><span className="drw-label" aria-hidden="true">Sr No.</span><span className="drw-sr">{offset + index + 1}</span></td>
              <td className="drw-col-code"><span className="drw-label" aria-hidden="true">Code</span><span className="drw-code">{p.code}</span></td>
              <td className="drw-col-name"><span className="drw-label" aria-hidden="true">Name</span><span className="drw-name">{p.name}</span></td>
              <td className="drw-col-gender"><span className="drw-label" aria-hidden="true">Gender</span><span>{GENDER[p.gender] ?? p.gender}</span></td>
              <td className="drw-col-status"><span className="drw-label" aria-hidden="true">Status</span><StatusBadge status={p.status} kind="patient" id={p.id} /></td>
              <td className="drw-col-action"><span className="drw-label" aria-hidden="true">View</span><Link href={`/doctor/patients/${encodeURIComponent(p.id)}/360`} className="admin-button admin-button--secondary drw-view-btn" aria-label={`View 360 for ${p.name}`} data-testid={`link-patient-360-${p.id}`}>View 360</Link></td>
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
  </div>;
}
