import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { CalendarPlus, RotateCcw } from 'lucide-react';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { usePlatformConfirm } from '../../components/PlatformConfirmation.jsx';
import { StatusPill } from '../../components/scheduling/SavedScheduleDetails.jsx';
import { istTime } from '../../components/scheduling/schedulingUtils.js';
import { errorText } from '../spotlight/spotlightApi.js';
import { canMarkMissed, updateFollowUpStatus } from '../followups/followupsApi.js';
import { getMyDay, getMyDaySection, markNotResponding } from './myDayApi.js';
import EngagementDialog from './EngagementDialog.jsx';
import '../../components/scheduling/scheduling.css';
import '../spotlight/spotlight.css';
import '../followups/followups.css';
import './myday.css';

const GROUPS = [
  ['Today and upcoming', [
    ['visits', "Today's physical-checkup visits", 'No physical-checkup visits saved for today.'],
    ['allergy', "Today's allergy tests", 'No allergy tests scheduled for today.'],
    ['upcoming', 'Upcoming follow-ups', 'No upcoming Scheduled follow-ups.'],
  ]],
  ['Needs attention', [
    ['missed', 'Missed follow-ups', 'No follow-ups are marked Missed.'],
    ['overdue', 'Overdue follow-ups', 'No Scheduled follow-ups are past their saved date.'],
  ]],
  ['Dose dates', [
    ['doseDue', 'Dose due', 'No recorded next-dose date is due today or earlier.'],
    ['doseUpcoming', 'Upcoming dose dates', 'No later next-dose dates are recorded.'],
  ]],
  ['Patient response', [
    ['dropOff', 'Drop-off risk (over 28 days)', 'No recorded response date is older than 28 days.'],
    ['unrecorded', 'Response date not recorded', 'Every assigned patient has a recorded response date.'],
  ]],
];

const dayNumber = (value) => Date.parse(`${value}T00:00:00Z`) / 86400000;

function PatientName({ id, name, code }) {
  return <div className="myd-row__who">
    <Link href={`/doctor/patients/${id}/360`}>{name}</Link>
    <span className="epi-patient-code">{code}</span>
  </div>;
}

