// Fail explicitly on unreadable private replies; never turn them into empty data.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
const id = (value) => typeof value === 'string' && UUID.test(value);
const text = (value) => typeof value === 'string';
const instant = (value) => text(value) && ISO.test(value) && Number.isFinite(Date.parse(value));
const category = (value) => value && id(value.id) && text(value.name) && value.name.trim();
const patient = (value) => value && id(value.id) && text(value.code) && value.code.trim()
  && text(value.name) && value.name.trim()
  && (value.registeredAt === null || (text(value.registeredAt)
    && /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value.registeredAt)
    && Number.isFinite(Date.parse(value.registeredAt))));
const dosage = (value) => /^(?:PD|DD|B[1-8])$/.test(value);
const nullableId = (value) => value === null || id(value);
const count = (value) => Number.isSafeInteger(value) && value >= 0;
export const TEMPLATE_IDS = Object.freeze(['clinical', 'editorial', 'feature', 'letter', 'quote', 'minimal']);
export const CONSENT_STATUSES = Object.freeze(['Not requested', 'Pending', 'Approved', 'Declined']);
const templateId = (value) => TEMPLATE_IDS.includes(value);
const HEX64 = /^[0-9a-f]{64}$/;
const DELIVERY = Object.freeze(['pending', 'sending', 'smtp_accepted', 'failed', 'unknown', 'blocked']);
const unique = (items, key) => new Set(items.map(key)).size === items.length;
// Unavailable is an explicit capability, not a recorded consent state.
const record = (value) => value && id(value.id) && patient(value.patient) && category(value.category)
  && count(value.version) && typeof value.editingAvailable === 'boolean'
  && (value.editingAvailable ? count(value.downloads) : value.downloads === null && value.version === 0)
  && (value.disclosureHash === null || HEX64.test(value.disclosureHash))
  && dosage(value.dosage) && ['Successful', 'Ongoing', 'Paused'].includes(value.outcome)
  && text(value.text) && value.text.trim() && text(value.comments)
  && text(value.date) && /^\d{4}-\d{2}-\d{2}$/.test(value.date)
  && Number.isInteger(value.rating) && value.rating >= 1 && value.rating <= 5
  && nullableId(value.beforeImageId) && nullableId(value.afterImageId)
  && typeof value.consentAvailable === 'boolean'
  && (value.consentAvailable
    ? (value.templateId === null || templateId(value.templateId)) && CONSENT_STATUSES.includes(value.consentStatus)
    : value.templateId === null && value.consentStatus === null)
  && text(value.consentInfo);

/** Exact disclosure the Doctor sees, the PDF renders and the patient reviews. */
export const presentation = (value) => value && id(value.testimonialId) && text(value.disclosureHash)
  && HEX64.test(value.disclosureHash) && templateId(value.templateId)
  && text(value.doctorName) && value.doctorName.trim() && text(value.patientName) && value.patientName.trim()
  && text(value.text) && value.text.trim() && Array.isArray(value.photos) && value.photos.length <= 2
  && value.photos.every((p) => p && id(p.id) && ['before', 'after'].includes(p.slot) && text(p.checksum) && HEX64.test(p.checksum))
  && unique(value.photos, (p) => p.slot) && text(value.wording) && value.wording.trim()
  && value.wordingVersion === 'testimonial-marketing-v1'
  && (value.layoutVersion === 'spotlight-layout-v1'
    || value.layoutVersion === 'spotlight-layout-v2'
      && ['doctorEmail', 'doctorPhone', 'doctorWebsite'].every((key) => text(value[key])))
  && typeof value.approved === 'boolean'
  && ['clinical', 'contact', 'comments', 'email', 'phone', 'outcome', 'dosage'].every((k) => !(k in value));

const reviewItem = (v) => v && id(v.testimonialId)
  && (v.version === null ? !v.eligible : count(v.version))
  && (v.testimonialDate === null || (text(v.testimonialDate) && /^\d{4}-\d{2}-\d{2}$/.test(v.testimonialDate)))
  && text(v.textPreview) && v.textPreview.length <= 240 && nullableId(v.patientId) && (v.patientId !== null || !v.eligible) && text(v.patientName) && v.patientName.trim()
  && (v.recipientHint === null || text(v.recipientHint)) && typeof v.eligible === 'boolean' && (v.reason === null || text(v.reason))
  && (v.eligible ? HEX64.test(v.disclosureHash) : v.disclosureHash === null || HEX64.test(v.disclosureHash));
const historyItem = (v) => v && text(v.kind) && v.kind.length <= 60 && instant(v.at) && text(v.detail)
  && nullableId(v.requestId) && (v.deliveryStatus === null || DELIVERY.includes(v.deliveryStatus));

