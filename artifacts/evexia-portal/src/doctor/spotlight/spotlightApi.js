import { doctorSpotlightRequest } from '../../auth/adminSession.js';

// Thin, in-memory-only adapters over the Doctor testimonial transport.
// Nothing here is cached or written to browser storage.
export const OUTCOMES = Object.freeze(['Successful', 'Ongoing', 'Paused']);
export const PAGE_SIZE = 12;
export const REF_LIMIT = 25;

export const CONSENT_LIMIT = 25;
export const listTestimonials = ({ categoryId, dosage, dateFrom, dateTo, successOnly = false, offset = 0, limit = PAGE_SIZE }, signal) => {
  const params = { limit, offset };
  if (categoryId) params.categoryId = categoryId;
  if (dosage) params.dosage = dosage;
  if (dateFrom) params.dateFrom = dateFrom;
  if (dateTo) params.dateTo = dateTo;
  if (successOnly) params.successOnly = 'true';
  return doctorSpotlightRequest('', { params, signal });
};
export const searchPatients = (query, cursor, signal) =>
  doctorSpotlightRequest('/patients', { params: { query, limit: REF_LIMIT, ...(cursor ? { cursor } : {}) }, signal });
export const searchCategories = (query, cursor, signal) =>
  doctorSpotlightRequest('/categories', { params: { query, limit: REF_LIMIT, ...(cursor ? { cursor } : {}) }, signal });
export const submitTestimonial = (body) => doctorSpotlightRequest('', { body });
export const getTestimonial = (id, signal) => doctorSpotlightRequest(`/${encodeURIComponent(id)}`, { signal });
export const deleteTestimonial = (id) => doctorSpotlightRequest(`/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const editTestimonial = (id, body) => doctorSpotlightRequest(`/${encodeURIComponent(id)}/edits`, { body });
export const reconcileEdit = (id, requestId) => doctorSpotlightRequest(`/${encodeURIComponent(id)}/edits/${encodeURIComponent(requestId)}`);
export const reconcileTestimonial = (requestId) => doctorSpotlightRequest(`/requests/${encodeURIComponent(requestId)}`);
export const uploadImage = (patientId, file) =>
  doctorSpotlightRequest(`/patients/${encodeURIComponent(patientId)}/images`, { file });
export const savedImage = (testimonialId, imageId, signal) =>
  doctorSpotlightRequest(`/${encodeURIComponent(testimonialId)}/images/${encodeURIComponent(imageId)}`, { image: true, signal });

const seg = (v) => encodeURIComponent(v);
/** Fresh, authorized disclosure for one record. 409 means no template chosen yet. */
export const getPresentation = (id, signal) => doctorSpotlightRequest(`/${seg(id)}/presentation`, { signal });
/** Explicit presentation choice; changed disclosure invalidates earlier approval server-side. */
export const choosePresentation = (id, templateId, expectedVersion, expectedDisclosureHash) =>
  doctorSpotlightRequest(`/${seg(id)}/presentation`, { body: { templateId, expectedVersion, expectedDisclosureHash } });
export const consentHistory = (id, signal) => doctorSpotlightRequest(`/${seg(id)}/consent-history`, { signal });
/** Review only. Never sends. */
export const reviewConsent = (testimonialIds) => doctorSpotlightRequest('/consent-review', { body: { testimonialIds } });
/** Frozen retry-safe send. Callers must reuse the same requestId after an uncertain outcome. */
export const sendConsentRequests = (frozen) => doctorSpotlightRequest('/consent-requests', { body: frozen });

export function newRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const b = new Uint8Array(16); globalThis.crypto.getRandomValues(b);
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const kolkata = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
export const kolkataDay = (date = new Date()) => {
  const parts = Object.fromEntries(kolkata.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};

// Calendar distance from the Patient's saved registration (Kolkata day) to
// the current Kolkata day. Returns null when evidence is missing or unusable.
export function registrationDuration(registeredAt, today = kolkataDay()) {
  if (!registeredAt) return null;
  const at = new Date(registeredAt);
  if (Number.isNaN(at.getTime())) return null;
  const from = kolkataDay(at);
  if (from > today) return null;
  // Exact calendar-day count between two Kolkata dates; no month arithmetic.
  const utc = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const days = Math.round((utc(today) - utc(from)) / 86400000);
  return { from, days, text: days === 0 ? 'Registered today' : `${days.toLocaleString('en-IN')} day${days === 1 ? '' : 's'}` };
}

export const displayDate = (iso) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return 'Date unavailable';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

// Confirms a reconciled record matches the exact frozen submission.
export function matchesBody(item, body) {
  if (!item || !body) return false;
  return (item.patient?.id ?? item.patientId) === body.patientId && (item.category?.id ?? item.categoryId) === body.categoryId
    && item.dosage === body.dosage && item.outcome === body.outcome && item.text === body.text
    && (item.comments || '') === body.comments && item.date === body.date && item.rating === body.rating
    && (item.beforeImageId || null) === body.beforeImageId && (item.afterImageId || null) === body.afterImageId
    && (item.requestId === undefined || item.requestId === body.requestId);
  // templateId intentionally not compared: it is mutable presentation metadata.
}

export function errorText(error, fallback) {
  if (error?.name === 'AbortError') return '';
  return error?.message && !/^(HTTP|Request failed)/.test(error.message) ? error.message : fallback;
}
