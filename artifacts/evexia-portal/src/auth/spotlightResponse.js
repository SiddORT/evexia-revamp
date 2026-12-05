// Fail explicitly on unreadable private replies; never turn them into empty data.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (value) => typeof value === 'string' && UUID.test(value);
const text = (value) => typeof value === 'string';
const category = (value) => value && id(value.id) && text(value.name) && value.name.trim();
const patient = (value) => value && id(value.id) && text(value.code) && value.code.trim()
  && text(value.name) && value.name.trim()
  && (value.registeredAt === null || (text(value.registeredAt)
    && /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value.registeredAt)
    && Number.isFinite(Date.parse(value.registeredAt))));
const dosage = (value) => /^(?:PD|DD|B[1-8])$/.test(value);
const nullableId = (value) => value === null || id(value);
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const record = (value) => value && id(value.id) && patient(value.patient) && category(value.category)
  && dosage(value.dosage) && ['Successful', 'Ongoing', 'Paused'].includes(value.outcome)
  && text(value.text) && value.text.trim() && text(value.comments)
  && text(value.date) && /^\d{4}-\d{2}-\d{2}$/.test(value.date)
  && Number.isInteger(value.rating) && value.rating >= 1 && value.rating <= 5
  && nullableId(value.beforeImageId) && nullableId(value.afterImageId);

export function validSpotlightReply(path, data, { body, file, params }) {
  if (body !== undefined) return record(data);
  if (file !== undefined) return data && id(data.id) && data.state === 'verified' && data.scannerStatus === 'clean';
  if (path.startsWith('/requests/')) {
    return data && ((data.state === 'saved' && record(data.item)) || (data.state === 'absent' && data.item === null));
  }
  if (path === '/patients' || path === '/categories') {
    const size = Number(params.limit ?? 25);
    const page = data && Array.isArray(data.items) && data.items.length <= size && size <= 25
      && nullableId(data.nextCursor) && data.items.every(path === '/patients' ? patient : category)
      && new Set(data.items.map((item) => item.id)).size === data.items.length;
    return page && (path !== '/patients' || (typeof data.partial === 'boolean'
      && count(data.scanned) && data.scanned <= 500 && data.scanned >= data.items.length));
  }
  if (path === '') {
    const limit = Number(params.limit ?? 12), offset = Number(params.offset ?? 0);
    return data && Array.isArray(data.items) && data.limit === limit && data.offset === offset
      && count(data.total) && count(data.unfilteredTotal) && data.unfilteredTotal >= data.total
      && data.items.length <= limit && data.items.length <= Math.max(0, data.total - offset)
      && data.items.every(record) && new Set(data.items.map((item) => item.id)).size === data.items.length;
  }
  return record(data);
}
