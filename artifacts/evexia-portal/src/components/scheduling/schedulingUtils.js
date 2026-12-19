// IST helpers. All calendar math is done on IST wall-clock dates (UTC+05:30, no DST).
const IST_MS = 330 * 60 * 1000;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const pad = (n) => String(n).padStart(2, '0');
export const istDayKey = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t + IST_MS).toISOString().slice(0, 10) : '';
};
export const istTime = (iso) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '--:--';
  const d = new Date(t + IST_MS);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
};
export const todayIst = () => new Date(Date.now() + IST_MS).toISOString().slice(0, 10);
export const monthOf = (key) => key.slice(0, 7);
export const parseKey = (key) => { const [y, m, d] = key.split('-').map(Number); return { y, m, d }; };
export const keyOf = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
};
export const addDays = (key, n) => { const { y, m, d } = parseKey(key); return keyOf(y, m, d + n); };
export const addMonths = (key, n) => {
  const { y, m, d } = parseKey(key);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return keyOf(y, m + n, Math.min(d, last));
};
export const weekday = (key) => { const { y, m, d } = parseKey(key); return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; };
export function monthGrid(month) {
  const [y, m] = month.split('-').map(Number);
  const first = `${month}-01`;
  const start = addDays(first, -weekday(first));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Math.ceil((weekday(first) + days) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => addDays(start, i));
}
export const longDate = (key) => {
  const { y, m, d } = parseKey(key);
  return `${WEEKDAYS[weekday(key)]}, ${d} ${MONTHS[m - 1]} ${y}`;
};
export const monthLabel = (month) => { const [y, m] = month.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };

const text = (v, max = 300) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
export function validRecord(r) {
  return !!r && typeof r === 'object' && typeof r.id === 'string' && UUID.test(r.id)
    && text(r.patient_name) && text(r.doctor_name) && text(r.mr_name) && text(r.venue, 1500)
    && typeof r.scheduled_at === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?([+-]\d{2}:\d{2}|Z)$/.test(r.scheduled_at)
    && !!istDayKey(r.scheduled_at) && ['pending', 'confirmed', 'rejected'].includes(r.status)
    && r.version === (r.status === 'pending' ? 1 : 2);
}
export const isElapsed = (iso) => { const t = Date.parse(iso); return !Number.isFinite(t) || t <= Date.now(); };
export const newRequestId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : null);

// Only the source-owned 503 contract identifies a common scheduling outage.
// Connection errors, arbitrary 503s and authentication failures stay independent.
export const scheduleReadFailure = (error) => (
  error?.status === 503 && error?.code === 'allergy_scheduling_unavailable' ? 'unavailable'
    : error?.status === 401 ? 'auth' : 'read'
);
