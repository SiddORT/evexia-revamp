import { MapPin } from 'lucide-react';
import { istDayKey, istTime, longDate } from './schedulingUtils.js';

const STATUS = { pending: 'Pending confirmation', confirmed: 'Confirmed', rejected: 'Rejected' };

export function StatusPill({ status }) {
  return <span className={`sch-pill sch-pill--${status}`} data-testid={`status-${status}`}>{STATUS[status] || status}</span>;
}

// Both surfaces deliberately use only the original saved schedule snapshot.
export default function SavedScheduleDetails({ record }) {
  return <dl className="sch-saved-fields">
    <div><dt>Patient</dt><dd>{record.patient_name}</dd></div>
    <div><dt>Doctor</dt><dd>{record.doctor_name}</dd></div>
    <div><dt>MR</dt><dd>{record.mr_name}</dd></div>
    <div><dt>Date</dt><dd>{longDate(istDayKey(record.scheduled_at))}</dd></div>
    <div><dt>Time</dt><dd>{istTime(record.scheduled_at)} IST</dd></div>
    <div><dt>Venue</dt><dd><MapPin size={13} aria-hidden="true" /> {record.venue}</dd></div>
    <div><dt>Status</dt><dd><StatusPill status={record.status} /></dd></div>
  </dl>;
}
