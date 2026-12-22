import { useEffect, useState } from 'react';
import { CalendarX2, CheckCircle2, Loader2, Plus, RotateCcw, X, XCircle } from 'lucide-react';
import SearchableControl from '../../components/admin/SearchableControl.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import useRemoteChoices from '../spotlight/useRemoteChoices.js';
import { errorText } from '../spotlight/spotlightApi.js';
import DoctorFilterBar from '../DoctorFilterBar.jsx';
import AddFollowUpModal from './AddFollowUpModal.jsx';
import {
  FOLLOWUP_MODES, FOLLOWUP_TYPES, FOLLOWUP_STATUSES, PAGE,
  listFollowUps, updateFollowUpStatus, searchFollowUpPatients, canMarkMissed,
} from './followupsApi.js';
import '../spotlight/spotlight.css';
import './followups.css';

export default function FollowUps({ authorized }) {
  const fmt = useAdminDateFormatters();
  const [patient, setPatient] = useState(null);
  const [mode, setMode] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const [modalOpen, setModalOpen] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const patients = useRemoteChoices(searchFollowUpPatients, (e) => errorText(e, 'Patients unavailable.'));

  useEffect(() => {
    if (!authorized) return undefined;
    const ctrl = new AbortController();
    setState({ loading: true, data: null, error: '' });
    listFollowUps(
      { patientId: patient?.id, mode: mode || undefined, type: type || undefined, status: status || undefined, offset },
      ctrl.signal,
    ).then((data) => {
      if (ctrl.signal.aborted) return;
      if (!data.items.length && offset > 0) {
        setOffset(Math.max(0, Math.ceil(data.total / PAGE) - 1) * PAGE);
        return;
      }
      setState({ loading: false, data, error: '' });
    }).catch((err) => {
      if (!ctrl.signal.aborted && err?.name !== 'AbortError') {
        setState({ loading: false, data: null, error: errorText(err, 'Follow-ups could not be loaded.') });
      }
    });
    return () => ctrl.abort();
  }, [authorized, patient?.id, mode, type, status, offset, attempt]);

  function handleSelectPatient(id) {
    const next = patients.items.find((entry) => entry.id === id) || null;
    if (!next) return;
    setPatient(next);
    setOffset(0);
  }

  function clearFilters() {
    setPatient(null);
    setMode('');
    setType('');
    setStatus('');
    setOffset(0);
  }

  async function changeStatus(entry, nextStatus) {
    if (busyId) return;
    setBusyId(entry.id);
    setFeedback(null);
    try {
      const updated = await updateFollowUpStatus(entry.id, nextStatus);
      setState((prev) => {
        if (!prev.data) return prev;
        return {
          ...prev,
          data: {
            ...prev.data,
            items: prev.data.items.map((item) => item.id === updated.id ? updated : item),
          },
        };
      });
      setFeedback({ kind: 'success', text: `Follow-up for ${entry.patient.name} marked ${nextStatus}.` });
      if (status && status !== nextStatus) {
        setAttempt((n) => n + 1);
      }
    } catch (err) {
      setFeedback({ kind: 'error', text: errorText(err, 'Follow-up status could not be updated.') });
    } finally {
      setBusyId(null);
    }
  }

  const { loading, data, error } = state;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const rowOffset = data?.offset ?? offset;
  const activeFilterCount = [patient, mode, type, status].filter(Boolean).length;
  const hasFilters = activeFilterCount > 0;

  return (
    <div className="spot fup-page" data-testid="page-doctor-followups">
      <div className="admin-page-head spot-head">
        <div>
          <h1 tabIndex={-1}>Follow-ups</h1>
          <p className="admin-page-head__description">Follow-ups for your currently assigned patients. Missed is shown only when you mark it.</p>
        </div>
        <div className="admin-mr-head-actions mrw-actions">
          <button
            type="button"
            className="admin-button admin-button--secondary"
            disabled={loading || !authorized}
            onClick={() => setAttempt((n) => n + 1)}
            data-testid="button-refresh-followups"
          >
            <RotateCcw size={16} aria-hidden="true" /> Refresh
          </button>
          <button
            type="button"
            className="admin-button"
            disabled={!authorized}
            onClick={() => setModalOpen(true)}
            data-testid="button-add-followup"
          >
            <Plus size={18} aria-hidden="true" /> Add Follow-up
          </button>
        </div>
      </div>

      {feedback && (
        <p
          className={`admin-feedback admin-feedback--${feedback.kind === 'error' ? 'error' : 'success'}`}
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          data-testid="status-followups-feedback"
        >
          {feedback.text}
        </p>
      )}

      <section className="epi-card" aria-label="Saved follow-ups">
        <DoctorFilterBar
          id="followup-filters"
          activeCount={activeFilterCount}
          onClear={clearFilters}
          clearLabel="Clear"
          clearTestId="button-clear-followup-filters"
        >
          <div className="fup-filters">
            <div className="spot-field">
              <label htmlFor="fup-filter-patient" className="spot-label">Patient</label>
              <SearchableControl
                id="fup-filter-patient"
                label="Patient filter"
                value={patient?.id || ''}
                selectedLabel={patient ? `${patient.name} · ${patient.code}` : 'All my Patients'}
                placeholder="All my Patients"
                choices={patients.items.map((entry) => ({ value: entry.id, label: `${entry.name} · ${entry.code}` }))}
                onChange={handleSelectPatient}
                onSearch={patients.search}
                loading={patients.loading}
                disabled={!authorized}
                feedback={patients.error || (patients.loading ? 'Searching…' : patients.cursor ? 'More patients available.' : !patients.items.length ? 'No patients found.' : '')}
                action={patients.error ? { label: 'Retry', run: patients.retry } : patients.cursor ? { label: 'Load more', run: patients.more, pending: patients.loading } : undefined}
                testId="select-followup-filter-patient"
              />
            </div>

            <div className="spot-field">
              <label htmlFor="fup-filter-mode" className="spot-label">Mode</label>
              <SearchableControl
                id="fup-filter-mode"
                label="Mode filter"
                value={mode}
                selectedLabel={mode || 'All modes'}
                placeholder="All modes"
                choices={[{ value: '', label: 'All modes' }, ...FOLLOWUP_MODES.map((m) => ({ value: m, label: m }))]}
                onChange={(v) => { setMode(v); setOffset(0); }}
                disabled={!authorized}
                minimumMenuWidth={160}
                testId="select-followup-filter-mode"
              />
            </div>

            <div className="spot-field">
              <label htmlFor="fup-filter-type" className="spot-label">Type</label>
              <SearchableControl
                id="fup-filter-type"
                label="Type filter"
                value={type}
                selectedLabel={type || 'All types'}
                placeholder="All types"
                choices={[{ value: '', label: 'All types' }, ...FOLLOWUP_TYPES.map((t) => ({ value: t, label: t }))]}
                onChange={(v) => { setType(v); setOffset(0); }}
                disabled={!authorized}
                minimumMenuWidth={160}
                testId="select-followup-filter-type"
              />
            </div>

            <div className="spot-field">
              <label htmlFor="fup-filter-status" className="spot-label">Status</label>
              <SearchableControl
                id="fup-filter-status"
                label="Status filter"
                value={status}
                selectedLabel={status || 'All statuses'}
                placeholder="All statuses"
                choices={[{ value: '', label: 'All statuses' }, ...FOLLOWUP_STATUSES.map((s) => ({ value: s, label: s }))]}
                onChange={(v) => { setStatus(v); setOffset(0); }}
                disabled={!authorized}
                minimumMenuWidth={160}
                testId="select-followup-filter-status"
              />
            </div>

            {hasFilters && (
              <button
                type="button"
                className="admin-button admin-button--secondary"
                onClick={clearFilters}
              >
                <X size={15} aria-hidden="true" /> Clear
              </button>
            )}
          </div>
        </DoctorFilterBar>

        {loading ? (
          <p className="epi-list-loading" role="status">Loading follow-ups…</p>
        ) : error ? (
          <div className="epi-empty" role="alert">
            <strong>Follow-ups unavailable</strong>
            <span>{error}</span>
            <button type="button" className="admin-button admin-button--secondary" onClick={() => setAttempt((n) => n + 1)}>
              Retry follow-ups
            </button>
          </div>
        ) : !total ? (
          <div className="epi-empty" data-testid="text-followups-empty">
            <strong>No follow-ups found</strong>
            <span>{hasFilters ? 'No follow-ups match your selected filters.' : 'Use Add Follow-up to schedule a follow-up for an assigned patient.'}</span>
          </div>
        ) : (
          <div className="spot-table-wrap" role="region" aria-label="Follow-ups table" tabIndex={0}>
            <table className="spot-table fup-table">
              <thead>
                <tr>
                  <th scope="col" className="fup-col-sr">Sr No.</th>
                  <th scope="col" className="fup-col-patient">Patient</th>
                  <th scope="col" className="fup-col-when">Date &amp; Time</th>
                  <th scope="col" className="fup-col-mode">Mode</th>
                  <th scope="col" className="fup-col-type">Type</th>
                  <th scope="col" className="fup-col-dosage">Dosage</th>
                  <th scope="col" className="fup-col-notes">Notes</th>
                  <th scope="col" className="fup-col-status">Status</th>
                  <th scope="col" className="fup-col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((entry, index) => (
                  <tr key={entry.id} data-testid={`row-followup-${entry.id}`}>
                    <td className="fup-col-sr">{rowOffset + index + 1}</td>
                    <td className="fup-col-patient">
                      <strong>{entry.patient.name}</strong>
                      <div className="fup-patient-meta">
                        <span className="epi-patient-code">{entry.patient.code}</span>
                        {entry.patient.isItPatient && <span className="fup-it-tag">IT</span>}
                      </div>
                    </td>
                    <td className="fup-col-when">
                      <span>{fmt.date(entry.date)}</span>
                      <span className="fup-time">{entry.time}</span>
                    </td>
                    <td className="fup-col-mode">{entry.mode}</td>
                    <td className="fup-col-type">{entry.type}</td>
                    <td className="fup-col-dosage">{entry.dosage || '—'}</td>
                    <td className="spot-table__text fup-col-notes">{entry.notes || '—'}</td>
                    <td className="fup-col-status">
                      <span className="fup-status-pill" data-status={entry.status} data-testid={`status-followup-${entry.id}`}>
                        {entry.status}
                      </span>
                    </td>
                    <td className="fup-col-actions">
                      <div className="fup-row-actions">
                        {entry.status !== 'Completed' && (
                          <button
                            type="button"
                            className="admin-button admin-button--secondary drw-icon-btn drw-icon-btn--success"
                            disabled={busyId === entry.id}
                            title="Mark completed"
                            aria-label={`Mark follow-up for ${entry.patient.name} completed`}
                            onClick={() => void changeStatus(entry, 'Completed')}
                            data-testid={`button-complete-followup-${entry.id}`}
                          >
                            {busyId === entry.id
                              ? <Loader2 size={16} className="drw-spin" aria-hidden="true" />
                              : <CheckCircle2 size={16} aria-hidden="true" />}
                          </button>
                        )}
                        {entry.status !== 'Cancelled' && (
                          <button
                            type="button"
                            className="admin-button admin-button--secondary drw-icon-btn drw-icon-btn--danger"
                            disabled={busyId === entry.id}
                            title="Cancel follow-up"
                            aria-label={`Cancel follow-up for ${entry.patient.name}`}
                            onClick={() => void changeStatus(entry, 'Cancelled')}
                            data-testid={`button-cancel-followup-${entry.id}`}
                          >
                            <XCircle size={16} aria-hidden="true" />
                          </button>
                        )}
                        {canMarkMissed(entry) && (
                          <button
                            type="button"
                            className="admin-button admin-button--secondary drw-icon-btn"
                            disabled={busyId === entry.id}
                            title="Mark missed"
                            aria-label={`Mark follow-up for ${entry.patient.name} missed`}
                            onClick={() => void changeStatus(entry, 'Missed')}
                            data-testid={`button-miss-followup-${entry.id}`}
                          >
                            <CalendarX2 size={16} aria-hidden="true" />
                          </button>
                        )}
                        {entry.status !== 'Scheduled' && (
                          <button
                            type="button"
                            className="admin-button admin-button--secondary drw-icon-btn"
                            disabled={busyId === entry.id}
                            title="Reopen as scheduled"
                            aria-label={`Reopen follow-up for ${entry.patient.name}`}
                            onClick={() => void changeStatus(entry, 'Scheduled')}
                            data-testid={`button-reschedule-followup-${entry.id}`}
                          >
                            <RotateCcw size={16} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && total > 0 && (
          <nav className="spot-pager" aria-label="Follow-up pages">
            <button
              type="button"
              className="admin-button admin-button--secondary"
              disabled={offset === 0}
              onClick={() => setOffset((n) => Math.max(0, n - PAGE))}
              data-testid="button-followups-prev"
            >
              Previous
            </button>
            <span className="epi-pager-meta" role="status" data-testid="text-followups-page">
              Page {Math.floor(offset / PAGE) + 1} / {pages} · {total} follow-ups
            </span>
            <button
              type="button"
              className="admin-button admin-button--secondary"
              disabled={offset + PAGE >= total || offset + PAGE > 1000000}
              onClick={() => setOffset((n) => n + PAGE)}
              data-testid="button-followups-next"
            >
              Next
            </button>
          </nav>
        )}
      </section>

      {modalOpen && (
        <AddFollowUpModal
          onClose={() => setModalOpen(false)}
          onSaved={(record) => {
            setModalOpen(false);
            setFeedback({ kind: 'success', text: `Follow-up scheduled for ${record.patient.name} on ${fmt.date(record.date)} at ${record.time}.` });
            setOffset(0);
            setAttempt((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}
