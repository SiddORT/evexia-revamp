import { formatAdminTimestamp } from '../../components/admin/adminPreferences.js';

const TONE = { 'Not requested': 'none', Pending: 'pending', Approved: 'approved', Declined: 'declined' };
export const consentLabel = (status) => status === 'Pending' ? 'Approval awaited' : status;

/** Marketing consent only. Independent of clinical outcome and email delivery. */
export function ConsentBadge({ status, info, id, compact = false }) {
  const s = TONE[status] ? status : 'Unavailable';
  return <span className="spc-consent" data-testid={`status-consent-${id}`}>
    <span className={`spc-badge spc-badge--${TONE[s] || 'none'}`}><span className="spc-badge__label">Marketing consent</span>{consentLabel(s)}</span>
    {info && s !== 'Approved' && (!compact || s === 'Pending') && <small className="spc-info">{info}</small>}
  </span>;
}

export function zoneLabel(prefs) {
  if (prefs?.timeZone && prefs.timeZone !== 'browser') return prefs.timeZone;
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'browser time'; } catch { return 'browser time'; }
}

export const when = (value, prefs) => `${formatAdminTimestamp(value, prefs)} (${zoneLabel(prefs)})`;

export const DELIVERY_TEXT = {
  pending: 'Prepared, not yet handed off',
  sending: 'Handoff in progress',
  smtp_accepted: 'SMTP accepted (inbox not confirmed)',
  failed: 'Failed',
  unknown: 'Uncertain handoff (not resent)',
  blocked: 'Blocked, not sent',
};

export const KIND_TEXT = {
  content_edited: 'Testimonial edited',
  presentation_selected: 'Presentation saved',
  request_created: 'Consent requested',
  request_blocked: 'Request blocked',
  email_outcome: 'Email handoff',
  delivery_status: 'Delivery status',
  patient_decision: 'Patient decision',
  request_expired: 'Request expired',
};