export function validSpotlightReply(path, data, { method, body, file, params }) {
  if (method === 'DELETE') {
    return data && id(data.id) && data.deleted === true && path.slice(1).toLowerCase() === data.id.toLowerCase();
  }
  if (path === '/report-downloads' || /\/downloads$/.test(path)) {
    return data && id(data.id) && data.provenance === 'browser_reported';
  }
  if (path === '/download-logs') {
    return data && Array.isArray(data.items) && data.limit === Number(params.limit ?? 25)
      && data.offset === Number(params.offset ?? 0) && count(data.total) && instant(data.historyStartedAt)
      && data.items.length <= data.limit && typeof data.has_more === 'boolean'
      && data.items.every((v) => id(v.id) && instant(v.created_at) && text(v.label) && text(v.module)
        && ['PDF', 'CSV', 'XLSX'].includes(v.format) && ['browser_reported', 'server_prepared'].includes(v.provenance));
  }
  if (/\/edits\/[^/]+$/.test(path)) {
    return data && ((data.state === 'saved' && record(data.item)) || (data.state === 'absent' && data.item === null));
  }
  if (file !== undefined) return data && id(data.id) && data.state === 'verified' && data.scannerStatus === 'clean';
  if (/\/presentation$/.test(path)) {
    return presentation(data) && count(data.version) && path.slice(1, 37).toLowerCase() === data.testimonialId.toLowerCase()
      && (body === undefined || data.templateId === body.templateId);
  }
  if (path === '/consent-review') {
    const wanted = new Set(body.testimonialIds);
    return data && Array.isArray(data.items) && data.items.length === wanted.size && data.items.every(reviewItem)
      && data.items.every((v) => wanted.has(v.testimonialId)) && unique(data.items, (v) => v.testimonialId);
  }
  if (path === '/consent-requests') {
    const wanted = new Set(body.items.map((v) => v.testimonialId));
    return data && Array.isArray(data.items) && data.items.length === wanted.size && unique(data.items, (v) => v.testimonialId)
      && data.items.every((v) => v && wanted.has(v.testimonialId)
        && DELIVERY.includes(v.status) && text(v.message));
  }
  if (/\/consent-history$/.test(path)) return data && Array.isArray(data.items) && data.items.every(historyItem);
  // templateId is mutable presentation metadata; the server binds the original
  // request body, so a retry/reconcile must not require current metadata equality.
  if (body !== undefined) return record(data);
  if (path.startsWith('/requests/')) {
    return data && ((data.state === 'saved' && record(data.item)) || (data.state === 'absent' && data.item === null));
  }
  if (path === '/patients' || path === '/categories') {
    const size = Number(params.limit ?? 25);
    const page = data && Array.isArray(data.items) && data.items.length <= size && size <= 25
      && nullableId(data.nextCursor) && data.items.every(path === '/patients' ? patient : category)
      && unique(data.items, (item) => item.id);
    return page && (path !== '/patients' || (typeof data.partial === 'boolean'
      && count(data.scanned) && data.scanned <= 500 && data.scanned >= data.items.length));
  }
  if (path === '') {
    const limit = Number(params.limit ?? 12), offset = Number(params.offset ?? 0);
    const ok = data && Array.isArray(data.items) && data.limit === limit && data.offset === offset
      && count(data.total) && count(data.unfilteredTotal) && data.unfilteredTotal >= data.total
      && data.items.length <= limit && data.items.length <= Math.max(0, data.total - offset)
      && typeof data.consentAvailable === 'boolean'
      && data.items.every((item) => record(item) && item.consentAvailable === data.consentAvailable)
      && unique(data.items, (item) => item.id);
    // Success Stories must never show a record the server did not mark Approved.
    return ok && (String(params.successOnly) !== 'true'
      || data.consentAvailable && data.items.every((item) => item.consentStatus === 'Approved'));
  }
  return record(data);
}

/** Anonymous consent-link replies. Shape-checked; nothing is cached. */
export function validConsentReply(path, data, body) {
  if (path === '/review') {
    return data && id(data.requestId) && instant(data.expiresAt) && Array.isArray(data.items)
      && data.items.length >= 1 && data.items.length <= 25 && unique(data.items, (v) => v.testimonialId)
      && data.items.every((v) => presentation(v) && (v.decision === null || ['Approved', 'Declined'].includes(v.decision)));
  }
  if (path === '/decisions') {
    const wanted = new Map(body.choices.map((c) => [c.testimonialId, c.decision]));
    return data && Array.isArray(data.items) && data.items.length === wanted.size && unique(data.items, (v) => v.testimonialId)
      && data.items.every((v) => v && wanted.get(v.testimonialId) === v.decision && instant(v.at));
  }
  return false;
}
