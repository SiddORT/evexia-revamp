import { RefreshCw } from 'lucide-react';

const AUDIENCE_LABELS = { admin: 'Admin', mr: 'MR', doctor: 'Doctor', patient: 'Patient', vendor: 'Vendor' };
const FILTERS = ['admin', 'mr', 'doctor'];

/** The server defines each message's audiences; this only filters and labels them. */
export const matchesTemplate = (name, audiences, q, audience) =>
  (audience === 'all' || (audiences || []).includes(audience)) && name.toLowerCase().includes(q.trim().toLowerCase());

/** Event name without its recipient suffix; the audience is shown separately. */
export const eventName = (label) => String(label || '').split(' · ')[0];

export function TemplateToolbar({ q, setQ, audience, setAudience, onRefresh, disabled }) {
  return <div className="mt-filters mt-toolbar">
    <label className="mt-field"><span>Search templates by name</span><input type="search" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} data-testid="input-template-search" /></label>
    <label className="mt-field"><span>Audience</span><select value={audience} onChange={(e) => setAudience(e.target.value)} data-testid="select-template-audience"><option value="all">All</option>{FILTERS.map((a) => <option key={a} value={a}>{AUDIENCE_LABELS[a]}</option>)}</select></label>
    <button type="button" className="admin-icon-button mt-refresh" aria-label="Refresh templates" title="Refresh templates" disabled={disabled} onClick={onRefresh} data-testid="button-template-refresh"><RefreshCw size={16} aria-hidden="true" /></button>
  </div>;
}

export function TemplateCard({ testId, name, audiences, event, active, toggleDisabled, onToggle, children }) {
  return <li className="mt-card" data-testid={testId}>
    <div className="mt-card__head"><h3>{name}</h3>
      <label className="mt-switch"><input type="checkbox" role="switch" checked={active} disabled={toggleDisabled} aria-label={`Active: ${name}`} onChange={(e) => onToggle(e.target.checked)} data-testid={`toggle-${testId}`} /><span aria-hidden="true">Active</span></label></div>
    <dl className="mt-card__meta">
      <div><dt>Audience</dt><dd>{(audiences || []).map((a) => AUDIENCE_LABELS[a] || a).join(', ') || 'None'}</dd></div>
      <div><dt>Event</dt><dd>{event}</dd></div>
    </dl>
    <div className="mt-row">{children}</div>
  </li>;
}
