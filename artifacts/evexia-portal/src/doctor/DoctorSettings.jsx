import { useCallback, useEffect, useState } from 'react';
import { Clock3, Globe2, IdCard, LayoutTemplate, RotateCw } from 'lucide-react';
import {
  DATE_FORMATS, TIME_ZONES, CLOCK_FORMATS, useAdminPreferences, setAdminPreference,
  formatAdminDate, formatAdminTimestamp, useDisplayPreferencePersistence,
} from '../components/admin/adminPreferences.js';
import { doctorProfileRequest } from '../auth/adminSession.js';
import StoryTemplates from './StoryTemplates.jsx';
import './doctorSettings.css';

const SAMPLE_DATE = '2025-03-14';
const label = (v) => (typeof v === 'string' ? v : v?.label ?? v?.name ?? '');

function Card({ id, icon: Icon, title, help, children, wide }) {
  return <section className={`dst-card${wide ? ' dst-card--wide' : ''}`} aria-labelledby={`dst-${id}`} data-testid={`card-settings-${id}`}>
    <header className="dst-card__head">
      <span className="dst-card__icon" aria-hidden="true"><Icon size={20} /></span>
      <div><h2 id={`dst-${id}`}>{title}</h2><p>{help}</p></div>
    </header>
    <div className="dst-card__body">{children}</div>
  </section>;
}

function SaveNote({ state }) {
  if (state === 'unsaved') return <p className="dst-note dst-note--warn" role="status" data-testid="status-pref-unsaved">Applied for this visit only. Browser storage could not save the choice; reload may restore your previous setting.</p>;
  if (state === 'saved') return <p className="dst-note" role="status" data-testid="status-pref-saved">Saved in this browser.</p>;
  return null;
}

function PrefSelect({ id, name, value, options, onChange }) {
  return <label className="dst-field" htmlFor={id}><span>{name}</span>
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} data-testid={`select-${id}`}>
      {Object.entries(options).map(([k, v]) => <option key={k} value={k}>{label(v) || k}</option>)}
    </select>
  </label>;
}

function Value({ v, testid }) {
  return v ? <dd data-testid={testid}>{v}</dd> : <dd className="dst-empty" data-testid={testid}>Not provided</dd>;
}

function DoctorProfile({ authorized, identityKey }) {
  const [state, setState] = useState({ status: 'loading', data: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setState({ status: 'loading', data: null, identityKey });
    if (!authorized) return undefined;
    const ctrl = new AbortController();
    doctorProfileRequest({ signal: ctrl.signal })
      .then((data) => { if (!ctrl.signal.aborted) setState({ status: 'ready', data, identityKey }); })
      .catch(() => { if (!ctrl.signal.aborted) setState({ status: 'error', data: null, identityKey }); });
    return () => ctrl.abort();
  }, [authorized, identityKey, attempt]);

  if (!authorized || state.identityKey !== identityKey || state.status === 'loading') return <div className="dst-profile" role="status" aria-label="Loading Doctor profile">
    {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="dst-skel-row"><span className="drw-skel" /><span className="drw-skel" /></div>)}
  </div>;
  if (state.status === 'error') return <div className="dst-error" role="alert">
    <p>Your saved profile and patient count could not be verified. Please retry.</p>
    <button type="button" className="admin-button admin-button--secondary" onClick={() => setAttempt((n) => n + 1)} data-testid="button-retry-profile"><RotateCw size={15} aria-hidden="true" /> Retry</button>
  </div>;
  const p = state.data || {};
  const mr = p.associatedMr ? [p.associatedMr.name, p.associatedMr.number].filter(Boolean).join(' · ') : null;
  return <dl className="dst-profile">
    <div><dt>Name</dt><Value v={p.name} testid="text-profile-name" /></div>
    <div><dt>Email</dt><Value v={p.email} testid="text-profile-email" /></div>
    <div><dt>Phone</dt><Value v={p.phone} testid="text-profile-phone" /></div>
    <div><dt>Website</dt><Value v={p.website} testid="text-profile-website" /></div>
    <div><dt>Associated MR</dt><Value v={mr} testid="text-profile-mr" /></div>
    <div className="dst-profile__count"><dt>Assigned patients</dt><dd data-testid="text-profile-patient-count">
      <strong>{Number.isInteger(p.patientCount) ? p.patientCount.toLocaleString() : 'Unavailable'}</strong>
      <small>Active and inactive patients assigned to you</small></dd></div>
  </dl>;
}

export default function DoctorSettings({ authorized, identityKey }) {
  const prefs = useAdminPreferences();
  const persistence = useDisplayPreferencePersistence();
  const [lastKey, setLastKey] = useState(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const change = useCallback((key, value) => { setAdminPreference(key, value); setLastKey(key); }, []);
  const dateState = persistence?.dateFormat === 'unsaved' || persistence?.timeZone === 'unsaved' ? 'unsaved'
    : (lastKey === 'dateFormat' || lastKey === 'timeZone') ? persistence?.[lastKey] : null;
  const clockState = persistence?.clock === 'unsaved' ? 'unsaved' : lastKey === 'clock' ? persistence?.clock : null;

  return <div className="dst" data-testid="page-doctor-settings">
    <div className="mrw-head"><div>
      <h1 tabIndex={-1}>Settings</h1>
      <p className="dst-lede">Display choices are shared by portal workspaces in this browser, not synced to your account. They do not change stored records, date-only values or scheduling rules. Native date inputs follow your device format. Choices are retained after reload when browser storage is available.</p>
    </div></div>
    <div className="dst-grid">
      <Card id="datetime" icon={Globe2} title="Date & Time Zone" help="Choose how calendar dates are written and which zone timestamps use.">
        <div className="dst-fields">
          <PrefSelect id="doctor-date-format" name="Date format" value={prefs.dateFormat} options={DATE_FORMATS} onChange={(v) => change('dateFormat', v)} />
          <PrefSelect id="doctor-time-zone" name="Time zone" value={prefs.timeZone} options={TIME_ZONES} onChange={(v) => change('timeZone', v)} />
        </div>
        <p className="dst-help">Time zones affect timestamps only. Calendar-only dates stay on the same day.</p>
        <div className="dst-sample" aria-live="polite"><span>Example date</span><strong data-testid="text-sample-date">{formatAdminDate(SAMPLE_DATE, prefs)}</strong></div>
        <SaveNote state={dateState} />
      </Card>
      <Card id="time" icon={Clock3} title="Time Format" help="Show times on a 12-hour or 24-hour clock.">
        <fieldset className="dst-radios"><legend className="dst-sr">Clock format</legend>
          {Object.entries(CLOCK_FORMATS).map(([k, v]) => <label key={k} className="dst-radio">
            <input type="radio" name="doctor-clock" value={k} checked={prefs.clock === k} onChange={() => change('clock', k)} data-testid={`radio-clock-${k}`} />
            <span>{label(v) || k}</span></label>)}
        </fieldset>
        <div className="dst-sample" aria-live="polite"><span>Current time</span><strong data-testid="text-sample-time">{formatAdminTimestamp(now, prefs)}</strong></div>
        <SaveNote state={clockState} />
      </Card>
      <Card id="stories" icon={LayoutTemplate} title="Success Stories Templates" wide help="Three layout designs with placeholder fields. Previews only — no patient data, uploads or publishing.">
        <StoryTemplates authorized={authorized} />
      </Card>
      <Card id="profile" icon={IdCard} title="Doctor Profile" wide help="Your saved directory details. Read-only — contact your administrator to change them.">
        <DoctorProfile authorized={authorized} identityKey={identityKey} />
      </Card>
    </div>
  </div>;
}