export default function MyDay({ authorized }) {
  const fmt = useAdminDateFormatters();
  const confirm = usePlatformConfirm();
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const [attempt, setAttempt] = useState(0);
  const [feedback, setFeedback] = useState(null);
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState(null);
  const version = useRef(0);
  const reload = () => setAttempt((n) => n + 1);

  useEffect(() => {
    if (!authorized) return undefined;
    const ctrl = new AbortController();
    version.current += 1;
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    getMyDay(ctrl.signal).then((data) => {
      if (!ctrl.signal.aborted) setState({ loading: false, data, error: '' });
    }).catch((err) => {
      if (!ctrl.signal.aborted) setState({ loading: false, data: null, error: errorText(err, 'My Day could not be loaded.') });
    });
    return () => ctrl.abort();
  }, [authorized, attempt]);

  const { loading, data, error } = state;
  const locked = loading || Boolean(busy) || !authorized;

  async function loadMore(key) {
    if (locked) return;
    const current = version.current;
    const shown = data.sections[key];
    setBusy(`more-${key}`); setFeedback(null);
    try {
      const page = await getMyDaySection(key, shown.items.length);
      if (current !== version.current) return;
      const next = page.sections[key];
      const idOf = (item) => item.id || item.patientId;
      const seen = new Set(shown.items.map(idOf));
      // Changed data would skip or repeat rows, so start again instead of merging.
      if (page.today !== data.today || next.total !== shown.total || next.items.some((item) => seen.has(idOf(item)))) {
        reload();
        return;
      }
      setState((prev) => ({ ...prev, data: { ...prev.data, sections: {
        ...prev.data.sections, [key]: { ...next, items: [...shown.items, ...next.items] },
      } } }));
    } catch (err) {
      setFeedback({ kind: 'error', text: errorText(err, 'More records could not be loaded.') });
    } finally {
      setBusy('');
    }
  }

  async function act(id, work, success) {
    setBusy(id); setFeedback(null);
    try {
      await work();
      setFeedback({ kind: 'success', text: success });
    } catch (err) {
      setFeedback({ kind: 'error', text: errorText(err, 'The change could not be saved.') });
    } finally {
      setBusy('');
      reload();
    }
  }

  async function notResponding(item) {
    if (locked) return;
    if (!await confirm(`Mark ${item.patientName} as Not responding?`, { title: 'Not responding', actionLabel: 'Mark not responding' })) return;
    await act(item.patientId, () => markNotResponding(item.patientId, item.version), `${item.patientName} marked Not responding.`);
  }

  const followUpRow = (entry) => <li key={entry.id} className="myd-row">
    <PatientName id={entry.patient.id} name={entry.patient.name} code={entry.patient.code} />
    <p className="myd-row__detail">
      {fmt.date(entry.date)} · {entry.time} IST · {entry.mode} · {entry.type}{entry.dosage ? ` · ${entry.dosage}` : ''}
    </p>
    {entry.notes && <p className="myd-row__detail myd-row__notes">{entry.notes}</p>}
    <div className="myd-row__end">
      <span className="fup-status-pill" data-status={entry.status}>{entry.status}</span>
      {canMarkMissed(entry) && <button type="button" className="admin-button admin-button--secondary" disabled={locked}
        aria-label={`Mark follow-up for ${entry.patient.name} on ${fmt.date(entry.date)} missed`}
        onClick={() => act(entry.id, () => updateFollowUpStatus(entry.id, 'Missed'), `Follow-up for ${entry.patient.name} marked Missed.`)}>
        Mark missed</button>}
    </div>
  </li>;

  const allergyRow = (item) => <li key={item.id} className="myd-row">
    <PatientName id={item.patientId} name={item.patientName} code={item.patientCode} />
    <p className="myd-row__detail">{istTime(item.scheduledAt)} IST</p>
    <div className="myd-row__end">
      <StatusPill status={item.status} />
      <Link className="admin-button admin-button--secondary" href={`/doctor/allergy-tests/${item.id}`}
        aria-label={`View allergy test for ${item.patientName}`}>View</Link>
    </div>
  </li>;

  const patientRow = (key) => (item) => {
    const dose = item.nextDoseDate;
    const response = item.lastResponseDate;
    return <li key={item.patientId} className="myd-row">
      <PatientName id={item.patientId} name={item.patientName} code={item.patientCode} />
      <p className="myd-row__detail">
        {response ? `Last response ${fmt.date(response)} (${dayNumber(data.today) - dayNumber(response)} days ago)` : 'Last response not recorded'}
        {' · '}{dose ? `Next dose ${fmt.date(dose)}` : 'Next dose not recorded'}
      </p>
      <div className="myd-row__end">
        {key.startsWith('dose') && <span className="myd-pill">{dose === data.today ? 'Due today' : dose < data.today ? 'Date passed' : 'Upcoming'}</span>}
        {item.notResponding && <span className="myd-pill myd-pill--alert">Not responding</span>}
        <button type="button" className="admin-button admin-button--secondary" disabled={locked}
          aria-label={`Update dates for ${item.patientName}`} onClick={() => setEditing({ patientId: item.patientId })}>
          Update dates</button>
        {item.canMarkNotResponding && <button type="button" className="admin-button admin-button--secondary" disabled={locked}
          aria-label={`Mark ${item.patientName} not responding`} onClick={() => void notResponding(item)}>
          Mark not responding</button>}
      </div>
    </li>;
  };

  function section([key, heading, empty]) {
    const value = data.sections[key];
    const row = key === 'allergy' ? allergyRow
      : ['visits', 'upcoming', 'missed', 'overdue'].includes(key) ? followUpRow : patientRow(key);
    const unavailable = key === 'allergy' && !value.available;
    return <section key={key} className="mrw-card myd-card" aria-labelledby={`myd-${key}`} data-testid={`section-myday-${key}`}>
      <h3 id={`myd-${key}`}>{heading}{!unavailable && <span className="myd-count">{value.total}</span>}</h3>
      {unavailable ? <p className="myd-empty" role="alert">Allergy test scheduling is unavailable. Today's appointments could not be checked.</p>
        : !value.total ? <p className="myd-empty">{empty}</p>
          : <ul className="myd-list">{value.items.map(row)}</ul>}
      {!unavailable && value.items.length < value.total && <button type="button" className="admin-button admin-button--secondary myd-more"
        disabled={locked} onClick={() => void loadMore(key)}>
        {busy === `more-${key}` ? 'Loading…' : `Show more (${value.items.length} of ${value.total})`}</button>}
    </section>;
  }

  return (
    <div className="spot myd" data-testid="page-doctor-my-day">
      <div className="admin-page-head spot-head">
        <div>
          <h1 tabIndex={-1}>My Day</h1>
          <p className="admin-page-head__description">
            {data ? `${fmt.date(data.today)} · ` : ''}Your currently assigned patients. All times IST.
          </p>
        </div>
        <div className="mrw-actions">
          <button type="button" className="admin-button admin-button--secondary" disabled={locked} onClick={reload} data-testid="button-refresh-myday">
            <RotateCcw size={16} aria-hidden="true" /> Refresh
          </button>
          <button type="button" className="admin-button" disabled={!authorized} onClick={() => setEditing({ patientId: null })} data-testid="button-record-dates">
            <CalendarPlus size={16} aria-hidden="true" /> Record patient dates
          </button>
        </div>
      </div>

      {feedback && <p className={`admin-feedback admin-feedback--${feedback.kind}`} role={feedback.kind === 'error' ? 'alert' : 'status'}>{feedback.text}</p>}
      {loading && <p className="epi-list-loading" role="status">{data ? 'Refreshing My Day…' : 'Loading My Day…'}</p>}
      {error && <div className="mrw-card" role="alert">
        <p>{error}</p>
        <button type="button" className="admin-button admin-button--secondary" onClick={reload}>Retry</button>
      </div>}

      {data && GROUPS.map(([label, sections]) => <div key={label} className="myd-group">
        <h2>{label}</h2>
        <div className="myd-grid">{sections.map(section)}</div>
      </div>)}

      {editing && <EngagementDialog
        authorized={authorized}
        patientId={editing.patientId}
        onClose={() => setEditing(null)}
        onSaved={(saved) => {
          setEditing(null);
          setFeedback({ kind: 'success', text: `Dates saved for ${saved.patientName}.` });
          reload();
        }}
      />}
    </div>
  );
}
