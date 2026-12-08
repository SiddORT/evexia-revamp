import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { History, Plus, RotateCcw } from 'lucide-react';
import SearchableControl from '../../components/admin/SearchableControl.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import useRemoteChoices from '../spotlight/useRemoteChoices.js';
import DoctorFilterBar from '../DoctorFilterBar.jsx';
import EpisodeHistoryDrawer from './EpisodeHistoryDrawer.jsx';
import { listSavedEpisodes, searchEpisodePatients, PAGE } from './episodesApi.js';
import { episodeReadError } from './episodeErrors.js';
import '../spotlight/spotlight.css';
import './episodes.css';

export default function EpisodeList({ authorized, saved }) {
  const fmt = useAdminDateFormatters();
  const [patient, setPatient] = useState(null);
  const [history, setHistory] = useState(null);
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const showNewest = useRef(Boolean(saved));
  const patients = useRemoteChoices(searchEpisodePatients, episodeReadError);
  useEffect(() => {
    if (!authorized) return undefined;
    const ctrl = new AbortController();
    setState({ loading: true, data: null, error: '' });
    listSavedEpisodes({ patientId: patient?.id, offset }, ctrl.signal).then((data) => {
      if (ctrl.signal.aborted) return;
      if (showNewest.current) {
        showNewest.current = false;
        const last = Math.floor(Math.max(0, data.total - 1) / PAGE) * PAGE;
        if (last !== offset && last <= 1000000) { setOffset(last); return; }
      }
      if (!data.items.length && offset > 0) {
        setOffset(Math.max(0, Math.ceil(data.total / PAGE) - 1) * PAGE);
        return;
      }
      setState({ loading: false, data, error: '' });
    }).catch((error) => {
      if (!ctrl.signal.aborted) setState({ loading: false, data: null, error: episodeReadError(error) });
    });
    return () => ctrl.abort();
  }, [authorized, patient?.id, offset, attempt]);

  const changePatient = (id) => {
    const next = patients.items.find((entry) => entry.id === id);
    if (!next) return;
    setPatient(next); setOffset(0); setHistory(null);
  };
  const { loading, data, error } = state;
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const rowOffset = data?.offset ?? offset;
  return <div className="spot epi epi--list">
    <div className="admin-page-head spot-head">
      <div><h1 tabIndex={-1}>Episodes</h1><p className="admin-page-head__description">Your saved episodes for currently assigned Patients. Oldest saved first.</p></div>
      <div className="admin-mr-head-actions mrw-actions">
        <button type="button" className="admin-button admin-button--secondary" disabled={loading || !authorized}
          onClick={() => { setHistory(null); setAttempt((n) => n + 1); }}><RotateCcw size={16} aria-hidden="true" /> Refresh</button>
        <Link href="/doctor/episodes/new" className="admin-button" data-testid="button-new-episode"><Plus size={18} aria-hidden="true" /> New episode</Link>
      </div>
    </div>
    {saved && <p className="spot-notice" role="status">Episode saved {fmt.timestamp(saved.createdAt)}. Saved results are loaded below.</p>}
    <section className="epi-card" aria-label="Saved episodes">
      <DoctorFilterBar
        id="episode-filters"
        activeCount={patient ? 1 : 0}
        onClear={() => { setPatient(null); setOffset(0); setHistory(null); }}
        clearLabel="Clear filter"
      >
        <div className="epi-list-filter">
          <div className="spot-field">
            <label htmlFor="epi-filter-patient" className="spot-label">Patient filter</label>
            <SearchableControl id="epi-filter-patient" label="Patient filter" value={patient?.id || ''}
              selectedLabel={patient ? `${patient.name} · ${patient.code}` : 'All my Patients'} placeholder="All my Patients"
              choices={patients.items.map((entry) => ({ value: entry.id, label: `${entry.name} · ${entry.code}` }))}
              onChange={changePatient} onSearch={patients.search} loading={patients.loading} disabled={!authorized}
              feedback={patients.error || (patients.loading ? 'Searching…' : patients.capped ? 'First 100 Patients shown. Refine search.' : patients.cursor ? 'More Patients available.' : !patients.items.length ? 'No Patients found.' : '')}
              action={patients.error ? { label: 'Retry', run: patients.retry } : patients.cursor ? { label: 'Load more', run: patients.more, pending: patients.loading } : undefined} />
          </div>
          {patient && <button type="button" className="admin-button admin-button--secondary" onClick={() => { setPatient(null); setOffset(0); setHistory(null); }}>Clear filter</button>}
        </div>
      </DoctorFilterBar>
      {loading ? <p className="epi-list-loading" role="status">Loading saved episodes…</p>
        : error ? <div className="epi-empty" role="alert"><strong>Episodes unavailable</strong><span>{error}</span>
          <button type="button" className="admin-button admin-button--secondary" onClick={() => setAttempt((n) => n + 1)}>Retry episodes</button></div>
          : !total ? <div className="epi-empty"><strong>No saved episodes</strong><span>{patient ? 'No episodes for this Patient.' : 'No episodes available for your current Patient assignments.'}</span></div>
            : <div className="spot-table-wrap" role="region" aria-label="Saved episodes table" tabIndex={0}>
              <table className="spot-table epi-list-table"><thead><tr>
                <th scope="col" className="epi-col-sr">Sr No.</th>
                <th scope="col" className="epi-col-patient">Patient</th>
                <th scope="col" className="epi-col-date">Episode date</th>
                <th scope="col" className="epi-col-severity">Severity</th>
                <th scope="col" className="epi-col-symptoms">Symptoms</th>
                <th scope="col" className="epi-col-action">Actions</th>
              </tr></thead><tbody>{data.items.map((entry, index) => <tr key={entry.id} data-testid={`row-saved-episode-${entry.id}`}>
                <td className="epi-col-sr">{rowOffset + index + 1}</td>
                <td className="epi-col-patient"><strong>{entry.patient.name}</strong><span className="epi-patient-code">{entry.patient.code}</span></td>
                <td className="epi-col-date">{fmt.date(entry.date)}</td>
                <td className="epi-col-severity"><span className="epi-sev-pill" data-severity={entry.severity}>{entry.severity}</span></td>
                <td className="spot-table__text epi-col-symptoms">{entry.symptoms.map((symptom) => symptom.name).join(', ')}</td>
                <td className="epi-col-action">
                  <div className="epi-row-actions">
                    <button
                      type="button"
                      className="admin-button admin-button--secondary epi-icon-btn"
                      title="View history"
                      aria-label={`View history for ${entry.patient.name}`}
                      onClick={(event) => setHistory({ patient: entry.patient, trigger: event.currentTarget })}
                    >
                      <History size={16} aria-hidden="true" />
                    </button>
                  </div>
                </td>
              </tr>)}</tbody></table>
            </div>}
      {data && total > 0 && <nav className="spot-pager" aria-label="Episode pages">
        <button type="button" className="admin-button admin-button--secondary" disabled={offset === 0} onClick={() => { setHistory(null); setOffset((n) => n - PAGE); }}>Previous</button>
        <span className="epi-pager-meta" role="status">Page {Math.floor(offset / PAGE) + 1} / {pages} · {total} episodes</span>
        <button type="button" className="admin-button admin-button--secondary" disabled={offset + PAGE >= total || offset + PAGE > 1000000}
          onClick={() => { setHistory(null); setOffset((n) => n + PAGE); }}>Next</button>
      </nav>}
    </section>
    {history && <EpisodeHistoryDrawer patient={history.patient} returnFocusTo={history.trigger} onClose={() => setHistory(null)} />}
  </div>;
}
