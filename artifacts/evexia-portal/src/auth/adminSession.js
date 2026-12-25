// Tokens live only in this module's memory. No credential or identity storage.
import { STAFF_VISIBLE_PERMISSIONS, MASTER_CATALOGUE, canViewMaster, hasMasterPermission, hasCapability, canReadResource, isSuperAdminIdentity, workflowAllowed, reportingAllowed } from './capabilities.js';
import { REPORT_SLUG_RESOURCES } from './reportCapabilities.js';
import { captureExportPreferences, exportPreferenceHeader } from '../services/exportPreferences.js';
import { readAdminTheme } from '../components/admin/adminTheme.js';
import { privateUploadMessage, privateRequestReference, privateFileId } from './privateFileErrors.js';
import { validOrderDraft } from './orderDraftResponse.js';
import { extractSettingsFailure } from './extractSettingsErrors.js';
import { pricingReadMessage } from './pricingReadErrors.js';
import { inventoryReadFailure } from './inventoryReadErrors.js';
import { productReferenceMessage } from './productReferenceErrors.js';
import { EXTRACT_POLICY, expectedExtractSaveRows, validExtractBulkReply } from '../services/extractSettingsContract.js';
import { validSpotlightReply } from './spotlightResponse.js';
import { episodeReadError } from '../doctor/episodes/episodeErrors.js';
const AUTH_URL = '/api/v1/auth';
const LOCK_NAME = 'evexia-auth-cookie';
const REPLACED_MESSAGE = 'Your Admin session ended because this account was signed in elsewhere. Please log in again.';
let state = Object.freeze({ status: 'idle', user: null, message: '' });
let token = null;
let expiresAt = 0;
let generation = 0;
let credentialRevision = 0;
let pending = null;
let expiryTimer = null;
let renewal = null;
let renewAt = Infinity;
let renewalMargin = 0;
let renewalFailures = 0;
// Renew this long before expiry (a quarter of the lifetime when that is shorter).
const RENEWAL_MARGIN_MS = 5 * 60_000;
// Bounded retries after temporary failures, as fractions of the margin.
const RETRY_FRACTIONS = [0.1, 0.2, 0.3];
// Quiet retries while requests wait for a token they can no longer use.
const QUICK_RETRY_MS = [1000, 3000, 6000];
// Stop sending a token this long before expiry, to absorb client/server differences.
const EXPIRY_SKEW_MS = 30_000;
let expirySkew = 0;
// Set when the server refused the current token; cleared by a new one.
let renewalRequired = false;
// Giving up on a rotation loses the replacement cookie, so allow a slow answer.
const REFRESH_TIMEOUT_MS = 60_000;
// Timers can stall while a computer sleeps, so compare the wall clock regularly.
const CLOCK_CHECK_MS = 10_000;
let restorationAllowed = true;
const listeners = new Set();
const serverDownloads = new WeakMap();
const serverInitiations = new Map();
const channel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('evexia-auth-events') : null;

export class SessionError extends Error {
  constructor(message, status = 0, replaced = false) { super(message); this.status = status; this.replaced = replaced; }
}

function publish(next) {
  state = Object.freeze(next);
  listeners.forEach((listener) => listener());
}

export const getSession = () => state;
export const subscribeSession = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };

// The server refuses an expired token before any handler runs, so a plain read
// can be sent once more after silent renewal. Writes, imports and downloads
// are never sent twice.
async function readFetch(url, options) {
  const epoch = generation;
  const sentRevision = credentialRevision;
  const response = await fetch(url, options);
  if (response.status !== 401 || response.headers?.get('X-Session-Reason') !== 'expired'
      || (options.method ?? 'GET') !== 'GET' || options.headers?.['X-Download-Initiation']
      || /\/(?:export|sample|download|pdf|source)(?:[/?]|$)/.test(url)) return response;
  if (epoch !== generation) return response;
  if (sentRevision === credentialRevision) await verifySession(true);
  if (epoch !== generation || state.status !== 'authenticated' || sentRevision === credentialRevision) return response;
  return fetch(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` } });
}

// Narrow Doctor-only transport. Never replay writes, cache content or expose a bearer.
export async function doctorSpotlightRequest(path = '', { method, body, file, params = {}, signal, image = false } = {}) {
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  const singleRecord = new RegExp(`^/${uuid}$`, 'i').test(path);
  const upload = new RegExp(`^/patients/${uuid}/images$`, 'i').test(path);
  const imagePath = new RegExp(`^/${uuid}/images/${uuid}$`, 'i').test(path);
  const record = new RegExp(`^/${uuid}/(?:presentation|consent-history)$`, 'i').test(path);
  const readPath = path === '' || ['/patients', '/categories', '/download-logs'].includes(path)
    || new RegExp(`^/${uuid}/edits/${uuid}$`, 'i').test(path)
    || new RegExp(`^/(?:requests/)?${uuid}$`, 'i').test(path) || record;
  // Bodies only for create, explicit presentation choice, consent review and consent sends.
  const bodyPath = path === '' || ['/consent-review', '/consent-requests', '/report-downloads'].includes(path)
    || new RegExp(`^/${uuid}/(?:presentation|edits|downloads)$`, 'i').test(path);
  const deleting = method === 'DELETE';
  const writing = body !== undefined || file !== undefined;
  // Consent review is a read-shaped POST; it never sends or changes state.
  const mutating = deleting || (body !== undefined && path !== '/consent-review');
  if ((method !== undefined && !deleting)
      || (deleting && (!singleRecord || writing || image))
      || (body !== undefined && (!bodyPath || file !== undefined || !body || typeof body !== 'object'))
      || (file !== undefined && !upload) || (!writing && !deleting && !(image ? imagePath : readPath))
      || (writing && image)) throw new SessionError('Unsupported Customer Spotlight request.');
  const epoch = generation, owner = state.user?.id, doctor = state.user?.doctor_id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || !doctor || state.user?.id !== owner
        || state.user?.doctor_id !== doctor || state.user?.identity_kind !== 'doctor'
        || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your Doctor session changed. Verify your session before retrying.', 401);
    }
  };
  const uncertain = (code) => Object.assign(new SessionError(deleting
    ? 'The deletion could not be confirmed. Refresh Testimonials to check whether the entry was removed.'
    : path === '/consent-requests'
      ? 'The consent request outcome could not be confirmed. Nothing was resent. Retry only this exact frozen request, or review consent history first.'
      : 'The submission could not be confirmed. Your draft is kept. Check submission status or retry only this unchanged request.'),
  { ambiguous: true, code });
  await sessionReady();
  check();
  let response, data;
  try {
    const qs = new URLSearchParams(params).toString();
    response = await readFetch(`/api/v1/doctor/testimonials${path}${qs ? `?${qs}` : ''}`, {
      method: deleting ? 'DELETE' : writing ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(file ? { 'Content-Type': file.type } : body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(writing ? { body: file || JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(file ? 90000 : 30000)]) : AbortSignal.timeout(file ? 90000 : 30000),
    });
    data = response.ok && image ? await response.blob() : await response.json();
  } catch (cause) {
    if (mutating) throw uncertain();
    if (signal?.aborted) throw cause;
    throw new SessionError(file
      ? 'Image upload could not be confirmed. It has not been attached; reselect it explicitly.'
      : 'Customer Spotlight could not be loaded. Retry explicitly; no empty result has been assumed.');
  }
  if (pending) await pending;
  try { check(); } catch (cause) { if (mutating) throw uncertain(); throw cause; }
  if (!response.ok) {
    if (mutating && (response.status >= 500 || response.status === 408)) {
      const failure = uncertain(data?.error?.code);
      if (['spotlight_storage', 'spotlight_consent_schema'].includes(failure.code)) {
        failure.message += ' Private storage is unavailable or incomplete; ask an administrator to review availability before retrying. Keep this draft open.';
      }
      throw failure;
    }
    if (response.status === 401) await verifySession(true, 'doctor');
    const messages = {
      spotlight_category: 'Select an available saved Allergen Category.',
      spotlight_date: 'Choose a valid testimonial date that is not in the future.',
      spotlight_image: 'Images must be your separate verified uploads for this patient.',
      spotlight_media: 'Choose a valid JPEG, PNG or WebP image up to 5 MiB.',
      spotlight_size: 'Choose an image up to 5 MiB.',
      spotlight_scanner: 'Image was not attached. A clean scan is required; scanning is unavailable or rejected the image.',
      spotlight_request_conflict: 'This request identity already belongs to different content. Do not create a replacement submission.',
      spotlight_stale: 'The saved content, design or consent changed. Your draft is kept. Cancel and reopen the latest entry before trying again.',
      spotlight_storage: 'Private storage or schema is unavailable. Your draft is kept; operator review may be required.',
      spotlight_consent_unavailable: 'Consent persistence is not active. Saved testimonials remain private and readable; saved designs, PDFs, consent requests and consent history are unavailable.',
      spotlight_consent_schema: 'Consent persistence is incomplete or damaged. Operator review is required; no consent state was assumed.',
      spotlight_revision_unavailable: 'Testimonial editing and download recording are not active. Saved testimonials remain readable.',
      spotlight_deletion_unavailable: 'Testimonial deletion is not active. Saved testimonials remain unchanged.',
      spotlight_template: 'Choose one of the available Settings templates.',
      spotlight_consent_limit: 'Select between 1 and 25 testimonials for one consent review.',
    };
    // Server-authored safe messages for presentation/consent conflicts only (bounded, plain text).
    const safe = typeof data?.error?.message === 'string' && response.status === 409
      && (record || path.startsWith('/consent-')) ? data.error.message.slice(0, 240) : '';
    throw Object.assign(new SessionError(messages[data?.error?.code] || safe
      || (file && response.status === 413 ? 'The image exceeds the permitted upload size (at most 5 MiB). Choose a smaller image.'
        : response.status === 422 ? 'Review patient, dosage, category, outcome, text, date and rating.'
        : response.status === 401 ? 'Session checked. Retry explicitly with the original account.'
          : response.status === 403 || response.status === 404 ? 'This record is unavailable to your current Doctor and patient assignment.'
            : 'Customer Spotlight is unavailable. Your draft is kept; retry explicitly.'), response.status),
    { code: data?.error?.code });
  }
  if (image) {
    if (!data.size || data.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(data.type)) throw new SessionError('Private image response was invalid.');
  } else if (!validSpotlightReply(path, data, { method, body, file, params })) {
    if (mutating) throw uncertain();
    throw new SessionError('Customer Spotlight returned an unreadable reply. Retry explicitly; your draft is kept.');
  }
  return data;
}

// Doctor creation support is deliberately separate from Admin master transport.
// Never replay a POST, including after renewal or a lost response.
export async function doctorPatientFormRequest(path, { body, params = {}, signal } = {}) {
  const create = path === '' && body !== undefined;
  if (!create && !(body === undefined && (path === '/language-choices' || /^\/postal\/[1-9][0-9]{5}$/.test(path)))) {
    throw new SessionError('Unsupported Doctor Patient request.');
  }
  const epoch = generation, owner = state.user?.id, doctor = state.user?.doctor_id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || !doctor || state.user?.id !== owner
        || state.user?.doctor_id !== doctor || state.user?.identity_kind !== 'doctor'
        || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your Doctor session changed. Sign in again before retrying.', 401);
    }
  };
  await sessionReady();
  check();
  let response, data;
  const uncertain = () => Object.assign(new SessionError(
    'Patient save could not be confirmed. Your draft is kept. Return to Patient Master and review saved records before starting another enrollment.',
  ), { ambiguous: true });
  try {
    response = await readFetch(`/api/v1/doctor/patients${path}?${new URLSearchParams(params)}`, {
      method: create ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(create ? { 'Content-Type': 'application/json' } : {}) },
      ...(create ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
    data = await response.json();
  } catch (cause) {
    if (create) throw uncertain();
    if (signal?.aborted) throw cause;
    throw new SessionError('Patient form assistance is unavailable. Your draft is kept. Retry explicitly.');
  }
  if (pending) await pending;
  try { check(); } catch (cause) { if (create) throw uncertain(); throw cause; }
  if (!response.ok) {
    if (create && response.status >= 500) throw uncertain();
    const code = data?.error?.code;
    const message = code === 'doctor_patient_assignment'
      ? 'Patient creation requires your active Doctor assignment with an active MR and Zone. Ask an administrator to review it.'
      : ['patient_duplicate', 'patient_conflict'].includes(code)
        ? 'This Patient identity conflicts with a saved record. Review Patient Master before retrying.'
        : code === 'patient_language' ? 'Select a current instructions language and retry.'
          : response.status === 401 ? 'Your session needs verification. Use the session retry before saving again.'
            : response.status === 403 ? 'This action requires your active saved Doctor identity.'
              : response.status === 422 ? 'Review the required fields, phone, email, date of birth and postal code.'
                : response.status === 429 ? 'PIN lookup limit reached. Retry later or use the geography catalogue.'
                  : 'Patient form assistance is unavailable. Your draft is kept. Retry explicitly.';
    const failure = new SessionError(message, response.status);
    if (create && response.status === 422 && Array.isArray(data?.error?.fields)) {
      const allowed = new Set(['name', 'gender', 'phone', 'dialCountry', 'email', 'dateOfBirth',
        'instructionsLanguage', 'status', 'addressLine1', 'addressLine2', 'landmark', 'pincode', 'city', 'state', 'country']);
      failure.fields = Object.fromEntries(data.error.fields.slice(0, 20).flatMap((item) => {
        const key = typeof item?.field === 'string' ? item.field.replace(/^body\./, '') : '';
        return allowed.has(key) ? [[key, 'Review this field and its required format.']] : [];
      }));
    }
    throw failure;
  }
  if (create && (response.status !== 201 || !data || typeof data.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(data.id)
      || typeof data.code !== 'string' || !/^PAT-\d{3,}$/.test(data.code))) throw uncertain();
  return data;
}

// Allergy Test scheduling for Doctor (own patients, linked MR) and MR (own schedules).
// Role and identity are captured at call time; mutations are never replayed here.
const ALLERGY_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function allergyScheduleRequest(path = '', { method = 'GET', body, params = {}, signal, file, binary = false } = {}) {
  const kind = state.user?.identity_kind;
  const confirmPath = /^\/([0-9a-f-]{36})\/(confirm|reject)$/i.exec(path);
  const lookup = /^\/requests\/([0-9a-f-]{36})$/i.exec(path);
  const detail = /^\/([0-9a-f-]{36})$/i.exec(path);
  const templates = /^\/([0-9a-f-]{36})\/templates(?:\/([0-9a-f-]{36})\/versions\/([1-9]\d{0,9}))?$/i.exec(path);
  const validTemplates = templates && ALLERGY_UUID.test(templates[1])
    && (!templates[2] || (ALLERGY_UUID.test(templates[2]) && Number(templates[3]) <= 2147483647));
  const templatePdf = /^\/([0-9a-f-]{36})\/templates\/([0-9a-f-]{36})\/versions\/([1-9]\d{0,9})\/pdf$/i.exec(path);
  const validTemplatePdf = templatePdf && ALLERGY_UUID.test(templatePdf[1]) && ALLERGY_UUID.test(templatePdf[2])
    && Number(templatePdf[3]) <= 2147483647;
  const action = /^\/([0-9a-f-]{36})\/(conducted|results|review|reports)$/i.exec(path);
  const source = /^\/([0-9a-f-]{36})\/reports\/([0-9a-f-]{36})\/source$/i.exec(path);
  const reconcileReport = /^\/([0-9a-f-]{36})\/reports\/([0-9a-f-]{36})\/reconcile$/i.exec(path);
  const validAction = action && ALLERGY_UUID.test(action[1]);
  const validSource = source && ALLERGY_UUID.test(source[1]) && ALLERGY_UUID.test(source[2]);
  const mutation = method === 'POST';
  const original = (
    (method === 'GET' && body === undefined && (path === '' || (kind === 'doctor' && (path === '/options' || (lookup && ALLERGY_UUID.test(lookup[1]))))))
    || (mutation && body && typeof body === 'object' && ((path === '' && kind === 'doctor') || (confirmPath && kind === 'mr' && ALLERGY_UUID.test(confirmPath[1])))));
  const resultRequest = method === 'GET' && body === undefined && (binary ? (validSource || validTemplatePdf) : validTemplates || (detail && ALLERGY_UUID.test(detail[1])));
  const resultWrite = mutation && validAction && !binary && (action[2] === 'reports'
    ? file instanceof Blob && body === undefined && ALLERGY_UUID.test(params.request_id || '')
    : !file && body && typeof body === 'object' && (action[2] !== 'review' || kind === 'doctor'));
  const reconcileWrite = mutation && !binary && !file && body && reconcileReport
    && ALLERGY_UUID.test(reconcileReport[1]) && ALLERGY_UUID.test(reconcileReport[2]);
  const ok = (kind === 'doctor' || kind === 'mr') && ((original && !file && !binary) || (resultRequest && !file) || resultWrite || reconcileWrite);
  if (!ok) throw new SessionError('Unsupported Allergy Test request.');
  const epoch = generation, owner = state.user?.id;
  const actor = kind === 'doctor' ? state.user?.doctor_id : state.user?.mr_id;
  const check = () => {
    signal?.throwIfAborted();
    const now = kind === 'doctor' ? state.user?.doctor_id : state.user?.mr_id;
    if (epoch !== generation || !owner || !actor || state.user?.id !== owner || state.user?.identity_kind !== kind
        || now !== actor || state.status !== 'authenticated' || !token) {
      throw new SessionError(`Your ${kind === 'doctor' ? 'Doctor' : 'MR'} session changed. Sign in again before retrying.`, 401);
    }
  };
  const uncertain = () => Object.assign(new SessionError(
    'The save could not be confirmed. Nothing was retried automatically. Check its status before acting again.'), { ambiguous: true });
  await sessionReady();
  check();
  let response, data;
  try {
    const qs = new URLSearchParams(params).toString();
    response = await readFetch(`/api/v1/allergy-tests${path}${qs ? `?${qs}` : ''}`, {
      method, credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(mutation ? { 'Content-Type': file ? 'application/pdf' : 'application/json' } : {}) },
      ...(mutation ? { body: file || JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(file ? 120000 : 20000)]) : AbortSignal.timeout(file ? 120000 : 20000),
    });
    data = response.ok && binary ? await response.blob() : await response.json().catch(() => null);
  } catch (cause) {
    if (mutation) throw uncertain();
    if (signal?.aborted) throw cause;
    throw new SessionError('Allergy Test schedules could not be loaded. Check your connection and retry.');
  }
  if (pending) await pending;
  try { check(); } catch (cause) { if (mutation) throw uncertain(); throw cause; }
  if (!response.ok) {
    if (mutation && (response.status >= 500 || response.status === 408)) throw uncertain();
    if (!mutation && response.status === 401) await verifySession(true, kind);
    const code = data?.error?.code;
    throw Object.assign(new SessionError(
      response.status === 401 ? 'Your session needs verification. Retry explicitly after it is checked.'
        : response.status === 403 ? 'This action requires your active saved identity.'
          : response.status === 503 ? (path === '/options'
            ? 'Booking options are unavailable. Eligibility has not been checked; this does not mean you have no eligible Patients or linked MR. Ask an administrator to review service availability, then Retry.'
            : 'Allergy Test scheduling is unavailable. Saved schedules could not be verified; this is not an empty calendar. Ask an administrator to review service availability, then Retry.')
            : response.status >= 500 ? 'Allergy Test scheduling encountered an unexpected service error. Retry explicitly; saved schedules and eligibility could not be verified.'
          : response.status === 409 ? (typeof data?.error?.message === 'string' ? data.error.message.slice(0, 240)
            : 'This request could not be accepted. Refresh the saved schedule and booking options before retrying.')
            : response.status === 422 ? (action ? 'Review names, non-negative decimal measurements, source references and the explicit review checkbox. Your draft is kept.' : 'Review the patient, MR, date and time. All are required.')
              : (data?.error?.message && typeof data.error.message === 'string' ? data.error.message.slice(0, 200) : 'The request could not be completed. Retry explicitly.'),
      response.status), { code });
  }
  if (binary && (!(data instanceof Blob) || data.type !== 'application/pdf' || !data.size || data.size > 10 * 1024 * 1024)) {
    throw new SessionError('Private report did not return a valid PDF response.');
  }
  return data;
}

// GET-only Doctor-self summary. No caller-selected owner or directory grant.
export async function doctorProfileRequest({ signal } = {}) {
  const epoch = generation, owner = state.user?.id, doctor = state.user?.doctor_id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || !doctor || state.user?.id !== owner
        || state.user?.doctor_id !== doctor || state.user?.identity_kind !== 'doctor'
        || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your Doctor session changed. Retry after signing in.', 401);
    }
  };
  await sessionReady();
  check();
  let response, data;
  try {
    response = await readFetch('/api/v1/doctor/profile', {
      credentials: 'same-origin', cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
    // Preserve HTTP failure status even when a proxy/service sends a non-JSON body.
    data = await response.json().catch(() => null);
  } catch {
    if (pending) await pending;
    check();
    throw new SessionError('Doctor Profile could not be loaded. Check your connection and retry.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'doctor');
    check();
    throw new SessionError(response.status === 401 ? 'Session checked. Retry loading Doctor Profile.'
      : response.status === 403 ? 'Doctor Profile requires your active saved Doctor identity.'
        : response.status === 404 ? 'Your saved Doctor Profile is unavailable. Ask an administrator to review your Doctor record, then retry.'
          : response.status === 503 && data?.error?.code === 'doctor_contacts_unavailable'
            ? 'Doctor Master contact storage is not active. Ask an administrator to review the staged Doctor website migration, then retry. No missing contacts have been assumed.'
          : response.status === 503 ? 'Doctor Profile is temporarily unavailable. Ask an administrator to review service availability, then retry. Your details and patient count have not been verified.'
            : response.status >= 500 ? 'Doctor Profile encountered a service error. Retry; if it continues, contact your administrator. No profile or patient count has been assumed.'
              : 'Doctor Profile could not be loaded. Please retry.', response.status);
  }
  const nullableText = (value) => value === null || typeof value === 'string';
  if (!data || !['name', 'email', 'phone'].every((key) => nullableText(data[key]))
      || !nullableText(data.website) || !Number.isSafeInteger(data.patientCount) || data.patientCount < 0
      || !(data.associatedMr === null || (data.associatedMr && nullableText(data.associatedMr.name)
        && typeof data.associatedMr.number === 'string'))) {
    throw new SessionError('Doctor Profile returned an unreadable response. Retry; if it continues, contact your administrator. Your details and patient count have not been verified.');
  }
  return data;
}

// GET-only Doctor-self listing. No directory permissions or actor selectors.
export async function doctorPatientsRequest({ limit = 25, offset = 0, query = '', signal } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100
      || !Number.isInteger(offset) || offset < 0 || offset > 1000000
      || typeof query !== 'string' || query.length > 200) {
    throw new SessionError('Invalid Patients page.');
  }
  const epoch = generation;
  const owner = state.user?.id;
  const doctor = state.user?.doctor_id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || !doctor || state.user?.id !== owner
        || state.user?.doctor_id !== doctor || state.user?.identity_kind !== 'doctor'
        || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your Doctor session changed. Sign in again before retrying.', 401);
    }
  };
  await sessionReady();
  check();
  const params = new URLSearchParams({ limit, offset });
  const trimmed = query.trim();
  if (trimmed) params.set('query', trimmed);
  let response, data;
  try {
    response = await readFetch(`/api/v1/doctor/patients?${params}`, {
      credentials: 'same-origin', cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
    data = await response.json();
  } catch (error) {
    if (pending) await pending;
    check();
    throw new SessionError('Patients could not be loaded. Check your connection and retry.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'doctor');
    check();
    throw new SessionError(response.status === 401 ? 'Session checked. Retry loading Patients.'
      : response.status === 403 ? 'Patients requires your active saved Doctor identity.'
      : response.status === 422 && typeof (data?.error?.message || data?.detail) === 'string'
        ? (data?.error?.message || data?.detail)
      : 'Patients could not be loaded. Please retry.', response.status);
  }
  if (!data || !Array.isArray(data.items) || data.limit !== limit || data.offset !== offset
      || !Number.isSafeInteger(data.total) || data.total < 0 || data.items.length > limit
      || data.items.length > Math.max(0, data.total - offset)
      || new Set(data.items.map((item) => item?.id)).size !== data.items.length
      || data.items.some((item) => typeof item?.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(item.id)
        || typeof item.code !== 'string' || !item.code || typeof item.name !== 'string' || !item.name
        || !['male', 'female', 'other', 'prefer not to say'].includes(item.gender)
        || !['active', 'inactive'].includes(item.status)
        || typeof item.isItPatient !== 'boolean')) {
    throw new SessionError('Patients returned an invalid response. Please retry.');
  }
  return data;
}

export async function doctorPatientDetailRequest(patientId, { signal } = {}) {
  if (typeof patientId !== 'string' || !/^[0-9a-f-]{36}$/i.test(patientId)) {
    throw new SessionError('Invalid patient ID.', 422);
  }
  const epoch = generation;
  const owner = state.user?.id;
  const doctor = state.user?.doctor_id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || !doctor || state.user?.id !== owner
        || state.user?.doctor_id !== doctor || state.user?.identity_kind !== 'doctor'
        || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your Doctor session changed. Sign in again before retrying.', 401);
    }
  };
  await sessionReady();
  check();
  let response, data;
  try {
    response = await readFetch(`/api/v1/doctor/patients/${encodeURIComponent(patientId)}`, {
      credentials: 'same-origin', cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
    data = await response.json().catch(() => null);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (pending) await pending;
    check();
    throw new SessionError('Patient could not be loaded. Check your connection and retry.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'doctor');
    check();
    throw new SessionError(response.status === 401 ? 'Session checked. Retry loading patient.'
      : response.status === 404 ? 'Patient is not available for your current assignment.'
      : (data?.error?.message || data?.detail || 'Patient could not be loaded.'), response.status);
  }
  if (!data || typeof data.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(data.id)
      || typeof data.code !== 'string' || !data.code || typeof data.name !== 'string' || !data.name
      || !['male', 'female', 'other', 'prefer not to say'].includes(data.gender)
      || !['active', 'inactive'].includes(data.status)
      || typeof data.isItPatient !== 'boolean') {
    throw new SessionError('Patient lookup returned an invalid response.');
  }
  return data;
}

export async function doctorPatientStatusRequest(patientId, status) {
  if (typeof patientId !== 'string' || !/^[0-9a-f-]{36}$/i.test(patientId)
      || !['active', 'inactive'].includes(status)) {
    throw new SessionError('Invalid patient status update.', 422);
  }
  const epoch = generation;
  const owner = state.user?.id;
  const doctor = state.user?.doctor_id;
  const check = () => {
    if (epoch !== generation || !owner || !doctor || state.user?.id !== owner
        || state.user?.doctor_id !== doctor || state.user?.identity_kind !== 'doctor'
        || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your Doctor session changed. Sign in again before retrying.', 401);
    }
  };
  await sessionReady();
  check();
  let response, data;
  try {
    response = await readFetch(`/api/v1/doctor/patients/${encodeURIComponent(patientId)}/status`, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
      signal: AbortSignal.timeout(15000),
    });
    data = await response.json().catch(() => null);
  } catch {
    if (pending) await pending;
    check();
    throw new SessionError('Patient status could not be updated. Check your connection and retry.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'doctor');
    check();
    throw new SessionError(response.status === 401 ? 'Session checked. Retry updating patient status.'
      : response.status === 404 ? 'Patient is no longer assigned to you.'
      : (data?.error?.message || data?.detail || 'Patient status could not be updated.'), response.status);
  }
  if (!data || data.id !== patientId || !['active', 'inactive'].includes(data.status)) {
    throw new SessionError('Patient status returned an invalid response.');
  }
  return data;
}

// Doctor-self My Day transport. Writes are versioned and never replayed here.
export async function doctorMyDayRequest(path = '', { body, params = {}, signal } = {}) {
  const writing = body !== undefined;
  const patient = /^\/patients\/[0-9a-f-]{36}$/i.test(path);
  const marking = /^\/patients\/[0-9a-f-]{36}\/not-responding$/i.test(path);
  if (!(writing ? patient || marking : path === '' || patient)) throw new SessionError('Unsupported My Day request.');
  const epoch = generation, owner = state.user?.id, doctor = state.user?.doctor_id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || !doctor || state.user?.id !== owner
        || state.user?.doctor_id !== doctor || state.user?.identity_kind !== 'doctor'
        || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your Doctor session changed. Sign in again before retrying.', 401);
    }
  };
  await sessionReady();
  check();
  const query = new URLSearchParams(params).toString();
  let response, data;
  try {
    response = await readFetch(`/api/v1/doctor/my-day${path}${query ? `?${query}` : ''}`, {
      method: writing ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(writing ? { 'Content-Type': 'application/json' } : {}) },
      ...(writing ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
    });
    data = await response.json();
  } catch (cause) {
    if (signal?.aborted) throw cause;
    if (pending) await pending;
    check();
    throw new SessionError(writing ? 'The save could not be confirmed. Reload the dates to check before retrying.'
      : 'My Day could not be loaded. Check your connection and retry.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'doctor');
    check();
    throw Object.assign(new SessionError(
      response.status === 401 ? 'Session checked. Retry explicitly.'
        : data?.error?.message || (writing ? 'The change could not be saved.' : 'My Day could not be loaded.'),
      response.status,
    ), { code: data?.error?.code });
  }
  if (!data || typeof data !== 'object' || (path === '' && (!data.sections || typeof data.today !== 'string'))
      || (path !== '' && !Number.isSafeInteger(data.version))) {
    throw new SessionError('My Day returned an unreadable response. Reload before acting.');
  }
  return data;
}

// GET-only private Doctor Dashboard transport; reporting details have a separate
// allowlisted endpoint and continue to rely on server-side current assignment.
export async function doctorDashboardRequest(path = '', { params = {}, signal } = {}) {
  const isoDate = /^\d{4}-\d{2}-\d{2}$/;
  const customRangeValid = params.period === 'custom'
    ? typeof params.start === 'string' && isoDate.test(params.start)
      && typeof params.end === 'string' && isoDate.test(params.end)
      && params.start <= params.end
    : params.start === undefined && params.end === undefined;
  if (!['', '/details'].includes(path) || !['30d', '3m', '12m', 'custom'].includes(params.period)
      || !customRangeValid
      || (path === '/details' && (!['registrations', 'response', 'followUps', 'allergyTests', 'age', 'gender'].includes(params.kind)
        || typeof params.bucket !== 'string' || !params.bucket || params.bucket.length > 40))
      || (path === '' && (params.kind !== undefined || params.bucket !== undefined))) {
    throw new SessionError('Unsupported Doctor Dashboard request.');
  }
  const epoch = generation, owner = state.user?.id, doctor = state.user?.doctor_id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || !doctor || state.user?.id !== owner
        || state.user?.doctor_id !== doctor || state.user?.identity_kind !== 'doctor'
        || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your Doctor session changed. Sign in again before retrying.', 401);
    }
  };
  await sessionReady();
  check();
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  });
  let response, data;
  try {
    response = await readFetch(`/api/v1/doctor/dashboard${path}?${query}`, {
      credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
    });
    data = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    if (pending) await pending;
    check();
    throw new SessionError('Doctor Dashboard could not be loaded. Retry explicitly.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'doctor');
    check();
    const message = data?.error?.message || (typeof data?.detail === 'string' ? data.detail : null);
    throw Object.assign(new SessionError(response.status === 401
      ? 'Session checked. Retry loading the Doctor Dashboard.'
      : message || 'Doctor Dashboard could not be loaded. Retry explicitly.', response.status),
    { code: data?.error?.code });
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)
      || (path === '' && (!data.period || !data.coverage || !data.summary))
      || (path === '/details' && (!Array.isArray(data.items) || typeof data.hasMore !== 'boolean'))) {
    throw new SessionError('Doctor Dashboard returned an unreadable response. Reload before retrying.');
  }
  return data;
}

export async function doctorFollowUpsRequest(path = '', { method = 'GET', body, params = {}, signal } = {}) {
  const isStatus = /^\/[0-9a-f-]{36}\/status$/i.test(path);
  const ok = (path === '' && (method === 'GET' || method === 'POST')) || (isStatus && method === 'PATCH');
  if (!ok) throw new SessionError('Unsupported Follow-ups request.');
  const epoch = generation;
  const owner = state.user?.id;
  const doctor = state.user?.doctor_id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || !doctor || state.user?.id !== owner
        || state.user?.doctor_id !== doctor || state.user?.identity_kind !== 'doctor'
        || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your Doctor session changed. Sign in again before retrying.', 401);
    }
  };
  await sessionReady();
  check();
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const queryText = qs.toString();
  let response, data;
  try {
    response = await readFetch(`/api/v1/doctor/follow-ups${path}${queryText ? `?${queryText}` : ''}`, {
      method, credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
    });
    data = await response.json().catch(() => null);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (pending) await pending;
    check();
    throw new SessionError(method === 'GET' ? 'Follow-ups could not be loaded. Retry explicitly.' : 'Follow-up request could not be completed. Retry explicitly.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'doctor');
    check();
    const msg = data?.error?.message || (typeof data?.detail === 'string' ? data.detail : null);
    throw Object.assign(new SessionError(
      response.status === 401 ? 'Session checked. Retry explicitly.'
        : msg || (method === 'GET' ? 'Follow-ups could not be loaded.' : 'Follow-up could not be saved.'),
      response.status,
    ), { code: data?.error?.code });
  }
  return data;
}

// Read-only MR reporting. Direct reports are server-derived aggregates only;
// these exact paths never accept a workspace selector or write method.
export async function mrSalesRequest(path = '', { params = {}, signal } = {}) {
  if (!['', '/years', '/dashboard', '/doctor-payments', '/direct-reports', '/direct-reports/availability'].includes(path)
    && !/^\/direct-reports\/[0-9a-f-]{36}\/orders$/i.test(path)) throw new SessionError('Unsupported sales report.');
  const epoch = generation;
  const scope = contactReadScope();
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || scope !== contactReadScope() || state.status !== 'authenticated' || !token
      || state.user?.identity_kind !== 'mr' || !state.user?.mr_id) {
      throw new SessionError('Your MR session changed. Retry after signing in.', 401);
    }
  };
  await sessionReady();
  check();
  let response, data;
  try {
    response = await readFetch(`/api/v1/mr/sales-achievement${path}?${new URLSearchParams(params)}`, {
      credentials: 'same-origin', cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
    });
    data = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SessionError('Sales achievement could not be loaded. Refresh or retry; no estimates are shown.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'mr');
    throw new SessionError(response.status === 401 ? 'Session checked. Retry explicitly.'
      : response.status === 403 ? 'Sales achievement requires your active saved MR identity.'
      : data?.error?.code === 'mr_sales_limit' ? 'This period exceeds the safe 20,000-order reporting limit. Select a quarter. No partial achievement is shown.'
      : data?.error?.code === 'mr_dashboard_limit' ? 'Full-year achievement exceeds the safe 20,000-order limit. Use Targets for a shorter period. No partial dashboard is shown.'
      : data?.error?.code === 'mr_reports_limit' ? 'This reporting page exceeds the safe read limit. Select a quarter; no partial totals are shown.'
      : data?.error?.code === 'mr_report_not_found' ? 'This MR no longer reports to you. Refresh the page.'
      : path.startsWith('/direct-reports') ? 'Reporting MRs are unavailable. Refresh or retry; no estimates are shown.'
      : path === '/dashboard' ? 'Dashboard is unavailable. Refresh or retry; failures are not shown as zero.'
      : 'Sales achievement is unavailable. Refresh or retry; no estimates are shown.', response.status);
  }
  return data;
}

// Super Admin reports: listing/options reads and a server-built export.
// `body` is only the export selection; nothing here writes orders.
export const orderDetailsRequest = (path, options) => adminReportRequest({ resource: 'report_order_details', slug: 'order-details', title: 'Order Details', subject: 'Order details' }, path, options);
export const mrReportRequest = (path, options) => adminReportRequest({ resource: 'report_mr', slug: 'mr-report', title: 'MR Report', subject: 'MR Report' }, path, options);
export const salesTargetReportRequest = (path, options) => adminReportRequest({ resource: 'report_sales_target', slug: 'sales-target-report', title: 'Sales Target Report', subject: 'Sales Target Report' }, path, options);
export const mrMiniDashboardRequest = (path, options) => adminReportRequest({ resource: 'report_mr_dashboard', slug: 'mr-mini-dashboard', title: 'MR Mini Dashboard', subject: 'MR Mini Dashboard' }, path, options);
export const doctorsReportRequest = (path, options) => adminReportRequest({ resource: 'report_doctors', slug: 'doctors-report', title: 'Doctors Report', subject: 'Doctors Report' }, path, options);
export const kitReportRequest = (path, options) => adminReportRequest({ resource: 'report_kit', slug: 'kit-report', title: 'KIT Report', subject: 'KIT Report' }, path, options);
export const territorySalesReportRequest = (path, options) => adminReportRequest({ resource: 'report_territory_sales', slug: 'territory-sales-report', title: 'Territory Sales Summary', subject: 'Territory Sales Summary' }, path, options);
export const allergenDemandReportRequest = (path, options) => adminReportRequest({ resource: 'report_allergen_demand', slug: 'allergen-demand-report', title: 'Monthly Allergen Demand Report', subject: 'The report' }, path, options);
export const profitLossReportRequest = (path, options) => adminReportRequest({ resource: 'report_profit_loss', slug: 'profit-loss-report', title: 'Profit & Loss Report', subject: 'Profit & Loss Report' }, path, options);
export const inventoryReportRequest = (report, path, options) => adminReportRequest({ resource: REPORT_SLUG_RESOURCES[`inventory/${report}`], slug: `inventory-reports/${report}`, title: 'Inventory Reports', subject: 'The report' }, path, options);
export const transactionReportRequest = (path, options) => adminReportRequest({ resource: 'report_transactions', slug: 'transaction-report', title: 'Transaction Report', subject: 'Transaction Report' }, path, options);
export const doctorLedgerRequest = (path, options) => adminReportRequest({ resource: 'report_doctor_ledger', slug: 'doctor-ledger', title: 'Doctor Ledger Report', subject: 'Doctor Ledger' }, path, options);
export const mrLedgerRequest = (path, options) => adminReportRequest({ resource: 'report_mr_ledger', slug: 'mr-ledger', title: 'MR Ledger Report', subject: 'MR Ledger' }, path, options);
export const outstandingPaymentsRequest = (path, options) => adminReportRequest({ resource: 'report_outstanding', slug: 'outstanding-payments', title: 'Outstanding Payments', subject: 'Outstanding Payments', detail: /^\/mr\/(none|[0-9a-f-]{36})$/ }, path, options);
export const mrDiscountReportRequest = (path, options) => adminReportRequest({ resource: 'report_mr_discount', slug: 'mr-discount-report', title: 'MR Discount Report', subject: 'MR Discount Report', detail: /^\/mr\/(none|[0-9a-f-]{36})$/ }, path, options);

export const gstReportRequest = (path, options) => adminReportRequest({ resource: 'report_gst', slug: 'gst-report', title: 'GST Report', subject: 'GST Report', detail: /^\/(sales|purchases)$/ }, path, options);

async function adminReportRequest({ resource, slug, title, subject, detail }, path = '', { params = {}, body, signal } = {}) {
  if (!(['', '/options', '/export'].includes(path) || detail?.test(path)) || (path === '/export') !== (body !== undefined)) {
    throw new SessionError('Unsupported report operation.');
  }
  const download = path === '/export';
  const identity = reportingIdentityGuard();
  const check = () => {
    signal?.throwIfAborted();
    identity();
    if (!(download ? hasCapability(state.user, resource, 'export') : canReadResource(state.user, resource)) || !token) {
      throw new SessionError(`${title} permission is not granted.`, 403);
    }
  };
  await sessionReady();
  check();
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => { if (value !== '' && value != null) search.set(key, String(value)); });
  const downloadKey = download ? `${slug}/${JSON.stringify(body)}` : '';
  const initiation = download ? (serverInitiations.get(downloadKey) || crypto.randomUUID()) : null;
  if (download) serverInitiations.set(downloadKey, initiation);
  let response, data;
  try {
    response = await readFetch(`/api/v1/admin/${slug}${path}${search.size ? `?${search}` : ''}`, {
      method: download ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(download ? {
        'Content-Type': 'application/json', 'X-Download-Initiation': initiation, 'X-Evexia-Export-Theme': readAdminTheme(),
        'X-Evexia-Export-Display': exportPreferenceHeader(captureExportPreferences()),
      } : {}) },
      ...(download ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(90000)]) : AbortSignal.timeout(90000),
    });
    data = response.ok && download ? await response.blob() : await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SessionError(download ? 'Export failed. No file was released. Retry.' : `${subject} could not be loaded. Retry.`);
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'admin');
    throw new SessionError(response.status === 401 ? 'Session checked. Retry.'
// refused_by: statement_fold · collision: `: typeof data?.error?.message === 'string' && (response.status …`
      : typeof data?.error?.message === 'string' && (response.status !== 422 || /^(order_details|mr_report|transaction_report|doctors_report|sales_target_report|profit_loss_report|outstanding_payments|mr_discount_report|doctor_ledger|mr_ledger|gst_report|kit_report|territory_sales_report|allergen_demand|inventory_report|settlement_)/.test(data.error.code)) ? data.error.message
        : download ? 'Export failed. No file was released.' : `${subject} could not be loaded. Retry.`, response.status);
  }
  if (download) {
    if (!/^[0-9a-f-]{36}$/i.test(response.headers.get('X-Download-Log') || '')) throw new SessionError('Download logging could not be confirmed. No file was released. Retry.');
    serverDownloads.set(data, identity); serverInitiations.delete(downloadKey);
  }
  return data;
}

// GET-only global reporting. Keep separate from both MR-self requests and the
// mutation-capable master clients; generation guards cover same-user re-login.
export async function adminDashboardRequest(path, { params = {}, signal } = {}) {
  if (!['/report', '/options'].includes(path)) throw new SessionError('Unsupported dashboard report.');
  const epoch = generation;
  const owner = state.user?.id;
  const scope = contactReadScope();
  const check = () => {
    signal?.throwIfAborted();
    if (!canReadResource(state.user, 'dashboard') && !(path === '/options' && params.resource === 'zones'
        && canReadResource(state.user, 'report_upcoming_dosage'))) {
      throw new SessionError('Dashboard read permission is not granted.', 403);
    }
    if (epoch !== generation || !owner || state.user?.id !== owner
        || scope !== contactReadScope() || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your session changed. Sign in again before retrying.', 401);
    }
  };
  await sessionReady();
  check();
  let response, data;
  try {
    response = await readFetch(`/api/v1/admin/dashboard${path}?${new URLSearchParams(params)}`, {
      credentials: 'same-origin', cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45000)]) : AbortSignal.timeout(45000),
    });
    data = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SessionError('Dashboard could not be loaded. Retry; no estimates are shown.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'admin');
    throw new SessionError(response.status === 403 ? 'Dashboard read permission is not granted.'
      : response.status === 401 ? 'Session checked. Retry explicitly.'
      : response.status === 422 ? 'These reporting filters could not be accepted. Review them and retry.'
      : data?.error?.code === 'mr_dashboard_status' ? 'An order has an unsupported saved status. No incomplete counts are shown.'
      : 'Dashboard is unavailable. Retry; failures are not shown as zero.', response.status);
  }
  return data;
}

// Talk to Data chats (permitted staff) and its Super Admin usage log. Questions
// are never replayed: a lost reply may already be saved in the chat history.
export async function talkToDataRequest(path, { params = {}, body, signal } = {}) {
  const id = '[0-9a-f-]{36}';
  const log = path === '/log' || path === '/log/users';
  const allowed = body === undefined
    ? log || new RegExp(`^/(?:status|chats|chats/${id})$`).test(path)
    : new RegExp(`^/(?:questions|chats/${id}/(?:archive|delete))$`).test(path);
  if (!allowed) throw new SessionError('Unsupported Talk to Data operation.');
  const epoch = generation;
  const owner = state.user?.id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || state.user?.id !== owner || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your session changed. Sign in again before retrying.', 401);
    }
    if (log ? !hasCapability(state.user, 'talk_to_data_log', 'view') : !hasCapability(state.user, 'talk_to_data', 'use')) {
      throw new SessionError('Talk to Data permission is not granted.', 403);
    }
  };
  if (pending) await pending;
  else if (state.status === 'authenticated' && Date.now() >= expiresAt) await verifySession(true, 'admin');
  check();
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => { if (value !== '' && value != null) search.set(key, String(value)); });
  let response, data;
  try {
    response = await fetch(`/api/v1/admin/talk-to-data${path}${search.size ? `?${search}` : ''}`, {
      method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(90000)]) : AbortSignal.timeout(90000),
    });
    data = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SessionError(path === '/questions'
      ? 'The reply was not received. Check chat history before asking again.'
      : 'Talk to Data could not be loaded. Retry.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'admin');
    throw new SessionError(response.status === 401 ? 'Session checked. Retry.'
      : response.status === 403 ? 'Talk to Data permission is not granted.'
      : typeof data?.error?.code === 'string' && data.error.code.startsWith('talk_') && typeof data.error.message === 'string'
        && response.status < 500 ? data.error.message
      : 'Talk to Data is temporarily unavailable. Please try again.', response.status);
  }
  return data;
}

// Super Admin Upcoming Dosage Notifications report: one read and one file export.
export async function upcomingDosageRequest({ params = {}, signal, exportDisplay } = {}) {
  const download = Boolean(params.format);
  const epoch = generation;
  const owner = state.user?.id;
  const check = () => {
    signal?.throwIfAborted();
    if (!(download ? hasCapability(state.user, 'report_upcoming_dosage', 'export')
      : canReadResource(state.user, 'report_upcoming_dosage'))) throw new SessionError('Report permission is not granted.', 403);
    if (epoch !== generation || !owner || state.user?.id !== owner || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your session changed. Sign in again before retrying.', 401);
    }
  };
  await sessionReady();
  check();
  const guard = download ? reportingIdentityGuard() : null;
  let response, data;
  try {
    response = await readFetch(`/api/v1/admin/reports/upcoming-dosage${download ? '/export' : ''}?${new URLSearchParams(params)}`, {
      credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(download ? {
        'X-Download-Initiation': crypto.randomUUID(), 'X-Evexia-Export-Theme': readAdminTheme(),
        'X-Evexia-Export-Display': exportDisplay,
      } : {}) },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(90000)]) : AbortSignal.timeout(90000),
    });
    data = response.ok && download ? await response.blob() : await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SessionError(download ? 'Export did not complete. No file was released. Retry.' : 'The report could not be loaded. Retry.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'admin');
    throw new SessionError(data?.error?.message || (response.status === 403 ? 'Report permission is not granted.'
      : download ? 'Export failed. No file was released. Retry.' : 'The report could not be loaded. Retry.'), response.status);
  }
  if (!download) return data;
  if (!/^[0-9a-f-]{36}$/i.test(response.headers.get('X-Download-Log') || '')) {
    throw new SessionError('Download logging could not be confirmed. No file was released. Retry.');
  }
  serverDownloads.set(data, guard);
  return { blob: data, count: Number(response.headers.get('X-Export-Rows')) };
}

// Booster reporting transport. Authorization remains server-owned; this client
// only binds requests to the active portal session and preserves repeated filters.
export async function boosterRequest(path, { params = {}, method = 'GET', body, signal, binary = false, exportDisplay } = {}) {
  const allowed = new Set([
    '/api/v1/admin/reports/upcoming-dosage',
    '/api/v1/admin/reports/upcoming-dosage/mrs',
    '/api/v1/admin/reports/booster-conversions',
    '/api/v1/admin/reports/booster-conversions/drilldown',
    '/api/v1/mr/booster-notifications',
    '/api/v1/mr/booster-notifications/scope',
    '/api/v1/mr/booster-notifications/mrs',
    '/api/v1/mr/booster-notifications/conversions',
    '/api/v1/mr/booster-notifications/conversions/drilldown',
  ]);
  const stopPath = /^\/api\/v1\/mr\/booster-notifications\/[0-9a-f-]{36}\/stop$/i.test(path);
  const stop = method === 'POST' && stopPath && body && typeof body === 'object'
    && /^[0-9a-f-]{36}$/i.test(body.source_order_id || '');
  const exportPath = path === '/api/v1/admin/reports/upcoming-dosage/export'
    || path === '/api/v1/admin/reports/booster-conversions/export'
    || path === '/api/v1/mr/booster-notifications/conversions/export';
  const rowExport = method === 'POST' && binary && body && typeof body === 'object'
    && path === '/api/v1/admin/reports/upcoming-dosage/export';
  if (!(method === 'GET' && (allowed.has(path) || exportPath) || stop || rowExport)
      || (binary && !(method === 'GET' && exportPath || rowExport))) {
    throw new SessionError('Unsupported booster report request.');
  }
  const epoch = generation, owner = state.user?.id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || state.user?.id !== owner
        || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your session changed. Sign in again before retrying.', 401);
    }
  };
  await sessionReady();
  check();
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    (Array.isArray(value) ? value : [value]).forEach((entry) => query.append(key, String(entry)));
  });
  let response, data;
  try {
    response = await readFetch(`${path}${query.size ? `?${query}` : ''}`, {
      method, credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(binary ? { 'X-Download-Initiation': crypto.randomUUID(), 'X-Evexia-Export-Theme': readAdminTheme(),
          ...(exportDisplay ? { 'X-Evexia-Export-Display': exportDisplay } : {}) } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(90000)]) : AbortSignal.timeout(90000),
    });
    data = response.ok && binary ? await response.blob() : await response.json().catch(() => null);
  } catch (cause) {
    if (signal?.aborted) throw cause;
    throw new SessionError('Booster reporting is unavailable. Retry; no missing results have been assumed.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true);
    throw new SessionError(response.status === 403
      ? 'This booster reporting action is not available for your current account.'
      : data?.error?.message || 'Booster reporting is unavailable. Retry explicitly.', response.status);
  }
  if (binary) {
    if (!(data instanceof Blob) || !data.size) throw new SessionError('The export response was empty. No file was released.');
    if (!/^[0-9a-f-]{36}$/i.test(response.headers.get('X-Download-Log') || '')) throw new SessionError('Download logging could not be confirmed. No file was released.');
    const guard = reportingIdentityGuard();
    serverDownloads.set(data, guard);
    return { blob: data, count: Number(response.headers.get('X-Export-Rows')) };
  }
  return data;
}

// Mirrors the server grants; first-time library setup stays with the Super Admin.
function stellergoAllowed(user, path, body, file) {
  const any = (...actions) => actions.some((action) => hasCapability(user, 'stellergo', action));
  if (path.startsWith('/allergens/seed')) return isSuperAdminIdentity(user);
  if (path === '/allergens/export') return any('export');
  if (/^\/allergens\/import\//.test(path)) return any('import');
  if (path === '/name-suggestions') return any('add', 'edit');
  if (body === undefined && file === undefined) return canReadResource(user, 'stellergo');
  if (/\/(?:visibility|status)$/.test(path)) return any('status');
  if (/\/pdf(?:\/failure)?$/.test(path)) return any('add', 'edit', 'export');
  if (/\/photos$/.test(path)) return any('add', 'edit');
  return any((body?.expected_version || body?.expected_revision) ? 'edit' : 'add');
}

// Private template assets intentionally do not use order/patient file transports.
export async function stellergoRequest(path = '', { body, file, params = {}, signal, image = false, pdf = false, transfer = false } = {}) {
  if (!/^(?:|\/name-suggestions|\/zones|\/languages(?:\/labels)?|\/allergens(?:\/seed(?:\/step)?|\/languages|\/zones|\/export|\/import\/(?:sample|review|commit)|\/[0-9a-f-]{36}(?:\/status|\/photos(?:\/[0-9a-f-]{36})?)?)?|\/[0-9a-f-]{36}(?:\/photos(?:\/[0-9a-f-]{36})?|\/visibility|\/versions\/[1-9][0-9]{0,8}\/pdf(?:\/failure)?)?)$/.test(path)) {
    throw new SessionError('Unsupported template operation.');
  }
  const epoch = generation;
  const owner = state.user?.id;
  const check = () => {
    signal?.throwIfAborted();
    if (!stellergoAllowed(state.user, path, body, file)) throw new SessionError('Stellergo Kit Test permission is not granted.', 403);
    if (epoch !== generation || !owner || state.user?.id !== owner || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your session changed. Sign in before retrying.', 401);
    }
  };
  await sessionReady();
  check();
  const posting = body !== undefined || file !== undefined;
  const writing = posting && path !== '/name-suggestions' && path !== '/allergens/import/review';
  let response, data;
  try {
    response = await readFetch(`/api/v1/admin/stellergo${path}?${new URLSearchParams(params)}`, {
      method: posting ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(transfer ? { 'X-Evexia-Export-Theme': readAdminTheme() } : {}), ...(file ? { 'Content-Type': path.startsWith('/allergens/import/') ? 'application/octet-stream' : file.type } : body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: file || (body !== undefined ? JSON.stringify(body) : undefined),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000),
    });
    data = response.ok && (image || pdf || transfer) ? await response.blob() : await response.json();
  } catch (cause) {
    check();
    const error = new SessionError(writing
      ? 'Save outcome is unknown. Your draft is preserved. Inspect saved templates before retrying; do not repeat this save blindly.'
      : path === '/name-suggestions' ? 'Translation suggestions could not be loaded. Nothing was saved; enter names manually or retry explicitly.'
        : 'Template content could not be loaded. Check the connection and retry.');
    error.ambiguous = writing;
    throw error;
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'admin');
    const fields = data?.error?.fields;
    const message = Array.isArray(fields) && fields.length
      ? fields.map((v) => `${v.field}: ${v.message}`).join(' ')
      : data?.error?.message || 'Template request failed. Preserve your draft and retry explicitly.';
    const error = new SessionError(message, response.status);
    error.ambiguous = writing && response.status >= 500;
    throw error;
  }
  if (image && !['image/jpeg', 'image/png', 'image/webp'].includes(data.type)) {
    throw new SessionError('Photograph response was not a verified image.');
  }
  if (pdf && data.type !== 'application/pdf') {
    throw new SessionError('Stored PDF response was not a PDF document.');
  }
  if (transfer && (!data.size || data.size > 2 * 1024 * 1024 ||
      !(params.format === 'csv' ? /^text\/csv(?:;|$)/.test(data.type)
        : data.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))) {
    throw new SessionError('Library transfer response was not a bounded CSV or XLSX file. No file was released.');
  }
  return data;
}

// A user ID alone does not distinguish privileged reads from MR-scoped reads.
export const contactReadScope = (user = state.user) => JSON.stringify([
  user?.id ?? null, user?.identity_kind ?? null, user?.mr_id ?? null,
]);

export function forgetSessionAfterPasswordReset() {
  restorationAllowed = false;
  clear('Your password was reset. Please sign in again.');
  channel?.postMessage({ type: 'identity-changed' });
}

function clear(message = '', notice = null) {
  generation += 1;
  serverInitiations.clear();
  token = null;
  expiresAt = 0;
  renewal = null;
  renewAt = Infinity;
  renewalRequired = false;
  clearTimeout(expiryTimer);
  publish({ status: 'anonymous', user: null, message, notice });
}

if (channel) channel.onmessage = ({ data }) => {
  if (data?.type === 'signed-out' || data?.type === 'identity-changed') {
    restorationAllowed = false;
    clear('Your session changed in another tab. Please log in again.');
  }
};
if (typeof window !== 'undefined') {
  const recheck = () => {
    // Fresh-token focus changes must not unmount forms or discard local drafts.
    // Route changes verify /me; renewal itself never blocks the workspace.
    if (renewalRequired || Date.now() >= expiresAt - renewalMargin) void renewSession();
  };
  window.addEventListener('focus', recheck);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) recheck(); });
}

async function cookieLock(work) {
  // Rotating cookies are shared across tabs. An in-tab mutex alone is unsafe.
  if (!globalThis.navigator?.locks) {
    throw new SessionError('Secure sign-in requires a browser with Web Locks support. Use a current browser over HTTPS.');
  }
  return navigator.locks.request(LOCK_NAME, work);
}

async function request(path, body, bearer) {
  let response;
  try {
    response = await fetch(`${AUTH_URL}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      // A rotation must reach the cookie jar even if the page reloads or closes;
      // otherwise the next load resends a used token and the session is revoked.
      ...(path === '/refresh' ? { keepalive: true } : {}),
      signal: AbortSignal.timeout(path === '/refresh' ? REFRESH_TIMEOUT_MS : 15000),
    });
  } catch {
    throw new SessionError('Unable to reach the sign-in service. Check your connection and try again.');
  }
  if (!response.ok) {
    const message = response.status === 429 ? 'Too many attempts. Try again later.'
      : response.status === 401 ? 'Invalid credentials or expired session.'
      : response.status === 403 ? 'This account does not have Admin access.'
      : 'The sign-in service is unavailable. Try again later.';
    // Ignore arbitrary response text and reasons on login failures. The hint
    // is not authorization and is displayed only for a previously verified tab.
    const replaced = response.status === 401 && ['/me', '/refresh'].includes(path)
      && response.headers.get('X-Session-Reason') === 'replaced';
    const failure = new SessionError(message, response.status, replaced);
    failure.terminal = response.status === 401 && ['/me', '/refresh'].includes(path)
      && ['replaced', 'invalid'].includes(response.headers.get('X-Session-Reason'));
    throw failure;
  }
  if (response.status === 204) return null;
  try { return await response.json(); }
  catch { throw new SessionError('The sign-in service returned an invalid response.'); }
}

const portalOf = (user) => (['mr', 'doctor'].includes(user?.identity_kind) ? user.identity_kind : 'admin');

// Verified MR identity from the database /me response: never admin, staff or permissions.
function safeMr(user) {
  if (user && typeof user.id === 'string' && user.identity_kind === 'mr' && user.system_role === 'mr'
      && typeof user.mr_id === 'string' && /^[0-9a-f-]{36}$/i.test(user.mr_id)
      && Array.isArray(user.permissions) && user.permissions.length === 0) {
    return Object.freeze({ id: user.id, mr_id: user.mr_id, email: user.email ?? null, username: user.username ?? null, display_name: displayDetail(user.display_name), system_role: 'mr', identity_kind: 'mr', permissions: Object.freeze([]) });
  }
  throw new SessionError('This account does not have MR access.', 403);
}
function safeDoctor(user) {
  if (user && typeof user.id === 'string' && user.identity_kind === 'doctor' && user.system_role === 'doctor'
      && typeof user.doctor_id === 'string' && /^[0-9a-f-]{36}$/i.test(user.doctor_id)
      && typeof user.email === 'string' && typeof user.display_name === 'string'
      && typeof user.doctor_number === 'string' && user.username == null && user.mr_id == null
      && Array.isArray(user.permissions) && user.permissions.length === 0) {
    return Object.freeze({ id: user.id, doctor_id: user.doctor_id, doctor_number: user.doctor_number,
      email: user.email, display_name: user.display_name, system_role: 'doctor',
      identity_kind: 'doctor', permissions: Object.freeze([]) });
  }
  throw new SessionError('This account does not have Doctor access. Use the matching portal.', 403);
}
const safeFor = (user, portal) => (portal === 'doctor' ? safeDoctor(user) : portal === 'mr' ? safeMr(user) : safeAdmin(user));
// Presentation-only values: never participate in permissions or routing.
const displayDetail = (value) => typeof value === 'string' && value.trim() ? value.trim() : null;
const sameSessionOwner = (left, right) => contactReadScope(left) === contactReadScope(right)
  && left?.identity_kind === right?.identity_kind && left?.doctor_id === right?.doctor_id;

function safeAdmin(user) {
  const permissions = Array.isArray(user?.permissions) ? user.permissions : null;
  const kind = user?.identity_kind ?? (user?.system_role === 'super_admin' ? 'super_admin' : undefined);
  if (user && typeof user.id === 'string' && permissions && kind === 'super_admin' && typeof user.email === 'string'
      && user.system_role === 'super_admin' && permissions.includes('admin.access')) {
    return Object.freeze({ id: user.id, email: user.email, username: user.username, display_name: displayDetail(user.display_name), system_role: user.system_role, identity_kind: 'super_admin', permissions: permissions.filter((permission) => ['admin.access', 'staff.manage', 'roles.manage'].includes(permission)) });
  }
  // Verified restricted staff: never admin.access, never a system role.
  if (user && typeof user.id === 'string' && permissions && kind === 'staff' && user.system_role == null
      && (user.email === null || user.email === undefined || typeof user.email === 'string')
      && permissions.includes('workspace.access') && !permissions.includes('admin.access')) {
    return Object.freeze({ id: user.id, email: user.email ?? null, username: user.username ?? null,
      staff_name: displayDetail(user.staff_name), staff_designation: displayDetail(user.staff_designation),
      staff_role: displayDetail(user.staff_role),
      system_role: null, identity_kind: 'staff', permissions: Object.freeze(STAFF_VISIBLE_PERMISSIONS.filter((permission) => permissions.includes(permission))) });
  }
  throw new SessionError('This account does not have Admin access.', 403);
}

function scheduleSession() {
  clearTimeout(expiryTimer);
  if (!token) return;
  const now = Date.now();
  const untilRenewal = renewAt > now ? renewAt - now : 1000;
  expiryTimer = setTimeout(checkSession, Math.max(0, Math.min(untilRenewal, expiresAt - expirySkew - now, CLOCK_CHECK_MS)));
}

const tokenUnusable = () => renewalRequired || Date.now() >= expiresAt - expirySkew;

function checkSession() {
  // A running renewal or verification schedules the next check when it ends.
  if (renewal || pending) return;
  if (state.status !== 'authenticated') return;
  if (tokenUnusable() || Date.now() >= renewAt) void renewSession();
  else scheduleSession();
}

// Every protected request waits here, so none is sent with a token that has
// expired, is about to, or was refused. Callers then recheck their own identity.
async function sessionReady() {
  if (pending) await pending;
  if (state.status === 'authenticated' && tokenUnusable()) await renewSession();
}

// Replace the access token of an already-verified identity without publishing a
// blocking state, so the mounted workspace, focus, dialogs and drafts are
// untouched. Only a terminal rejection or repeated failure changes the session.
function renewSession() {
  if (renewal) return renewal;
  if (pending) return pending;
  if (!restorationAllowed || state.status !== 'authenticated') return Promise.resolve();
  const epoch = generation;
  const revision = credentialRevision;
  const previousUser = state.user;
  const portal = portalOf(previousUser);
  const oldToken = token;
  const superseded = () => epoch !== generation || !restorationAllowed || revision !== credentialRevision;
  renewAt = Infinity;
  const run = (async () => {
    try {
      for (let attempt = 0; ;) {
        try {
          await cookieLock(async () => {
            if (superseded()) return;
            // A replaced or revoked bearer must not renew through a newer shared cookie.
            try { safeFor(await request('/me', undefined, oldToken), portal); }
            catch (error) {
              if (error.status !== 401 || error.replaced || error.terminal) throw error;
            }
            if (epoch !== generation) return;
            await accept(await request('/refresh', {}), epoch, portal, previousUser, true);
          });
          return;
        } catch (error) {
          if (epoch !== generation) return;
          if (error.status === 401 || error.status === 403) { endSession(error, previousUser); return; }
          if (superseded() || pending) return;
          if (!tokenUnusable()) {
            // Still usable: try again later without holding anything.
            if (renewalFailures < RETRY_FRACTIONS.length) {
              renewAt = Date.now() + Math.max(1000, renewalMargin * RETRY_FRACTIONS[renewalFailures++]);
            }
            return;
          }
          if (attempt >= QUICK_RETRY_MS.length) {
            publish({ status: 'renewal-error', user: previousUser, message: error.message });
            return;
          }
          await new Promise((resolve) => { setTimeout(resolve, QUICK_RETRY_MS[attempt++]); });
          if (superseded() || pending) return;
        }
      }
    } finally {
      if (renewal === run) renewal = null;
      if (epoch === generation && state.status === 'authenticated') scheduleSession();
    }
  })();
  renewal = run;
  scheduleSession();
  return run;
}

function endSession(error, previousUser) {
  restorationAllowed = false;
  const notice = previousUser ? (error.status === 403 ? 'denied' : error.replaced ? 'replaced' : 'expired') : null;
  clear(notice === 'replaced' ? REPLACED_MESSAGE.replace('Admin',
    previousUser.identity_kind === 'doctor' ? 'Doctor' : previousUser.identity_kind === 'mr' ? 'MR' : 'Admin')
    : notice === 'denied' ? 'This account no longer has access to this workspace. Sign in again after access is restored.'
    : notice === 'expired' ? 'Your session has expired. Please sign in again to continue.' : '', notice);
}

async function accept(payload, epoch, portal = 'admin', previousUser = null, background = false) {
  if (epoch !== generation) return;
  if (typeof payload?.access_token !== 'string' || !Number.isFinite(payload.expires_in) || payload.expires_in <= 0) {
    throw new SessionError('The sign-in service returned an invalid session.');
  }
  const issuedBy = Date.now();
  // Do not authorize using login/refresh role selection alone: verify DB identity.
  const user = safeFor(await request('/me', undefined, payload.access_token), portal);
  if (epoch !== generation) return;
  if (previousUser && !sameSessionOwner(previousUser, user)) {
    restorationAllowed = false;
    clear('Your session changed. Please log in again.');
    return;
  }
  token = payload.access_token;
  credentialRevision += 1;
  expiresAt = issuedBy + payload.expires_in * 1000;
  expirySkew = Math.min(EXPIRY_SKEW_MS, payload.expires_in * 1000 / 6);
  renewalRequired = false;
  renewalMargin = Math.min(RENEWAL_MARGIN_MS, payload.expires_in * 250);
  renewAt = expiresAt - renewalMargin;
  renewalFailures = 0;
  // An unchanged identity needs no notification; a running verification publishes its own.
  if (!background || (!pending && (state.status !== 'authenticated' || JSON.stringify(user) !== JSON.stringify(state.user)))) {
    publish({ status: 'authenticated', user, message: '' });
  }
  scheduleSession();
}

export async function loginAdmin(identifier, password, remember) {
  restorationAllowed = true;
  clear();
  const epoch = generation;
  publish({ status: 'checking', user: null, message: '' });
  try {
    await cookieLock(async () => {
      if (epoch !== generation) return;
      const payload = await request('/login', { identifier, password, remember_me: remember, identity_kind: 'admin' });
      try {
        await accept(payload, epoch);
      } catch (error) {
        // A valid non-Admin login must not leave its cookie signed in.
        if (error.status === 403) await request('/logout', {});
        throw error;
      }
    });
    if (epoch === generation && state.status === 'authenticated') channel?.postMessage({ type: 'identity-changed' });
  } catch (error) {
    if (epoch === generation) clear(error.message);
    throw error;
  }
}

export async function loginMr(identifier, password, remember) {
  restorationAllowed = true;
  clear();
  const epoch = generation;
  publish({ status: 'checking', user: null, message: '' });
  try {
    await cookieLock(async () => {
      if (epoch !== generation) return;
      const payload = await request('/login', { identifier, password, remember_me: remember, identity_kind: 'mr' });
      try { await accept(payload, epoch, 'mr'); }
      catch (error) {
        // A valid Admin/staff login must not leave its cookie signed in via the MR portal.
        if (error.status === 403) await request('/logout', {});
        throw error;
      }
    });
    if (epoch === generation && state.status === 'authenticated') channel?.postMessage({ type: 'identity-changed' });
  } catch (error) {
    if (epoch === generation) clear(error.status === 403 ? 'This account is not an MR account. Use the matching portal.' : error.message);
    throw error;
  }
}

export async function loginDoctor(identifier, password, remember = false) {
  restorationAllowed = true;
  clear();
  const epoch = generation;
  publish({ status: 'checking', user: null, message: '' });
  try {
    await cookieLock(async () => {
      if (epoch !== generation) return;
      const payload = await request('/login', { identifier, password, remember_me: remember, identity_kind: 'doctor' });
      try { await accept(payload, epoch, 'doctor'); }
      catch (error) {
        if (error.status === 403) await request('/logout', {});
        throw error;
      }
    });
    if (epoch === generation && state.status === 'authenticated') channel?.postMessage({ type: 'identity-changed' });
  } catch (error) {
    if (epoch === generation) clear(error.message);
    throw error;
  }
}

// Change-own-password for a verified MR. Revokes sessions server-side, so end locally too.
export async function changeMrPassword(currentPassword, newPassword) {
  await sessionReady();
  if (state.status !== 'authenticated' || state.user?.identity_kind !== 'mr' || !token) throw new SessionError('Your session changed. Please sign in again.', 401);
  const epoch = generation;
  let response;
  try {
    response = await fetch(`${AUTH_URL}/change-password`, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      signal: AbortSignal.timeout(20000),
    });
  } catch { throw new SessionError('Password change could not be confirmed. Try signing in with the new password before retrying.'); }
  if (epoch !== generation) throw new SessionError('Your session changed. Please sign in again.', 401);
  if (!response.ok) {
    throw new SessionError(response.status === 401 || response.status === 403 ? 'Current password is incorrect or your session expired.'
      : response.status === 422 ? 'The new password does not meet the password policy.'
      : response.status === 429 ? 'Too many attempts. Try again later.' : 'Password change failed. Try again later.', response.status);
  }
  return true;
}

let pendingPortal = null;
export function verifySession(forceRefresh = false, portalArg) {
  // Compatibility checks must not trigger cookie rotation or reset mounted drafts.
  // Omitted portal follows the already-verified identity; never default a verified MR to Admin.
  const portal = portalArg ?? portalOf(state.user);
  if (pending) return pendingPortal === portal ? pending : pending.then(() => verifySession(forceRefresh, portal));
  pendingPortal = portal;
  if (!restorationAllowed) return Promise.resolve();
  // A verified identity whose token expired or was refused renews silently.
  // Renewal reads /me again, so it is also the access check for a page change.
  if (state.status === 'authenticated' && portal === portalOf(state.user)) {
    if (forceRefresh) renewalRequired = true;
    if (tokenUnusable()) return renewSession();
  }
  const epoch = generation;
  const running = forceRefresh || tokenUnusable() ? renewal : null;
  const revision = credentialRevision;
  // A previously verified identity is retained solely to preserve mounted local
  // drafts. Renewing/error states never authorize interaction or API access.
  const previousUser = state.user;
  publish({ status: previousUser ? 'renewing' : 'checking', user: previousUser, message: '' });
  pending = (async () => {
    try {
      if (running) {
        await running;
        if (epoch !== generation) return;
        if (revision !== credentialRevision) forceRefresh = false;
      }
      const oldToken = token;
      if (oldToken) {
        try {
          const user = safeFor(await request('/me', undefined, oldToken), portal);
          if (epoch !== generation) return;
          if (previousUser && !sameSessionOwner(previousUser, user)) {
            restorationAllowed = false;
            clear('Your session changed. Please log in again.');
            return;
          }
          if (!forceRefresh && !tokenUnusable()) {
            if (epoch === generation) {
              publish({ status: 'authenticated', user, message: '' });
              scheduleSession();
            }
            return;
          }
        } catch (error) {
          // A known replaced bearer must not restore through a newer shared
          // cookie. Ordinary access expiry still follows the renewal path.
          if (error.status !== 401 || error.replaced || error.terminal) throw error;
        }
      }
      await cookieLock(async () => {
        if (epoch !== generation || !restorationAllowed) return;
        await accept(await request('/refresh', {}), epoch, portal, previousUser);
      });
    } catch (error) {
      if (epoch !== generation) return;
      if (error.status === 401 || error.status === 403) endSession(error, previousUser);
      // Retain the old in-memory bearer as verification evidence only. All
      // transports block outside authenticated state; retry must still check
      // revocation before using a potentially newer shared cookie.
      else publish({ status: previousUser ? 'renewal-error' : 'error', user: previousUser, message: error.message });
    } finally { pending = null; }
  })();
  return pending;
}

export async function logoutAdmin({ beforeRevoke } = {}) {
  restorationAllowed = false;
  clear();
  const epoch = generation;
  channel?.postMessage({ type: 'signed-out' });
  try {
    await cookieLock(async () => {
      // UI authorization is already cleared. Give already-dispatched,
      // session-bound activity at most two seconds before server revocation.
      if (beforeRevoke) {
        let timeout;
        await Promise.race([
          Promise.resolve(beforeRevoke).catch(() => {}),
          new Promise((resolve) => { timeout = setTimeout(resolve, 2000); }),
        ]);
        clearTimeout(timeout);
      }
      return request('/logout', {});
    });
  } catch {
    if (epoch === generation) publish({ status: 'anonymous', user: null, message: 'Signed out of this tab, but server revocation could not be confirmed. Close this browser or retry Sign Out before leaving a shared device.' });
    return false;
  }
  if (epoch === generation) publish({ status: 'anonymous', user: null, message: '' });
  return true;
}

export function reportingIdentityGuard() {
  const epoch = generation;
  const owner = state.user?.id;
  const scope = contactReadScope();
  return () => {
    if (epoch !== generation || !owner || state.user?.id !== owner || scope !== contactReadScope() || state.status !== 'authenticated') {
      throw new SessionError('Your session changed. Export cancelled. Please retry after signing in.', 401);
    }
  };
}

// Only opted-in directory reads may be replayed, once. A generation identifies
// a login lifetime; credentialRevision identifies renewal within that lifetime.
// Check ownership before interpreting even a terminal response from an old call.
async function sessionFetch(url, options, check, replayRead = false) {
  let sentRevision = credentialRevision;
  const load = () => fetch(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` } });
  let response = await load();
  if (pending) await pending;
  check();
  if (response.status !== 401) return response;
  if (sentRevision === credentialRevision) {
    const reason = response.headers?.get('X-Session-Reason');
    if (reason === 'invalid' || reason === 'replaced') {
      restorationAllowed = false;
      clear(reason === 'replaced' ? REPLACED_MESSAGE : 'Your session has expired. Please sign in again.', reason === 'replaced' ? 'replaced' : 'expired');
      check();
    }
    await verifySession(true);
  }
  check();
  if (!replayRead) return response; // Never replay writes, imports or downloads.
  sentRevision = credentialRevision;
  response = await load();
  if (pending) await pending;
  check();
  if (response.status === 401 && sentRevision === credentialRevision
      && ['invalid', 'replaced'].includes(response.headers?.get('X-Session-Reason'))) {
    restorationAllowed = false;
    clear('Your session has expired. Please sign in again.', 'expired');
    check();
  }
  return response; // Persistent rejection remains an explicit, bounded failure.
}

// Dedicated authenticated staff transport. Never replay mutations: a lost create
// response may already have committed and its initial password is unrecoverable.
export async function staffRequest(path = '', body, { signal } = {}) {
  const accessSearchPath = path === '/access-directory/search';
  const accessListPath = /^\/access-directory\?offset=\d+&limit=\d+(?:&status=(?:active|inactive))?(?:&workspace_login_enabled=(?:true|false))?$/.test(path);
  const accessDirectoryPath = accessListPath || accessSearchPath;
  if ((accessSearchPath && body === undefined) || (accessListPath && body !== undefined)) {
    throw new SessionError('Unsupported Staff Access read.');
  }
  const designationReferencePath = /^\/designation-references\?query=[^&]*&offset=\d+$/.test(path);
  const encodedRole = '(?:[A-Za-z0-9_.!~*\\x27()-]|%[0-9A-Fa-f]{2}|\\+){1,1200}';
  const listingPath = new RegExp(`^\\?limit=\\d+&offset=\\d+(?:&status=(?:active|inactive))?(?:&designation_id=[0-9a-f-]{36})?(?:&role=${encodedRole})?$`).test(path);
  const roleChoicesPath = /^\/role-choices\?query=(?:[A-Za-z0-9_.!~*'()-]|%[0-9A-Fa-f]{2}|\+)*&offset=\d+&include_retained=(?:true|false)$/.test(path);
  if (!accessDirectoryPath && !designationReferencePath && !listingPath && !roleChoicesPath && !/^(?:|\/search|\/filter-designations(?:\?cursor=[0-9a-f-]{36})?|\/[0-9a-f-]{36}(?:\/(?:edit|status|access|delete))?)$/.test(path)) {
    throw new SessionError('Unsupported staff operation.');
  }
  const mutation = body !== undefined && path !== '/search' && !accessSearchPath;
  const accessDirectoryRead = accessDirectoryPath && !mutation;
  const invalidAccessResponse = 'Staff Access returned an invalid response. Use Refresh access to retry.';
  const epoch = generation;
  const owner = state.user?.id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || state.user?.id !== owner || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your session changed. Please sign in again.', 401);
    }
    const action = path.endsWith('/status') ? 'status' : path.endsWith('/delete') ? 'delete'
      : path.endsWith('/edit') ? 'edit' : mutation && path === '' ? 'add' : null;
    if (accessDirectoryPath ? !hasCapability(state.user, 'staff_access', 'view')
      : designationReferencePath ? !(hasCapability(state.user, 'staff', 'add') || hasCapability(state.user, 'staff', 'edit'))
      : path.endsWith('/access') ? !isSuperAdminIdentity(state.user)
      : !(action ? hasCapability(state.user, 'staff', action) : canReadResource(state.user, 'staff'))) {
      throw new SessionError('Staff Management access denied.', 403);
    }
  };
  await sessionReady();
  check();
  const checkResponse = () => {
    try { check(); }
    catch (error) { error.ambiguous = mutation; throw error; }
  };
  let response;
  try {
    response = await sessionFetch(`/api/v1/admin/staff${path}`, {
      method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    }, checkResponse, body === undefined);
  } catch {
    if (pending) await pending;
    checkResponse();
    const error = new SessionError(accessDirectoryRead ? 'Unable to load Staff Access. Check your connection and use Refresh access to retry.'
      : !mutation ? 'Unable to load staff. Check your connection and retry.'
      : 'Save outcome could not be confirmed. Refresh the directory before submitting again; the server may have saved it.');
    error.ambiguous = mutation;
    throw error;
  }
  if (pending) await pending;
  checkResponse();
  let data;
  try { data = await response.json(); }
  catch {
    const error = new SessionError(accessDirectoryRead ? invalidAccessResponse
      : 'Staff service returned an invalid response. Refresh the directory before submitting again.');
    error.ambiguous = mutation;
    throw error;
  }
  if (pending) await pending;
  checkResponse();
  if (!response.ok) {
    if (response.status === 403 && state.user?.identity_kind === 'staff') await verifySession(false, 'admin');
    const code = data?.error?.code;
    const error = new SessionError(
      accessDirectoryRead ? (response.status === 401 ? 'Session checked. Use Refresh access to retry explicitly.'
        : response.status === 403 ? 'Staff Management access denied.'
        : 'Unable to load Staff Access because the service is unavailable. Use Refresh access to retry.')
        : code === 'staff_stale' ? 'This staff record changed. Your draft is still here. Review current details before retrying.'
        : code === 'staff_role_invalid' ? 'The selected role is no longer available. Your draft is still here. Search current roles and choose again.'
        : code === 'staff_designation_invalid' ? 'The selected designation is no longer active or available. Your draft is still here. Search designations and choose again.'
        : code === 'role_deleted' || code === 'role_not_found' ? 'The selected role no longer exists. Your choices are still here. Reload roles and choose another or remove the assignment.'
        : code === 'staff_protected' ? 'This account cannot be assigned a role or workspace login.'
        : code === 'staff_email_duplicate' ? 'Email ID is already used or reserved by another account. Enter a different email.'
        : code === 'staff_employee_code_duplicate' ? 'Employee Code is already used or reserved by another account, including retained history. Enter a different code.'
        : code === 'staff_employee_code_invalid' ? 'Employee Code has unsupported case normalization. Choose a different code.'
        : code === 'staff_email_invalid' ? 'Email ID has unsupported case normalization. Choose a different email.'
        : code === 'staff_duplicate' ? 'Email ID or Employee Code is already used or reserved. Check both fields.'
        : response.status === 422 ? 'Some staff fields are invalid. Check the details and try again.'
        : response.status === 403 ? 'Staff Management access denied.'
        : response.status === 401 ? 'Session checked. Your draft is preserved; retry explicitly.'
        : 'Staff service is unavailable. Your draft has not been discarded.', response.status);
    error.code = code;
    error.ambiguous = mutation && response.status >= 500 && code !== 'staff_unavailable';
    throw error;
  }
  if (accessDirectoryRead) {
    const params = new URLSearchParams(path.split('?')[1] || '');
    const limit = accessSearchPath ? (body.limit ?? 100) : Number(params.get('limit'));
    const expectedStatus = accessSearchPath ? body.status : params.get('status');
    const expectedLogin = accessSearchPath ? body.workspace_login_enabled
      : params.has('workspace_login_enabled') ? params.get('workspace_login_enabled') === 'true' : null;
    const validCount = (value) => Number.isSafeInteger(value) && value >= 0;
    const metadataValid = accessSearchPath
      ? data?.limit === limit && data.scan_limit === 500 && validCount(data.scanned)
        && data.scanned <= data.scan_limit && data.items?.length <= data.scanned
        && typeof data.has_more === 'boolean'
        && (data.has_more
          ? data.scanned > 0 && typeof data.next_cursor === 'string'
            && /^[0-9a-f-]{36}$/.test(data.next_cursor) && data.next_cursor !== body.cursor
          : data.next_cursor === null)
      : validCount(data?.total) && validCount(data.filtered) && data.filtered <= data.total
        && data.items?.length === Math.min(limit, Math.max(0, data.filtered - Number(params.get('offset'))));
    if (!metadataValid || !Array.isArray(data?.items) || data.items.length > limit
        || data.items.some((row) => !row || typeof row.id !== 'string' || typeof row.name !== 'string'
          || !(row.employeeCode === null || typeof row.employeeCode === 'string')
          || !['active', 'inactive'].includes(row.status) || typeof row.role !== 'string'
          || typeof row.workspace_login_enabled !== 'boolean'
          || (expectedStatus && row.status !== expectedStatus)
          || (expectedLogin != null && row.workspace_login_enabled !== expectedLogin))) {
      throw new SessionError(invalidAccessResponse);
    }
  }
  return data;
}

export async function roleRequest(path = '', body, { signal } = {}) {
  if (!/^(?:|\/[0-9a-f-]{36}(?:\/(?:edit|delete|permissions))?|\?limit=(?:[1-9]\d?|100)(?:&cursor=[0-9a-f-]{36})?)$/.test(path)
      || (body !== undefined && path !== '' && !/\/(?:edit|delete|permissions)$/.test(path))) {
    throw new SessionError('Unsupported role operation.');
  }
  const mutation = body !== undefined;
  const epoch = generation;
  const owner = state.user?.id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || state.user?.id !== owner || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your session changed. Please sign in again.', 401);
    }
    const action = path.endsWith('/delete') ? 'delete' : path.endsWith('/edit') ? 'edit' : mutation ? 'add' : null;
    if (path.endsWith('/permissions') ? !isSuperAdminIdentity(state.user)
      : !(action ? hasCapability(state.user, 'role', action)
        : canReadResource(state.user, 'role') || hasCapability(state.user, 'permissions', 'view'))) {
      throw new SessionError('Role Management access denied.', 403);
    }
  };
  await sessionReady();
  check();
  const guardResponse = () => {
    try { check(); }
    catch (error) { error.ambiguous = mutation; throw error; }
  };
  const uncertain = () => {
    const error = new SessionError(mutation
      ? 'Save outcome could not be confirmed. Refresh roles before submitting again; the server may have saved the change.'
      : 'Unable to load roles. Check your connection and retry.');
    error.ambiguous = mutation;
    return error;
  };
  let response;
  try {
    response = await sessionFetch(`/api/v1/admin/roles${path}`, {
      method: mutation ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(mutation ? { 'Content-Type': 'application/json' } : {}) },
      ...(mutation ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    }, guardResponse, !mutation);
  } catch {
    if (pending) await pending;
    guardResponse();
    throw uncertain();
  }
  if (pending) await pending;
  guardResponse();
  let data;
  try { data = await response.json(); }
  catch { throw uncertain(); }
  if (pending) await pending;
  guardResponse();
  if (!response.ok) {
    if (response.status === 403 && state.user?.identity_kind === 'staff') await verifySession(false, 'admin');
    const code = data?.error?.code;
    const error = new SessionError(
      code === 'role_stale' ? 'This role changed. Your draft is still here. Review current details before retrying.'
        : code === 'role_deleted' ? 'This role was deleted. Your draft is still here. Refresh roles to continue.'
        : code === 'role_assigned' || code === 'role_in_use' ? 'This role is assigned to staff. Remove it from those staff in Staff Management before deleting it.'
        : code === 'role_duplicate' ? 'A role with this name already exists. Choose a different name.'
        : code === 'role_permission_unknown' ? 'One of the selected permissions is not recognised. Reload this role and try again.'
        : response.status === 422 && path.endsWith('/permissions') ? 'The permission selection was rejected. Reload this role and try again.'
        : response.status === 422 ? 'Role fields are invalid. Use a name of 1–100 characters and a description of at most 1,000 characters.'
        : response.status === 403 ? 'Role Management access denied.'
        : response.status === 401 ? 'Session checked. Your draft is preserved; retry explicitly.'
        : response.status >= 500 && code !== 'roles_unavailable' && mutation ? uncertain().message
        : 'Role service is unavailable. Your draft has not been discarded.', response.status);
    error.code = code;
    error.ambiguous = mutation && response.status >= 500 && code !== 'roles_unavailable';
    throw error;
  }
  return data;
}

// Exact portal-host settings, Super Admin only. Never replay an uncertain write.
export async function roleUrlRequest(path = '', body, { signal } = {}) {
  if (!/^(?:|\/primary|\/domain-action|\/[0-9a-f-]{36}\/(?:edit|delete))$/i.test(path)
      || (path && body === undefined)) throw new SessionError('Unsupported Role URL operation.');
  const mutation = body !== undefined;
  const epoch = generation;
  const owner = state.user?.id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || state.user?.id !== owner || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your session changed. Sign in again before retrying.', 401);
    }
    if (mutation ? !isSuperAdminIdentity(state.user) : !canReadResource(state.user, 'setting_role_url')) {
      throw new SessionError(mutation ? 'Host-admission changes remain protected.' : 'Role URL read permission is not granted.', 403);
    }
  };
  await sessionReady();
  check();
  const uncertain = () => {
    const error = new SessionError(mutation
      ? 'Save outcome could not be confirmed. Reload mappings and review before retrying; the server may have saved the change.'
      : 'Unable to load Role URLs. Check your connection and retry.');
    error.ambiguous = mutation;
    return error;
  };
  let response, data;
  try {
    response = await readFetch(`/api/v1/admin/role-urls${path}`, {
      method: mutation ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(mutation ? { 'Content-Type': 'application/json' } : {}) },
      ...(mutation ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
    data = await response.json();
  } catch { throw uncertain(); }
  if (pending) await pending;
  try { check(); } catch (error) { error.ambiguous = mutation; throw error; }
  if (!response.ok) {
    if (response.status === 401) {
      await verifySession(true, 'admin');
      throw new SessionError('Session checked. Your draft is preserved; retry explicitly.', 401);
    }
    const domainMessage = ['/primary', '/domain-action'].includes(path) &&
      [409, 429].includes(response.status) && typeof data?.error?.message === 'string'
      ? data.error.message.slice(0, 300) : '';
    const error = new SessionError(domainMessage || (response.status === 409
      ? 'Hostname already exists, changed or was removed. Your draft is preserved. Reload mappings and review before retrying.'
      : response.status === 422 ? 'Use a bare production hostname or HTTPS origin, without credentials, ports, paths, queries, fragments or wildcards.'
      : response.status === 403 ? 'Role URL permission is not granted; host-admission changes remain protected.'
      : response.status === 429 ? 'Too many DNS actions. Wait before retrying.'
      : uncertain().message), response.status);
    error.code = response.status === 409 ? 'role_url_stale' : data?.error?.code;
    error.ambiguous = mutation && (response.status >= 500
      || (resource === 'inventory' && path.startsWith('/expiry/') && response.status === 408));
    throw error;
  }
  const isDomain = path === '/primary' || path === '/domain-action';
  const domainShape = (d) => d && typeof d.hostname === 'string' &&
    ['primary', 'role'].includes(d.kind) && Number.isInteger(d.version) && d.version >= 1 &&
    typeof d.active === 'boolean' && ['unverified', 'pending', 'verified', 'failed', 'expired', 'unavailable', 'revoked'].includes(d.status);
  if (mutation ? (isDomain ? !domainShape(data) : (!data?.id || !Number.isInteger(data.version)))
    : (!Array.isArray(data?.items) || !Array.isArray(data?.domains) ||
      !data.domains.every(domainShape) || !Array.isArray(data?.bootstrap_hosts) ||
      !data.bootstrap_hosts.every((host) => typeof host === 'string'))) throw uncertain();
  return data;
}
// Write-only Communication credentials are sent once, never logged or replayed.
export async function communicationRequest(path = '', body, { signal } = {}) {
  if (!/^(?:|\/[0-9a-f-]{36}(?:\/(?:edit|delete|default))?)$/i.test(path)
      || (body !== undefined && path && !/\/(?:edit|delete|default)$/.test(path))) {
    throw new SessionError('Unsupported Communication operation.');
  }
  const mutation = body !== undefined;
  const epoch = generation;
  const owner = state.user?.id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || state.user?.id !== owner || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your session changed. Sign in again before retrying.', 401);
    }
    const action = body === undefined ? null : path.endsWith('/default') ? 'default'
      : path.endsWith('/delete') ? 'delete' : path ? 'edit' : 'add';
    if (!(action ? hasCapability(state.user, 'setting_communication', action) : canReadResource(state.user, 'setting_communication'))) {
      throw new SessionError('Communication permission is not granted.', 403);
    }
  };
  await sessionReady();
  check();
  const uncertain = () => {
    const error = new SessionError(mutation
      ? 'Save outcome could not be confirmed. Load latest settings and review before retrying; the change may already be saved.'
      : 'Unable to load Communication. Check your connection and retry.');
    error.ambiguous = mutation;
    return error;
  };
  let response, data;
  try {
    response = await readFetch(`/api/v1/admin/communication${path}`, {
      method: mutation ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(mutation ? { 'Content-Type': 'application/json' } : {}) },
      ...(mutation ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
    data = await response.json();
  } catch { throw uncertain(); }
  if (pending) await pending;
  try { check(); } catch (error) { error.ambiguous = mutation; throw error; }
  if (!response.ok) {
    const code = data?.error?.code;
    const messages = {
      communication_stale: 'Communication changed. Your draft is kept. Load latest settings and review before retrying.',
      communication_duplicate: 'Use a unique configuration name within this channel.',
      communication_credential_required: 'Enter the credential for this configuration type.',
      communication_replacement: 'Choose a same-channel replacement default.',
      communication_unavailable: 'Encrypted Communication storage is unavailable. Ask the operator to check keys and migration readiness.',
    };
    const error = new SessionError(messages[code] || (response.status === 422
      ? 'Configuration fields are invalid. Check required values, field lengths, HTTPS endpoint and credential.'
      : response.status === 403 ? 'The saved Communication permission is not granted.'
      : response.status === 401 ? 'Your session expired. Sign in again; your draft is kept.'
      : uncertain().message), response.status);
    error.code = code;
    error.ambiguous = mutation && response.status >= 500;
    throw error;
  }
  return data;
}

// Name and reference fields for the two history pages, each behind its own View grant.
export async function historyReferenceRequest(kind, id, { signal } = {}) {
  const resource = { patients: 'patient_dosage_history', doctors: 'doctor_payment_history' }[kind];
  if (!resource || !/^[0-9a-f-]{36}$/i.test(id)) throw new SessionError('Record not found.', 404);
  const identity = reportingIdentityGuard();
  const check = () => {
    signal?.throwIfAborted();
    identity();
    if (!hasCapability(state.user, resource, 'view') || !token) throw new SessionError('History page permission is not granted.', 403);
  };
  await sessionReady();
  check();
  let response, data;
  try {
    response = await readFetch(`/api/v1/admin/history-references/${kind}/${id}`, {
      credentials: 'same-origin', cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
    });
    data = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new SessionError('The record could not be loaded. Retry.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'admin');
    throw new SessionError(data?.error?.message || 'The record could not be loaded. Retry.', response.status);
  }
  return data;
}

// Separate endpoint boundary; no browser-local fallback and no mutation replay.
export async function emailTemplateRequest(path = '', body, { signal } = {}) {
  if (!/^(?:|\/events|\/[0-9a-f-]{36}(?:\/(?:edit|delete|test|state|modern-layout))?)$/i.test(path)
      || (body !== undefined && path && !/\/(?:edit|delete|test|state)$/.test(path))
      || (body === undefined && /\/(?:edit|delete|test|state)$/.test(path))) throw new SessionError('Unsupported email template operation.');
  const mutation = body !== undefined;
  const testSend = /\/test$/.test(path);
  const superOnly = /\/state$/.test(path);
  const epoch = generation, owner = state.user?.id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || state.user?.id !== owner || state.status !== 'authenticated' || !token)
      throw new SessionError('Your session changed. Sign in again before retrying; your draft is kept.', 401);
    const action = !mutation ? null : path.endsWith('/delete') ? 'delete' : path.endsWith('/edit') ? 'edit' : 'add';
    if (superOnly ? !isSuperAdminIdentity(state.user)
      : testSend ? !hasCapability(state.user, 'setting_templates', 'test_send')
      : !(action ? hasCapability(state.user, 'setting_templates', action) : canReadResource(state.user, 'setting_templates'))) {
      throw new SessionError(testSend ? 'Send test message permission is not granted.' : superOnly ? 'Only the Super Admin can switch messages on or off.' : 'Shared template permission is not granted.', 403);
    }
  };
  await sessionReady();
  check();
  const uncertain = () => {
    const error = new SessionError(mutation
      ? testSend ? 'Test submission outcome is uncertain. Check Communication Logs; do not automatically resend.'
        : 'Save outcome could not be confirmed. Load latest to reconcile before retrying; your draft is kept.'
      : 'Unable to load email templates. Check your connection and retry.');
    error.ambiguous = mutation;
    return error;
  };
  let response, data;
  try {
    response = await readFetch(`/api/v1/admin/email-templates${path}`, {
      method: mutation ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(mutation ? { 'Content-Type': 'application/json' } : {}) },
      ...(mutation ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
    data = await response.json();
  } catch (cause) {
    const error = uncertain();
    // Fixed categories only: never display exception messages, URLs, response
    // bodies or credentials. A JSON parse failure is not a connection failure.
    let detail;
    if (cause?.name === 'TimeoutError') {
      error.code = 'ET_TIMEOUT';
      detail = 'The request timed out after 15 seconds.';
    } else if (cause?.name === 'AbortError') {
      error.code = 'ET_CANCELLED';
      detail = 'The request was cancelled.';
    } else if (response) {
      const html = response.headers?.get?.('Content-Type')?.toLowerCase().includes('text/html');
      error.code = html ? 'ET_HTML_RESPONSE' : 'ET_INVALID_JSON';
      detail = `The server returned HTTP ${response.status} ${html ? 'HTML instead of JSON' : 'without readable JSON'}.`;
    } else {
      error.code = 'ET_NETWORK';
      detail = 'The browser could not complete the connection to the template API.';
    }
    error.message += ` ${detail} [${error.code}]`;
    throw error;
  }
  if (pending) await pending;
  try { check(); } catch (error) { error.ambiguous = mutation; throw error; }
  if (!response.ok) {
    if (response.status === 401) {
      await verifySession(true, 'admin');
      throw new SessionError('Session checked. Your draft is preserved; retry explicitly.', 401);
    }
    const error = new SessionError(testSend && response.status === 422
      ? 'Enter one valid To email address only, without a display name, spaces or additional recipients.'
      : testSend && response.status === 409 ? 'Saved template version changed. Close this dialog and load latest before a new test.'
      : testSend && response.status === 429 ? 'Test-email limit reached. Retry after 15 minutes.'
      : response.status === 409
      ? 'Template changed, or its name/event is already in use. Load latest and review; your draft is kept.'
      : response.status === 422 ? 'Template rejected. Check variables, required recovery link/expiry, safe HTML and field lengths.'
      : response.status === 403 ? 'Shared template permission is not granted, or this action remains protected.'
      : response.status === 404 ? (
        /^\/[0-9a-f-]{36}(?:\/(?:edit|delete))?$/i.test(path) && data?.error?.code === 'email_template_not_found'
          ? 'Template no longer exists. Load latest; your draft is kept.'
          : 'Email template API is unavailable for this operation. Ask the operator to verify the running release and schema; your draft is kept.')
      : response.status >= 500 ? 'Email template storage is unavailable. Ask the operator to check migration readiness; load latest before retrying.'
      : uncertain().message, response.status);
    error.code = response.status === 409 ? 'conflict' : data?.error?.code;
    error.ambiguous = mutation && response.status >= 500;
    throw error;
  }
  return data;
}

// Narrow reporting facility: credentials never leave this module.
// Shared master transport. No automatic replay of a potentially committed write.
// Per-operation Zone authorization. Staff never reach other master services;
// trash and restore stay Super Admin only. The server re-checks every call.
function masterAllowed(user, resource, path, writing, params = {}, body) {
  if (user.identity_kind === 'mr') return resource === 'doctors' && (
    path === '' || (!writing && (['/references', '/filters', '/sample', '/export'].includes(path)
      || /^\/[0-9a-f-]{36}(?:\/orders)?$/.test(path) || (/^\/postal\/[1-9][0-9]{5}$/.test(path) && (params.action || 'add') === 'add')))
    || (writing && ['/import/review', '/import/commit', '/email-availability'].includes(path)));
  if (user.permissions.includes('admin.access')) return true;
  const master = MASTER_CATALOGUE.find((item) => item.path === resource);
  if (user.identity_kind !== 'staff' || !master) return false;
  if (/^\/trash$|\/(?:restore|reset|reset-link)$/.test(path)) return false;
  if (resource === 'doctors') {
    if (!writing && path === '/references' && canReadResource(user, 'doctor_mapping')) return true;
    if (path === '/bulk' && body?.operation === 'shift') return hasCapability(user, 'doctor_mapping', 'reassign');
    if (/^\/[0-9a-f-]{36}\/area$/.test(path)) return writing && hasCapability(user, 'doctor_mapping', 'area');
    if (/^\/[0-9a-f-]{36}\/assignment-history$/.test(path)) return !writing && hasCapability(user, 'doctor_mapping', 'history');
    if (['/mapping', '/mapping/references'].includes(path)) return !writing && canReadResource(user, 'doctor_mapping');
  }
  if (resource === 'patients') {
    if (!writing && (path === '/references' || /^\/[0-9a-f-]{36}$/.test(path))
        && canReadResource(user, 'patient_mapping')) return true;
    if (path === '/mappings') return !writing && canReadResource(user, 'patient_mapping');
    if (/^\/[0-9a-f-]{36}\/assignment$/.test(path)) return writing && hasCapability(user, 'patient_mapping', 'reassign');
    if (/^\/[0-9a-f-]{36}\/assignment-history$/.test(path)) return !writing && hasCapability(user, 'patient_mapping', 'history');
  }
  if (resource === 'sales-targets' && /^\/[0-9a-f-]{36}\/history$/.test(path)) {
    return writing ? hasMasterPermission(user, 'sales_target', 'edit') : canViewMaster(user, 'sales_target');
  }
  if (resource === 'sales-targets' && path === '/rollup-preview') {
    return !writing && canViewMaster(user, 'sales_target');
  }
  const need = path === '' ? (writing ? 'add' : null)
    : resource === 'symptoms' && path.startsWith('/waiting') ? (path.endsWith('/approve') ? 'add' : path.endsWith('/decline') ? 'edit' : null)
    : /^\/[0-9a-f-]{36}$/.test(path) ? null
    : /\/(?:edit|status|contact)$/.test(path) || path === '/bulk' ? 'edit'
    : /\/delete$/.test(path) ? 'delete'
    : path === '/export' ? 'export'
    : path === '/sample' || /^\/import\//.test(path) ? 'import'
    : path === '/username' || (resource === 'mrs' && path === '/email-availability') ? 'add'
    : resource === 'doctors' && path === '/email-availability' ? (body?.doctorId ? 'edit' : 'add')
    : resource === 'mrs' && path === '/manager-choices' && !writing ? (params.edited_id ? 'edit' : 'add')
    : resource === 'mrs' && path === '/reporting-filter-choices' && !writing ? null
    : /^\/account\//.test(path) ? 'add'
    : /^\/[0-9a-f-]{36}\/doctors$/.test(path) && resource === 'mrs' ? null
    : /^\/postal\//.test(path) ? (params.action || 'add')
    : path === '/language-choices' && resource === 'patients' && !writing ? null
    : path === '/tag-suggestions' && resource === 'product-categories' && !writing ? null
    : (resource === 'allergens' && path === '/hsn-lookup' && !writing)
      || ['/references', '/filters', '/choices'].includes(path) || /^\/references\/(?:categories|locations)$/.test(path) ? null : undefined;
  if (need === undefined) return false;
  return need ? hasMasterPermission(user, master.key, need) : canViewMaster(user, master.key);
}

function attachMasterValidation(error, data, label) {
  const fields = (Array.isArray(data?.error?.fields) ? data.error.fields : [])
    .filter((item) => /^body(?:\.[A-Za-z_][A-Za-z_0-9]*(?:\.\d+\.[A-Za-z_][A-Za-z_0-9]*)?)?$/.test(item.field));
  if (!fields.length) return;
  error.fields = Object.fromEntries(fields.filter((item) => item.field !== 'body')
    .map((item) => [item.field.slice(5), item.message || 'Check this field.']));
  error.message = [...new Set(fields.map((item) => `${item.field === 'body' ? label : item.field.slice(5)}: ${item.message || 'Check this field.'}`))].join(' ');
}

async function masterRequest(resource, path = '', { body, file, params = {}, download = false, signal } = {}) {
  const exportDisplay = download && path === '/export' ? exportPreferenceHeader(captureExportPreferences()) : null;
  const zone = resource === 'zones';
  if (!['hsn', 'languages', 'allergens', 'vendors', 'opening-balances', 'zones', 'courier-partners', 'storage-locations', 'designations', 'headquarters', 'mrs', 'doctors', 'patients', 'product-categories', 'sales-targets', 'symptoms'].includes(resource)) throw new SessionError('Unsupported master resource.');
  const label = resource === 'symptoms' ? 'Symptom' : resource === 'hsn' ? 'HSN' : resource === 'languages' ? 'Language' : resource === 'opening-balances' ? 'Opening balance' : resource === 'sales-targets' ? 'Sales target' : resource === 'allergens' ? 'Allergen' : resource === 'vendors' ? 'Vendor' : resource === 'patients' ? 'Patient' : resource === 'doctors' ? 'Doctor' : resource === 'mrs' ? 'MR' : resource === 'product-categories' ? 'Allergen category' : zone ? 'Zone' : resource === 'headquarters' ? 'Headquarter' : resource === 'designations' ? 'Designation' : resource === 'storage-locations' ? 'Storage location' : 'Courier partner';
  const unavailable = resource === 'symptoms' ? 'symptom_unavailable' : resource === 'hsn' ? 'hsn_unavailable' : resource === 'languages' ? 'language_unavailable' : resource === 'opening-balances' ? 'opening_balance_unavailable' : resource === 'sales-targets' ? 'sales_target_unavailable' : resource === 'allergens' ? 'allergen_unavailable' : resource === 'vendors' ? 'vendor_unavailable' : resource === 'patients' ? 'patient_unavailable' : resource === 'doctors' ? 'doctor_unavailable' : resource === 'mrs' ? 'mr_unavailable' : resource === 'product-categories' ? 'product_category_unavailable' : zone ? 'zone_unavailable' : resource === 'headquarters' ? 'headquarter_unavailable' : resource === 'designations' ? 'designation_unavailable' : resource === 'storage-locations' ? 'location_unavailable' : 'courier_unavailable';
  const mrRoute = /^(?:|\/references|\/territory-choices|\/username|\/account\/[a-z][a-z0-9._-]{2,31}|\/postal\/[1-9][0-9]{5}|\/sample|\/export|\/import\/(?:review|commit)|\/[0-9a-f-]{36}(?:\/(?:edit|status|contact|delete|reset|reset-link|doctors))?)$/;
  const route = resource === 'symptoms' ? /^(?:|\/sample|\/export|\/import\/(?:review|commit)|\/waiting(?:\/[0-9a-f-]{36}\/(?:approve|decline))?|\/[0-9a-f-]{36}(?:\/edit)?)$/ : resource === 'hsn' ? /^(?:|\/sample|\/export|\/import\/(?:review|commit)|\/[0-9a-f-]{36}(?:\/(?:edit|status))?)$/ : resource === 'languages' ? /^(?:|\/sample|\/export|\/import\/(?:review|commit)|\/[0-9a-f-]{36}(?:\/(?:edit|status|delete|history))?)$/ : resource === 'sales-targets' ? /^(?:|\/choices|\/sample|\/export|\/import\/(?:review|commit)|\/[0-9a-f-]{36}(?:\/(?:edit|status|delete))?)$/ : resource === 'allergens' ? /^(?:|\/references\/(?:categories|locations)|\/sample|\/export|\/import\/(?:review|commit)|\/[0-9a-f-]{36}(?:\/(?:edit|status|delete))?)$/ : resource === 'patients' ? /^(?:|\/references|\/filters|\/postal\/[1-9][0-9]{5}|\/sample|\/export|\/import\/(?:review|commit)|\/[0-9a-f-]{36}(?:\/(?:edit|status|delete))?)$/ : resource === 'doctors' ? /^(?:|\/references|\/territory-choices|\/filters|\/bulk|\/postal\/[1-9][0-9]{5}|\/sample|\/export|\/import\/(?:review|commit)|\/[0-9a-f-]{36}(?:\/(?:edit|status|contact|delete|reset-link))?)$/ : resource === 'mrs' ? mrRoute : zone
    ? /^(?:|\/trash|\/export|\/import\/(?:review|commit)|\/[0-9a-f-]{36}(?:\/(?:edit|status|delete|restore))?)$/
    : /^(?:|\/export|\/import\/(?:review|commit)|\/[0-9a-f-]{36}(?:\/(?:edit|status|delete))?)$/;
  const dilutionSetup = resource === 'allergens' && path === '/setup-dilution'
    && body !== null && typeof body === 'object' && !Array.isArray(body)
    && file === undefined && !download && Object.keys(params).length === 0;
  const hsnLookup = resource === 'allergens' && path === '/hsn-lookup' && body === undefined && file === undefined && !download;
  const doctorMappingRoute = resource === 'doctors' && file === undefined && !download && (
    (!body && (['/mapping', '/mapping/references'].includes(path) || /^\/[0-9a-f-]{36}\/assignment-history$/.test(path)))
    || (body !== undefined && /^\/[0-9a-f-]{36}\/area$/.test(path))
  );
  const patientMappingRoute = resource === 'patients' && file === undefined && !download && (
    (body === undefined && (path === '/mappings' || /^\/[0-9a-f-]{36}\/assignment-history$/.test(path)))
    || (body !== null && typeof body === 'object' && !Array.isArray(body) && /^\/[0-9a-f-]{36}\/assignment$/.test(path))
  );
  const mrEmailAvailability = resource === 'mrs' && path === '/email-availability'
    && body !== null && typeof body === 'object' && !Array.isArray(body)
    && Object.keys(body).length === 1 && typeof body.email === 'string'
    && file === undefined && !download && Object.keys(params).length === 0;
  const doctorEmailAvailability = resource === 'doctors' && path === '/email-availability'
    && body !== null && typeof body === 'object' && !Array.isArray(body)
    && typeof body.email === 'string'
    && Object.keys(body).every((key) => key === 'email' || (key === 'doctorId' && (body.doctorId == null || typeof body.doctorId === 'string')))
    && file === undefined && !download && Object.keys(params).length === 0;
  // Reporting choices are GET-only; keep them outside the general MR route
  // allowlist so bodies, uploads and downloads cannot admit another operation.
  const mrReportingChoices = resource === 'mrs' && path === '/manager-choices'
    && body === undefined && file === undefined && !download
    && Object.keys(params).every((key) => ['query', 'limit', 'cursor', 'selected_id', 'edited_id', 'parent_type'].includes(key));
  const mrReportingFilterChoices = resource === 'mrs' && path === '/reporting-filter-choices'
    && body === undefined && file === undefined && !download
    && Object.keys(params).every((key) => ['query', 'limit', 'offset', 'include_saved'].includes(key));
  const salesTargetHistory = resource === 'sales-targets' && /^\/[0-9a-f-]{36}\/history$/.test(path)
    && file === undefined && !download && Object.keys(params).length === 0;
  const salesTargetRollupPreview = resource === 'sales-targets' && path === '/rollup-preview'
    && body === undefined && file === undefined && !download
    && params !== null && typeof params === 'object' && !Array.isArray(params)
    && (params instanceof URLSearchParams ? [...params.keys()] : Object.keys(params)).every((key) => ['mrId', 'startYear'].includes(key));
  if (!route.test(path) && !mrEmailAvailability && !doctorEmailAvailability && !mrReportingChoices && !mrReportingFilterChoices && !salesTargetHistory && !salesTargetRollupPreview && !dilutionSetup && !hsnLookup && !doctorMappingRoute && !patientMappingRoute
      && !(resource === 'product-categories' && path === '/tag-suggestions' && body === undefined && file === undefined && !download)
      && !(resource === 'patients' && path === '/language-choices' && body === undefined && file === undefined)
      && !(resource === 'doctors' && /^\/[0-9a-f-]{36}\/orders$/.test(path) && body === undefined && file === undefined && !download)
      && !(resource === 'headquarters' && path === '/zone-choices' && body === undefined && file === undefined)
      && !(resource === 'storage-locations' && /^\/postal\/[1-9][0-9]{5}$/.test(path))
      && !(resource === 'vendors' && path === '/filters' && body === undefined && file === undefined && !download)
      && !(['vendors', 'designations', 'headquarters', 'product-categories', 'opening-balances'].includes(resource) && path === '/sample') && !(resource === 'opening-balances' && path === '/references')) {
    throw new SessionError(`Unsupported ${label} operation.`);
  }
  if (path.startsWith('/postal/') && (body !== undefined || file !== undefined || download
      || Object.keys(params).some((key) => key !== 'action') || !['add', 'edit'].includes(params.action || 'add'))) {
    throw new SessionError(`Unsupported ${label} operation.`);
  }
  const epoch = generation;
  const readScope = contactReadScope();
  const owner = state.user?.id;
  let languageWriteDispatched = false;
  let languageWriteRejected = false;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || state.user?.id !== owner || readScope !== contactReadScope() || state.status !== 'authenticated' || !token) {
      const error = new SessionError('Your session changed. Sign in again before retrying.', 401);
      error.ambiguous = languageWriteDispatched && !languageWriteRejected;
      throw error;
    }
    if (!masterAllowed(state.user, resource, path, body !== undefined || file !== undefined, params, body)) {
      const error = new SessionError(`${label} access denied.`, 403);
      error.ambiguous = languageWriteDispatched && !languageWriteRejected;
      throw error;
    }
  };
  await sessionReady();
  check();
  const downloadKey = `${resource}/${path}/${params instanceof URLSearchParams ? (params.get('format') || 'csv') : (params.format || 'csv')}`;
  const initiation = download ? (serverInitiations.get(downloadKey) || crypto.randomUUID()) : null;
  if (download) serverInitiations.set(downloadKey, initiation);
  const downloadGuard = reportingIdentityGuard();
  const writing = body !== undefined || file !== undefined;
  const budget = (resource === 'mrs' && path === '/import/commit')
    || (resource === 'doctors' && ['/import/review', '/import/commit'].includes(path)) ? 150000 : 30000;
  const load = () => sessionFetch(`/api/v1/admin/${resource}${path}?${new URLSearchParams(params)}`, {
    method: writing ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, ...(download ? { 'X-Download-Initiation': initiation, 'X-Evexia-Export-Theme': readAdminTheme() } : {}), ...(exportDisplay ? { 'X-Evexia-Export-Display': exportDisplay } : {}), ...(writing ? { 'Content-Type': file ? 'application/octet-stream' : 'application/json' } : {}) },
    ...(writing ? { body: file || JSON.stringify(body) } : {}),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(budget)]) : AbortSignal.timeout(budget),
  }, check, !writing && !download && !['/sample', '/export'].includes(path));
  let response;
  try {
    languageWriteDispatched = (['languages', 'hsn', 'doctors', 'symptoms'].includes(resource) || salesTargetHistory) && writing && path !== '/import/review';
    response = await load();
    languageWriteRejected = response.status >= 400 && response.status < 500;
    if (response.status === 401 && writing) throw new SessionError('Session checked. Your draft is preserved; retry explicitly.', 401);
  } catch (error) {
    check();
    if (error instanceof SessionError) throw error;
    const failure = new SessionError(resource === 'doctors' && path === '/import/review'
      ? 'The file review did not finish. Nothing was saved. Check your connection and retry.'
      : writing
        ? 'Save outcome could not be confirmed. Refresh and inspect records before retrying; the server may have saved it.'
        : `Unable to load ${resource}. Check your connection and retry.`);
    failure.ambiguous = writing && path !== '/import/review';
    throw failure;
  }
  if (pending) await pending;
  check();
  let data;
  try { data = response.ok && download ? await response.blob() : await response.json(); }
  catch {
    check();
    const error = new SessionError(`${label} response could not be read. Refresh and inspect current records before retrying.`);
    error.ambiguous = writing && path !== '/import/review';
    throw error;
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 403 && state.user?.identity_kind === 'staff') await verifySession(false, 'admin');
    const error = new SessionError(response.status >= 500 && data?.error?.code !== unavailable
      ? `${label} service is unavailable. Your draft is preserved. Retry later; inspect records first if a save was pending.`
      : data?.error?.message || `${label} request failed. Review the details and retry.`, response.status);
    error.code = data?.error?.code;
    if (resource === 'mrs' && error.code === 'mr_email_duplicate') {
      error.message = 'This email is already used by an MR or Doctor. Enter a different email.';
      error.fields = { email: error.message };
    }
    if (resource === 'headquarters' && response.status === 422 && data?.error?.fields?.length) {
      error.fields = Object.fromEntries(data.error.fields
        .filter((item) => /^body\.(?:name|state_code|status|zone_id|areas(?:\.\d+\.(?:name|code|id))?)$/.test(item.field))
        .map((item) => [item.field.replace(/^body\./, ''), item.message || 'Check this field.']));
      error.message = 'Headquarter validation failed. Check the marked fields; nothing was saved.';
    }
    if (resource === 'vendors' && response.status === 422 && data?.error?.fields?.length) {
      error.fields = Object.fromEntries(data.error.fields.filter((item) => /^body\.[A-Za-z]+$/.test(item.field))
        .map((item) => [item.field.replace(/^body\./, ''), 'Check this required field, format and length.']));
      error.message = 'Vendor validation failed. Check the marked fields. Your draft is preserved.';
    }
    if (resource === 'sales-targets' && response.status === 422 && data?.error?.fields?.length) {
      error.fields = Object.fromEntries(data.error.fields.filter((item) => /^body\.[A-Za-z0-9]+$/.test(item.field)).map((item) => [item.field.replace(/^body\./, ''), item.message || 'Check this value.']));
      error.message = data?.error?.message || 'Sales target validation failed. Check the marked fields. Your draft is preserved.';
    }
    if (['doctors', 'patients'].includes(resource) && response.status === 422 && data?.error?.fields?.length) {
      const fields = [...new Set(data.error.fields.map((item) => item.field.replace(/^body\./, '')))];
      error.message = `${label} validation failed: ${fields.join(', ')}. Check required fields, formats and the documented limits. Nothing was saved.`;
    }
    if (response.status === 422 && data?.error?.fields?.length && [
      'hsn', 'zones', 'languages', 'courier-partners', 'designations', 'mrs', 'doctors', 'patients',
      'vendors', 'product-categories', 'storage-locations', 'headquarters', 'products',
      'allergens', 'sales-targets', 'opening-balances', 'opening-stock', 'symptoms',
    ].includes(resource)) {
      attachMasterValidation(error, data, label);
    }
    // A Language commit can have an uncertain outcome even when its safe
    // database error was mapped to "unavailable". Never encourage create replay.
    error.ambiguous = writing && path !== '/import/review' && response.status >= 500 && (['hsn', 'languages', 'headquarters', 'symptoms'].includes(resource) || error.code !== unavailable);
    // The server may have revoked one action without ending the staff session.
    // Refresh the authoritative matrix; never replay the denied operation.
    if (response.status === 403 && zone && state.user?.identity_kind === 'staff') await verifySession();
    throw error;
  }
  if (download) {
    if (!/^[0-9a-f-]{36}$/i.test(response.headers.get('X-Download-Log') || '')) {
      throw new SessionError('Download logging could not be confirmed. No file was released. Retry.');
    }
    serverDownloads.set(data, downloadGuard);
    serverInitiations.delete(downloadKey);
  }
  return data;
}
export function serverDownloadGuard(blob) {
  const guard = serverDownloads.get(blob);
  if (!guard) throw new SessionError('Server download acceptance is missing. No file was released.');
  guard();
  serverDownloads.delete(blob);
  return guard;
}
export const languageRequest = (path, options) => masterRequest('languages', path, options);
export const hsnRequest = (path, options) => masterRequest('hsn', path, options);
// Symptom master: list, create and POST /{id}/edit (name, status, expectedVersion). No import, export or delete.
export const symptomRequest = (path, options) => masterRequest('symptoms', path, options);
export const zoneRequest = (path, options) => masterRequest('zones', path, options);
export const courierRequest = (path, options) => masterRequest('courier-partners', path, options);
export const locationRequest = (path, options) => masterRequest('storage-locations', path, options);
export const designationRequest = (path, options) => masterRequest('designations', path, options);
export const salesTargetRequest = (path, options) => masterRequest('sales-targets', path, options);
export const vendorRequest = (path, options) => masterRequest('vendors', path, options);
export const allergenRequest = (path, options) => masterRequest('allergens', path, options);
export const mrRequest = (path, options) => masterRequest('mrs', path, options);
export const doctorRequest = (path, options) => masterRequest('doctors', path, options);
export const patientRequest = (path, options) => masterRequest('patients', path, options);
// Separate, read-only composition. Patient permission never becomes a file,
// clinical-record or order grant; the server authorizes each source independently.
export async function patient360Request(id, section, { params = {}, signal } = {}) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const binary = /^reports\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/source$/i.test(section);
  const allowed = {
    identity: [], results: ['limit', 'offset'], reports: ['limit', 'offset'],
    episodes: ['start', 'end', 'limit', 'offset'], orders: ['family', 'limit', 'offset'],
  };
  if (!uuid.test(id) || (!Object.hasOwn(allowed, section) && !binary)
      || Object.keys(params).some((key) => !(binary ? [] : allowed[section]).includes(key))) {
    throw new SessionError('Unsupported Patient 360 request.');
  }
  await sessionReady();
  const portal = state.user?.identity_kind === 'doctor' ? 'doctor' : 'admin';
  const epoch = generation, owner = state.user?.id, doctor = state.user?.doctor_id;
  const check = () => {
    signal?.throwIfAborted();
    const current = state.user;
    if (!owner || !token || epoch !== generation || state.status !== 'authenticated' || current?.id !== owner
        || (portal === 'doctor' ? current.identity_kind !== 'doctor' || !doctor || current.doctor_id !== doctor
          : !canViewMaster(current, 'patient'))) {
      throw new SessionError('Patient 360 requires a verified account with Patient access.', 403);
    }
  };
  check();
  const query = new URLSearchParams(params).toString();
  let response, data;
  try {
    response = await readFetch(`/api/v1/patient-360/${encodeURIComponent(id)}/${section}${query ? `?${query}` : ''}`, {
      credentials: 'same-origin', cache: 'no-store', headers: { Authorization: `Bearer ${token}` },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
    });
    data = response.ok && binary ? await response.blob() : await response.json().catch(() => null);
  } catch (cause) {
    if (signal?.aborted) throw cause;
    throw new SessionError('This Patient 360 section could not be read. Retry explicitly.');
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, portal);
    throw Object.assign(new SessionError(
      [403, 404].includes(response.status) ? 'This source is not available to your current account.'
        : response.status === 503 ? 'A saved-source prerequisite is unavailable; activation may be pending.'
          : data?.error?.message || 'The section could not be loaded. Retry explicitly.',
      response.status), { code: data?.error?.code });
  }
  if (binary) {
    if (!(data instanceof Blob) || data.type !== 'application/pdf' || !data.size || data.size > 10 * 1024 * 1024) {
      throw new SessionError('The private report could not be read safely. Retry explicitly.');
    }
    return data;
  }
  const page = (entry) => data && ['available', 'restricted', 'unavailable'].includes(data.state)
    && Array.isArray(data.items) && data.items.length <= 25 && Number.isSafeInteger(data.offset) && data.offset >= 0
    && data.limit === 25 && (data.total === null || (Number.isSafeInteger(data.total) && data.total >= 0))
    && data.items.every(entry);
  const text = (value) => typeof value === 'string';
  const report = (r) => r && uuid.test(r.id) && text(r.type) && text(r.source) && text(r.sourcePath)
    && (new RegExp(`^/api/v1/patient-360/${id}/reports/[0-9a-f-]{36}/[0-9a-f-]{36}/source$`, 'i').test(r.sourcePath)
      || /^\/admin\/orders\/immunotherapy\/[0-9a-f-]{36}$/i.test(r.sourcePath));
  const valid = section === 'identity' ? data && data.id === id && text(data.name) && text(data.code)
    && text(data.gender) && ['active', 'inactive'].includes(data.status) && Number.isFinite(Date.parse(data.registeredAt))
    && data.registrationBasis === 'Patient Master creation timestamp' && data.careStartedAt === null
    : section === 'results' ? page((r) => r && uuid.test(r.appointmentId) && r.histamine && r.saline
      && Array.isArray(r.rows) && Array.isArray(r.ranked_rows) && Array.isArray(r.reports) && r.reports.every(report))
      : section === 'episodes' ? page((e) => validEpisode(e) && e.patientId === id)
        && Array.isArray(data.frequency) && data.frequency.every((r) => text(r.date) && Number.isSafeInteger(r.count) && r.count > 0)
        && Array.isArray(data.symptoms) && data.symptoms.every((r) => text(r.date) && text(r.name) && Number.isSafeInteger(r.count) && r.count > 0)
        && text(data.coverage) && text(data.start) && text(data.end)
        : section === 'reports' ? page(report) && text(data.explanation)
          : page((o) => o && uuid.test(o.id) && o.family === params.family && text(o.number) && text(o.status)
            && Array.isArray(o.identifiers) && o.identifiers.every(text) && o.reportAssociation === 'Not linked'
            && ['available', 'restricted'].includes(o.deliveryState)
            && (o.detailPath === null || /^\/admin\/orders\/(?:immunotherapy|kits-consumables|spt|lupin)\/[0-9a-f-]{36}$/i.test(o.detailPath)))
            && text(data.explanation);
  if (!valid) throw new SessionError('Patient 360 returned an unreadable response. Retry explicitly.');
  return data;
}
export const headquarterRequest = (path, options) => masterRequest('headquarters', path, options);
export const productCategoryRequest = (path, options) => masterRequest('product-categories', path, options);
export const openingBalanceRequest = (path, options) => masterRequest('opening-balances', path, options);

export const purchaseReceivedRequest = (path, options) => purchaseOrderRequest(path, options, 'purchase-received');
export const inventoryRequest = (path, options) => purchaseOrderRequest(path, options, 'inventory');
export const inHouseStockRequest = (path, options) => purchaseOrderRequest(path, options, 'in-house-stock');


/** Opening Stock transport: JSON, multipart review and logged blob downloads. */
// Public, read-only runtime evidence; never starts compatibility/release checks,
// refreshes an auth cookie, reloads the page or sends/replays a stock command.
export async function openingStockEditAvailability(signal) {
  const unavailable = () => {
    const error = new SessionError('Opening stock editing is unavailable on the running API or database. Keep this page open and retry after the opening-only update is activated.', 503);
    error.code = 'opening_edit_unavailable';
    return error;
  };
  try {
    const options = {
      credentials: 'same-origin', cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    };
    const version = await fetch('/api/v1/version', options);
    const identity = version.ok ? await version.json() : null;
    // Newer coordinated schemas retain opening corrections. Use the running
    // API's explicit support, then readiness to verify its database capability.
    // Keep compatibility with the original opening-only API.
    if (identity?.capabilities?.openingStockEdit !== true
        && identity?.release?.schema !== '0098_opening_corrections') throw unavailable();
    const readiness = await fetch('/api/v1/health/readiness', options);
    if (!readiness.ok || (await readiness.json())?.status !== 'ready') throw unavailable();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw unavailable();
  }
}

export async function openingStockRequest(path = '', { body, params = {}, signal, method, file, download } = {}) {
  const exportDisplay = download && path === '/export' ? exportPreferenceHeader(captureExportPreferences()) : null;
  const uid = '[0-9a-f-]{36}';
  const ok = new RegExp(`^(?:|/references/items|/filter-references/(?:categories|allergens)|/preview|/sample|/export|/import/review|/requests/${uid}|/${uid}(?:/(?:activity|analytics|edit(?:/preview)?))?)$`, 'i');
  if (!ok.test(path)) throw new SessionError('Unsupported opening stock operation.');
  const writing = body !== undefined || file !== undefined;
  const mutation = writing && !path.endsWith('/preview') && path !== '/import/review';
  const epoch = generation; const owner = state.user?.id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || state.user?.id !== owner || state.status !== 'authenticated' || !token) {
      const e = new SessionError('Your session changed. Your draft is preserved; sign in again before retrying.', 401); e.ambiguous = mutation; throw e;
    }
    if (!workflowAllowed(state.user, 'opening-stock', path, { body, params, method, file })) throw new SessionError('Opening Stock access denied.', 403);
  };
  await sessionReady();
  check();
  const search = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (k === 'allergen_ids' && Array.isArray(v)) {
      v.forEach((id) => { if (id !== '' && id != null) search.append(k, String(id)); });
    } else if (v !== '' && v != null) search.set(k, String(v));
  });
  const downloadKey = `opening-stock/${path}/${search}`;
  const initiation = download ? (serverInitiations.get(downloadKey) || crypto.randomUUID()) : null;
  if (download) serverInitiations.set(downloadKey, initiation);
  const downloadGuard = reportingIdentityGuard();
  let form;
  if (file !== undefined) { form = new FormData(); form.append('file', file); }
  let response, data;
  try {
    response = await readFetch(`/api/v1/admin/opening-stock${path}${search.size ? `?${search}` : ''}`, {
      method: writing ? 'POST' : (method || 'GET'), credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(download ? { 'X-Download-Initiation': initiation, 'X-Evexia-Export-Theme': readAdminTheme() } : {}), ...(exportDisplay ? { 'X-Evexia-Export-Display': exportDisplay } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(form ? { body: form } : body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000),
    });
    data = response.ok && download ? await response.blob() : await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    const e = new SessionError(mutation ? 'Save outcome is unconfirmed. Your draft is preserved; check the outcome before saving again.' : 'Opening stock could not be loaded. Check your connection and retry.');
    e.ambiguous = mutation; throw e;
  }
  if (pending) await pending;
  try { check(); } catch (e) { e.ambiguous = mutation; throw e; }
  if (!response.ok) {
    if (response.status === 403 && state.user?.identity_kind === 'staff') await verifySession(false, 'admin');
    if (response.status === 401) { await verifySession(true, 'admin'); const e = new SessionError('Session checked. Your draft is preserved; retry explicitly.', 401); e.ambiguous = mutation; throw e; }
    if (!writing && path === '/references/items') {
      const failure = inventoryReadFailure('/opening-stock/references/items', { response, data });
      throw Object.assign(new SessionError(failure.message, failure.status), failure);
    }
    const editing = /^\/[0-9a-f-]{36}\/edit(?:\/preview)?$/i.test(path);
    const missingEditRoute = editing && response.status === 404 && data?.error?.code === 'not_found';
    const e = new SessionError(missingEditRoute ? 'Opening stock editing is unavailable on the running server. Keep this page open and retry after the opening-only update is activated.'
      : editing && response.status === 503 && data?.error?.code === 'inventory_unavailable' ? 'Opening stock editing is unavailable because its database or encrypted storage is not ready. Keep this page open; do not submit a replacement save until any pending outcome is checked.'
      : response.status === 403 ? 'Your current saved role does not allow this opening stock operation.'
      : response.status >= 500 ? 'Opening stock service is unavailable. Your draft is preserved; check the outcome before saving again.'
      : typeof data?.error?.message === 'string' ? data.error.message : 'Opening stock fields are invalid. Check quantities, rates and references.', response.status);
    e.code = data?.error?.code;
    if (response.status === 422) attachMasterValidation(e, data, 'Opening stock');
    e.ambiguous = mutation && response.status >= 500; throw e;
  }
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (mutation) {
    const editing = /^\/[0-9a-f-]{36}\/edit$/i.test(path);
    const expected = new Set((body?.rows || []).map((r) => `${r.sourceId}:${r.rowId}`));
    const expectedExpiry = new Map((body?.rows || []).map((r) => [`${r.sourceId}:${r.rowId}`, r.expiryDate ?? null]));
    const returned = new Set((data?.records || []).map((r) => `${r.sourceId}:${r.rowId}`));
    // New openings use hundredths; retry/import results can retain immutable
    // thousandth snapshots. Validate their strings without rounding evidence.
    const savedQuantity = (value) => typeof value === 'string' && /^\d+\.\d{2,3}$/.test(value);
    if (!Array.isArray(data?.records) || !Number.isSafeInteger(data.postedCount) || data.postedCount < 0
        || !Number.isSafeInteger(data.alreadyImportedCount) || data.alreadyImportedCount < 0
        || data.postedCount + data.alreadyImportedCount !== data.records.length
        || returned.size !== data.records.length
        || data.records.some((r) => !uuidPattern.test(r.id) || !uuidPattern.test(r.lotId)
          || (!editing && !expected.has(`${r.sourceId}:${r.rowId}`)) || r.source !== 'opening'
          || (editing ? r.id !== path.split('/')[1] || r.version !== body.expectedVersion + 1
            || r.itemId !== body.itemId || r.itemKind !== body.itemKind || r.locationId !== body.locationId
            || r.recordedDate !== body.recordedDate || (r.expiryDate ?? null) !== (body.expiryDate ?? null)
            : r.state !== 'already_imported' && (r.expiryDate ?? null) !== expectedExpiry.get(`${r.sourceId}:${r.rowId}`))
          || !savedQuantity(r.quantity) || !/^\d+\.\d{2}$/.test(r.unitRate))) {
      const e = new SessionError('The server save response is incomplete. Keep this draft and check the save outcome before another save.');
      e.ambiguous = true; throw e;
    }
  }
  if (download) {
    if (!/^[0-9a-f-]{36}$/i.test(response.headers.get('X-Download-Log') || '')) throw new SessionError('Download logging could not be confirmed. No file was released. Retry.');
    serverDownloads.set(data, downloadGuard); serverInitiations.delete(downloadKey);
  }
  return data;
}
export const productMasterRequest = (path, options) => purchaseOrderRequest(path, options, 'products');
export async function purchaseOrderRequest(path = '', { body, params = {}, signal, method, file, download } = {}, resource = 'purchase-orders') {
  const pricingTransfer = resource === 'pricing-rules'
    && ['/combinations/sample', '/combinations/export', '/combinations/import/review',
      '/combinations/import/commit', '/combinations/import/recover'].includes(path);
  const pricingTransferFile = pricingTransfer && ['/combinations/import/review', '/combinations/import/commit'].includes(path);
  const pricingTransferDownload = pricingTransfer && ['/combinations/sample', '/combinations/export'].includes(path);
  if (pricingTransfer && (method !== undefined
    || (pricingTransferFile ? file === undefined || body !== undefined || Boolean(download)
      : pricingTransferDownload ? !download || file !== undefined || body !== undefined
        : body === undefined || file !== undefined || Boolean(download)))) {
    throw new SessionError('Unsupported Pricing Rules transfer operation.');
  }
  const unifiedDraftRead = resource === 'order-drafts' && path === '' && body === undefined && file === undefined
    && (method === undefined || method === 'GET') && !download;
  if (resource === 'order-drafts' && !unifiedDraftRead) throw new SessionError('Unsupported draft listing operation.');
  const draftResource = /^order-drafts\/(?:immunotherapy|kits|lupin)$/.test(resource);
  const draftKind = draftResource ? resource.split('/')[1] : null;
  const draftSubmission = draftResource && path.endsWith('/submit');
  const combinationOperation = resource === 'pricing-rules'
    && /^\/combinations\/(?:categories|scope-categories|saved-categories|saved-allergens|bulk-generate|bulk-save|generate|save|groups(?:\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(?:PD|DD|B[1-8]))?|rules(?:\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\/(?:status|status-history))?)?|(?:allergens|history)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(path);
  const combinationStatus = combinationOperation && path.endsWith('/status');
  // Submission returns the normal order contract, never a Purchase Order.
  const responseResource = draftSubmission ? `${draftKind}-orders` : resource;
  const allowed = unifiedDraftRead ? /^$/ : draftResource
    ? /^(?:|\/[0-9a-f-]{36}(?:\/submit)?)$/i
    : resource === 'order-cancellations'
    ? /^\/(?:immunotherapy|kits|spt|lupin)\/[0-9a-f-]{36}\/(?:review|cancel|requests\/[0-9a-f-]{36})$/i
    : resource === 'pricing-rules'
    ? /(?!)/
    : resource === 'gst-settings'
    ? /^(?:|\/history|\/reference)$/
    : resource === 'low-stock-settings'
    ? /^(?:|\/requests\/[0-9a-f-]{36}\/reconcile)$/i
    : resource === 'invoice-settings'
    ? /^(?:|\/history|\/qr\/[1-9][0-9]{0,9}|\/requests\/[0-9a-f-]{36}\/reconcile)$/i
    : resource === 'immunotherapy-extract-settings'
    ? /^\/(?:categories|bulk\/(?:snapshot|save)|[0-9a-f-]{36})$/i
    : resource === 'settlements'
    ? /^(?:|\/transactions(?:\/[0-9a-f-]{36}\/verify)?|\/credit-notes(?:\/[0-9a-f-]{36}(?:\/revert)?)?|\/credit-requests\/[0-9a-f-]{36}|\/references\/(?:doctors|mrs|patients)|\/requests\/[0-9a-f-]{36}|\/history\/(?:IT|Kit|SPT|Lupin)\/[0-9a-f-]{36})$/
    : resource === 'in-house-stock'
    ? /^(?:|\/preview|\/export|\/references\/(?:allergens|locations)|\/requests\/[0-9a-f-]{36}|\/[0-9a-f-]{36})$/i
    : resource === 'shipments'
    ? /^(?:|\/(?:export|couriers)|\/(?:Kit|IT|Lupin|SPT)\/[0-9a-f-]{36}(?:\/(?:ship|delivery|delivered|return))?)$/
    : resource === 'spt-orders'
    ? /^(?:|\/(?:export|patients|import\/(?:review|commit))|\/references\/(?:patients|doctors|mrs)|\/[0-9a-f-]{36}(?:\/(?:edit|approve|reject|resubmit|irn(?:\/correct)?))?)$/i
    : resource === 'lupin-orders'
    ? /^(?:|\/(?:export|policy|import\/(?:review|commit))|\/references\/(?:patients|doctors|mrs)|\/attachments\/[0-9a-f-]{36}\/cancel|\/[0-9a-f-]{36}(?:\/(?:edit|approve|reject|resubmit|irn(?:\/correct)?))?)$/i
    : resource === 'immunotherapy-orders'
    ? /^(?:|\/(?:export|policy|stock-shortages|finished-matches|patient-registration|patient-languages|import\/(?:review|commit))|\/patients\/[0-9a-f-]{36}\/next-dosage|\/references\/(?:patients|doctors|mrs|allergens)|\/[0-9a-f-]{36}(?:\/(?:edit|approve|reject|resubmit|irn(?:\/correct)?))?)$/i
    : resource === 'kits-orders'
    ? /^(?:|\/(?:gst-evidence|export|policy|patient-registration|patient-languages|import\/(?:review|commit))|\/references\/(?:patients|doctors|mrs|allergens)|\/[0-9a-f-]{36}(?:\/(?:edit|business-parking|approve|reject|resubmit|irn(?:\/correct)?))?)$/i
    : resource === 'products'
    ? /^(?:|\/sample|\/export|\/import\/(?:review|commit)|\/references|\/filter-references\/(?:categories|allergens)|\/assemblies(?:\/preview|\/[0-9a-f-]{36})?|\/requests\/[0-9a-f-]{36}|\/[0-9a-f-]{36}(?:\/(?:status|activity|analytics|assemblies))?)$/i
    : resource === 'inventory'
    ? /^\/(?:low-stock-alerts|consumption(?:\/(?:export|filter-options|choices|manual(?:\/[0-9a-f-]{36}\/edit)?))?|stock(?:\/[0-9a-f-]{36}\/(?:history|ledger|adjustment-choices))?|adjustments(?:\/(?:preview|export|sample|filter-options|import\/(?:review|commit))|\/[0-9a-f-]{36}(?:\/edit(?:\/preview)?)?)?|adjustment-requests\/[0-9a-f-]{36}|initialization|references\/(?:locations|staff|lots|movement-sources|movement-destinations|movement-allergens)|requests\/[0-9a-f-]{36}|expiry(?:\/(?:reconcile|review|disposals|costs)|\/requests\/[0-9a-f-]{36}|\/early-flush(?:\/review)?|\/finished(?:\/(?:review|disposals|[0-9a-f-]{36}))?)?|movements(?:\/preview|\/[0-9a-f-]{36}(?:\/(?:activity|analytics))?)?)$/i
    : resource === 'purchase-received'
    ? /^(?:|\/(?:export|activity|analytics|preview|filter-options|batch-settings|batch-allocations)|\/references\/(?:staff|orders)|\/(?:sources|requests)\/[0-9a-f-]{36}|\/[0-9a-f-]{36}(?:\/(?:preview|edit|delete|documents|history))?)$/i
    : /^(?:|\/(?:export|overview|activity|analytics|preview)|\/(?:references|filter-options)\/(?:vendors|locations|products)|\/[0-9a-f-]{36}(?:\/(?:preview|edit|delete|documents|history))?)$/i;
  const immunotherapyDecision = resource === 'immunotherapy-orders'
    && /^\/[0-9a-f-]{36}\/(?:approve|reject|resubmit)$/i.test(path);
  const lupinDecision = resource === 'lupin-orders'
    && /^\/[0-9a-f-]{36}\/(?:approve|reject)$/i.test(path);
  const irnWrite = ['immunotherapy-orders', 'kits-orders', 'spt-orders', 'lupin-orders'].includes(resource)
    && /^\/[0-9a-f-]{36}\/irn(?:\/correct)?$/i.test(path);
  const eligibilityPreview = ['immunotherapy-orders', 'kits-orders', 'spt-orders', 'lupin-orders'].includes(resource) && path === '/eligibility';
  const orderFinancialRead = ['kits-orders', 'spt-orders', 'lupin-orders'].includes(resource)
    && /^\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/financial-review$/i.test(path);
  const immBatchRead = resource === 'immunotherapy-orders'
    && /^\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/batch-review$/i.test(path);
  const immShortageRead = resource === 'immunotherapy-orders' && path === '/stock-shortages';
  const freeKitSettingsOperation = resource === 'kits-orders' && path === '/free-kit-settings';
  // Exact MR-self summary only; never admit payloads, transfers or write methods.
  const mrFinancialSummaryRead = resource === 'spt-orders' && path === '/mr-financial-summary';
  const consumptionRead = resource === 'inventory'
    && (path === '/consumption' || path === '/consumption/choices' || path === '/consumption/filter-options');
  const adjustmentFilterRead = resource === 'inventory' && path === '/adjustments/filter-options';
  const manualConsumptionWrite = resource === 'inventory' && (path === '/consumption/manual' || /^\/consumption\/manual\/[0-9a-f-]{36}\/edit$/i.test(path));
  if ((!allowed.test(path) && !combinationOperation && !pricingTransfer && !eligibilityPreview && !orderFinancialRead && !immBatchRead && !mrFinancialSummaryRead && !freeKitSettingsOperation)
      || ((consumptionRead || adjustmentFilterRead) && (body !== undefined || file !== undefined || download || (method !== undefined && method !== 'GET')))
      || (manualConsumptionWrite && (body === undefined || file !== undefined || download || (method !== undefined && method !== 'POST')))
      || (immBatchRead && (body !== undefined || file !== undefined || download || method !== undefined
        || state.user?.identity_kind === 'mr' || !Number.isSafeInteger(params.expected_version) || params.expected_version < 1
        || Object.keys(params).some((key) => key !== 'expected_version')))
      || (immShortageRead && (body !== undefined || file !== undefined || download || method !== undefined
        || state.user?.identity_kind === 'mr'))
      || (freeKitSettingsOperation && (file !== undefined || download || method !== undefined))
      || (mrFinancialSummaryRead && (body !== undefined || file !== undefined
        || (download !== undefined && download !== false) || (method !== undefined && method !== 'GET')))
      || (orderFinancialRead && (body !== undefined || file !== undefined || download || method !== undefined))
      || ((immunotherapyDecision || lupinDecision || eligibilityPreview) && body === undefined)
      || (irnWrite && (body === undefined || file !== undefined || download
        || (method !== undefined && method !== 'POST')))) {
    throw new SessionError(resource === 'pricing-rules'
      ? 'Unsupported Pricing Rules configuration operation.' : 'Unsupported purchase order operation.');
  }
  const inventoryTransferFile = resource === 'inventory' && ['/adjustments/import/review', '/adjustments/import/commit'].includes(path);
  const inventoryTransferDownload = resource === 'inventory' && ['/consumption/export', '/adjustments/export', '/adjustments/sample'].includes(path);
  if ((file !== undefined && !pricingTransferFile && !inventoryTransferFile && (resource !== 'products' || !['/import/review', '/import/commit'].includes(path)))
      || (download && !pricingTransferDownload && !inventoryTransferDownload && (resource !== 'products' || !['/sample', '/export'].includes(path)))) {
    throw new SessionError('Unsupported product transfer operation.');
  }
  const uid = '[0-9a-f-]{36}';
  const methodRoutes = { PUT: new RegExp(`^/${uid}$`, 'i'), PATCH: new RegExp(`^/${uid}/status$`, 'i'), DELETE: new RegExp(`^/${uid}$`, 'i') };
  if (method !== undefined && !unifiedDraftRead && !mrFinancialSummaryRead && (resource !== 'products' || !methodRoutes[method]?.test(path) || body === undefined)) {
    throw new SessionError('Unsupported purchase order operation.');
  }
  const writing = body !== undefined || file !== undefined;
  if (resource === 'immunotherapy-extract-settings' && (
    path === '/categories' ? writing : path.startsWith('/bulk/') && !writing)) {
    throw new SessionError('Unsupported Extract & Dilution operation.');
  }
  if (resource === 'low-stock-settings' && (file !== undefined || download || method !== undefined
      || (path !== '' && !writing))) throw new SessionError('Unsupported low-stock Settings operation.');
  if (resource === 'invoice-settings' && (file !== undefined || download || method !== undefined
    || (writing && path !== '' && !/^\/requests\/[0-9a-f-]{36}\/reconcile$/i.test(path))
    || (!writing && path.endsWith('/reconcile')))) {
    throw new SessionError('Unsupported Invoice Details operation.');
  }
  const settlementVerification = resource === 'settlements' && /^\/transactions\/[0-9a-f-]{36}\/verify$/.test(path);
  const creditOperation = resource === 'settlements' && /^\/credit-(?:notes|requests)(?:\/|$)/.test(path);
  const creditMutation = creditOperation && ((path === '/credit-notes' && writing) || path.endsWith('/revert'));
  if (resource === 'pricing-rules' && !pricingTransfer && (file !== undefined || download || method !== undefined
    || writing !== (combinationStatus || ['/combinations/generate', '/combinations/save', '/combinations/bulk-generate', '/combinations/bulk-save'].includes(path)))) {
    throw new SessionError('Unsupported Pricing Rules configuration operation.');
  }
  if (resource === 'settlements' && writing !== (path === '/transactions' || settlementVerification || creditMutation)) {
    throw new SessionError('Unsupported settlement operation. Use Add payment or explicit transaction verification.');
  }
  if (resource === 'in-house-stock' && writing && path !== '' && path !== '/preview') {
    throw new SessionError('Concentrate reserves are append-only.');
  }
  if (resource === 'shipments' && (writing !== /\/(?:ship|delivery|delivered|return)$/.test(path))) {
    throw new SessionError('Unsupported shipment operation.');
  }
  if (writing && ['purchase-orders', 'purchase-received'].includes(resource) && /\/(?:documents|history)$/.test(path)) {
    throw new SessionError('Saved documents and history are read-only.');
  }
  const httpMethod = method || (writing ? 'POST' : 'GET');
  const epoch = generation;
  const readScope = contactReadScope();
  const owner = state.user?.id;
  const finishedMatchRead = resource === 'immunotherapy-orders' && path === '/finished-matches';
  const mutation = writing && !eligibilityPreview && !finishedMatchRead && !(combinationOperation && ['/combinations/generate', '/combinations/bulk-generate'].includes(path))
    && !(resource === 'immunotherapy-extract-settings' && path === '/bulk/snapshot')
    && !path.endsWith('/preview') && path !== '/import/review' && path !== '/combinations/import/review' && path !== '/adjustments/import/review';
  const gstSettingsOperation = resource === 'gst-settings';
  const invoiceSettingsOperation = ['invoice-settings', 'low-stock-settings'].includes(resource);
  const sharedSettingsLabel = resource === 'low-stock-settings' ? 'Cron Jobs' : 'Invoice Details';
  const extractSettingsOperation = resource === 'immunotherapy-extract-settings';
  const batchOperation = resource === 'purchase-received' && ['/batch-settings', '/batch-allocations'].includes(path);
  const mrOrder = !creditOperation && (unifiedDraftRead || draftResource || ['immunotherapy-orders', 'kits-orders', 'spt-orders', 'lupin-orders', 'settlements'].includes(resource)) && state.user?.identity_kind === 'mr';
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || state.user?.id !== owner || readScope !== contactReadScope() || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your session changed. Your draft is preserved; sign in again before retrying.', 401);
    }
    if (mrFinancialSummaryRead && (state.user?.identity_kind !== 'mr' || !state.user?.mr_id)) {
      throw new SessionError('Financial restrictions require your saved MR identity.', 403);
    }
    if (resource === 'settlements' && state.user?.identity_kind !== 'mr'
        && !workflowAllowed(state.user, resource, path, { body, params, method, file })) {
      throw new SessionError('A saved Accounts permission is required. Cash posting remains exclusive to the owning MR.', 403);
    }
    if (irnWrite && !workflowAllowed(state.user, resource, path, { body, params, method, file })) {
      throw new SessionError('Order approval access is required to record IRNs.', 403);
    }
    // MR transport bypass applies only to ownership-scoped operations, never
    // Lupin Admin decisions. Recheck on every send/recovery attempt.
    if ((!mrOrder || lupinDecision) && !workflowAllowed(state.user, resource, path, { body, params, method, file })) {
      throw new SessionError('Workspace operation access denied.', 403);
    }
  };
  await sessionReady();
  check();
  const downloadKey = `${resource}/${path}/${new URLSearchParams(params)}`;
  const initiation = download ? (serverInitiations.get(downloadKey) || crypto.randomUUID()) : null;
  if (download) serverInitiations.set(downloadKey, initiation);
  const downloadGuard = download ? reportingIdentityGuard() : null;
  const form = file === undefined ? null : new FormData();
  if (form) form.append('file', file);
  const uncertain = (reason = 'delivery') => {
    if (resource === 'products' && path === '/references' && !writing) {
      return new SessionError(productReferenceMessage({ status: response?.status, code: data?.error?.code, reason }), response?.status || 0);
    }
    if (resource === 'inventory' && !mutation) {
      const details = inventoryReadFailure(path, { response, data, reason });
      return Object.assign(new SessionError(details.message, details.status), details);
    }
    if (extractSettingsOperation) return extractSettingsFailure({
      mutation, reason, status: response?.status || 0, code: data?.error?.code,
      requestId: response?.headers.get('X-Request-ID') || data?.error?.request_id,
    });
    const error = new SessionError(invoiceSettingsOperation
      ? mutation ? `${sharedSettingsLabel} save outcome is unconfirmed. Your edits are preserved. Reconcile this save before trying again.`
        : `${sharedSettingsLabel} could not be loaded. Your edits are preserved; retry loading.`
      : resource === 'pricing-rules'
      ? mutation ? 'Pricing Rule save outcome is unconfirmed. Your editor is preserved. Retry only the unchanged submission to confirm or finish it safely.'
        : pricingReadMessage(path, { reason, status: response?.status, code: data?.error?.code })
      : resource === 'settlements'
      ? mutation ? 'Transaction outcome is unconfirmed. Keep this dialog open and retry the exact same transaction.'
        : 'Settlements could not be loaded. Check your connection and retry.'
      : gstSettingsOperation
      ? mutation ? 'Applicable GST save could not be confirmed. Keep this editor open and retry the unchanged save.'
        : 'Applicable GST could not be loaded. Your edits are preserved; retry loading.'
      : batchOperation
      ? 'Batch settings or allocation could not be confirmed. Your draft is preserved. Retry the same allocation, or load saved settings before saving again.'
      : resource === 'in-house-stock'
      ? mutation ? 'Save outcome is unconfirmed. Your draft is preserved; check the save outcome before another save.'
        : 'Unable to load in-house concentrate reserves. Check your connection and retry.'
      : resource === 'products'
      ? mutation ? 'Product Master save outcome is unconfirmed. Check the save outcome before saving again. Your draft is preserved.'
        : 'Unable to load Product Master data. Check your connection and retry.'
      : (unifiedDraftRead || draftResource)
      ? mutation ? draftSubmission
        ? 'Order submission outcome is unconfirmed. Keep this editor open and retry the unchanged submission.'
        : 'Draft save outcome is unconfirmed. Keep this editor open and retry the unchanged draft save.'
        : 'Unable to load saved drafts. Check your connection and retry.'
      : mutation
      ? 'Save outcome is unconfirmed. Retry the same reviewed order to check or finish this save safely.'
      : 'Unable to load purchase orders. Check your connection and retry.');
    if (resource === 'pricing-rules' && !mutation) {
      error.status = response?.status || 0;
      error.code = data?.error?.code;
    }
    error.ambiguous = mutation;
    return error;
  };
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (((resource === 'products' && key === 'allergen_ids') || (resource === 'pricing-rules' && key === 'categoryIds')) && Array.isArray(value)) {
      value.forEach((id) => search.append(key, String(id)));
    } else if (value !== '' && value != null) search.set(key, String(value));
  });
  const exportDisplay = download && ['/consumption/export', '/adjustments/export'].includes(path)
    ? exportPreferenceHeader(captureExportPreferences()) : null;
  let response, data;
  const expectedExtractRows = mutation && extractSettingsOperation ? expectedExtractSaveRows(body.rows) : null;
  try {
    response = await readFetch(`/api/v1/admin/${resource}${path}${search.size ? `?${search}` : ''}`, {
      method: httpMethod, credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(download ? { 'X-Download-Initiation': initiation, 'X-Evexia-Export-Theme': readAdminTheme() } : {}),
        ...(exportDisplay ? { 'X-Evexia-Export-Display': exportDisplay } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(form ? { body: form } : body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(file ? 60000 : 20000)]) : AbortSignal.timeout(file ? 60000 : 20000),
    });
    data = response.ok && download ? await response.blob() : await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    // A received HTTP/invalid-JSON reply is not evidence of a connection failure.
    throw uncertain(response ? response.ok ? 'response' : 'service' : 'delivery');
  }
  if (pending) await pending;
  try { check(); } catch (error) { error.ambiguous = mutation; throw error; }
  if (!response.ok) {
    if (extractSettingsOperation) {
      if (response.status === 401) await verifySession(true, 'admin');
      throw uncertain('service');
    }
    if (response.status === 403 && state.user?.identity_kind === 'staff') await verifySession(false, 'admin');
    if (response.status === 401) {
      await verifySession(true, mrOrder ? 'mr' : 'admin');
      if (resource === 'inventory' && !mutation) throw uncertain('service');
      const error = new SessionError('Session checked. Your draft is preserved; retry explicitly.', 401);
      error.ambiguous = mutation;
      throw error;
    }
    if (resource === 'inventory' && !mutation) {
      if ((inventoryTransferFile || inventoryTransferDownload) && response.status >= 400 && response.status < 500 && typeof data?.error?.message === 'string') {
        const failure = new SessionError(data.error.message, response.status);
        failure.code = data.error.code;
        throw failure;
      }
      throw uncertain('service');
    }
    if (resource === 'products' && path === '/references' && !writing) throw uncertain('service');
    // Only the generic router 404 means endpoint availability is in question.
    // Preserve imm_not_found, authorization, stale-order and other domain errors.
    const missingBatchEndpoint = immBatchRead && response.status === 404
      && ((data?.error?.code === 'not_found' && data.error.message === 'Not Found')
        || (!data?.error && data?.detail === 'Not Found'));
    const error = new SessionError(missingBatchEndpoint
      ? 'The batch-review endpoint could not be found. Ask an operator to confirm the running API version and routing with separate authorization, then retry. Stock availability is unknown; approval still requires a successful review.'
      : invoiceSettingsOperation
      ? response.status === 403 ? `${sharedSettingsLabel} require the protected Super Admin.`
        : response.status === 409 ? `${sharedSettingsLabel} changed or this save identity was closed. Load saved values and compare your kept edits.`
        : response.status === 422 ? resource === 'low-stock-settings'
          ? 'Check the recurrence, start date, time and additional email rows. Your edits are preserved.'
          : 'Check the highlighted Invoice Details fields and QR image limits. Your edits are preserved.'
        : [404, 405].includes(response.status) ? `${sharedSettingsLabel} are unavailable. The prepared API and schema need approved activation.`
        : resource === 'low-stock-settings' && response.status === 503
          ? 'Cron Jobs storage is unavailable. Retry loading, or ask an operator to review approved schema activation. Your edits are preserved; no empty configuration is assumed.'
          : uncertain('service').message
      : resource === 'pricing-rules'
      ? pricingTransfer ? typeof data?.error?.message === 'string' && /^combination_/.test(data?.error?.code || '')
          ? data.error.message : 'Pricing Rules transfer failed. Check the file, filters and current session; no partial import or export is provided.'
        : !mutation ? pricingReadMessage(path, { status: response.status, code: data?.error?.code, fields: data?.error?.fields })
        : response.status === 403 ? 'Pricing Rules require the protected Super Admin.'
        : response.status >= 500 ? uncertain('service').message
        : combinationOperation ? typeof data?.error?.message === 'string' && /^combination_/.test(data?.error?.code || '')
          ? data.error.message
          : 'Combination pricing is unavailable or the request is invalid. Review the category, canonical dosage, selected members and explicit two-decimal rates. Prepared API/schema activation may be required. Your draft is retained.'
        : 'Pricing Rules request failed. Your editor is preserved.'
      : gstSettingsOperation
      ? response.status === 403 ? 'GST Settings require the protected Super Admin.'
        : response.status === 422 ? 'Enter a real Applicable from calendar date and GST percentage from 0 to 100, with up to two decimal places. Your edits are preserved.'
        : response.status === 409 ? data?.error?.code === 'gst_duplicate_date' ? 'This Applicable from date already exists. Load the schedule and choose a distinct date.'
          : 'Applicable GST changed or requires opening-policy confirmation. Load saved policy and compare before saving your kept draft.'
        : [404, 405].includes(response.status) ? 'The running API does not provide GST Settings. The updated API and schema must be activated; your edits are preserved.'
        : uncertain().message
      : resource === 'settlements' && response.status === 403
      ? 'Accounts access denied by your saved role. Cash posting remains exclusive to the owning MR. Your draft is preserved.'
      : response.status === 403 ? (mrOrder ? 'MR order access denied. Your draft is preserved.' : 'The saved workspace permission is not granted. Your draft is preserved.')
      : /^mr_(?:payment_limit|doctor_days_limit|eligibility_)/.test(data?.error?.code || '') && typeof data?.error?.message === 'string' ? data.error.message
      : response.status >= 500 && !(batchOperation && typeof data?.error?.message === 'string') ? uncertain().message
      : typeof data?.error?.message === 'string' ? data.error.message
      : resource === 'products' ? 'Product Master request was rejected. Check the highlighted fields and try again.'
      : 'Purchase order fields are invalid. Check dates, quantities and current references.', response.status);
    error.code = data?.error?.code;
    if (resource === 'pricing-rules' && (combinationStatus || ['/combinations/save', '/combinations/bulk-save'].includes(path))) {
      error.terminal = response.status >= 400 && response.status < 500
        && response.headers.get('X-IT-Tariff-Outcome') === 'rejected';
    }
    if (resource === 'immunotherapy-orders' || (resource === 'order-drafts/immunotherapy' && path.endsWith('/submit'))
        || (irnWrite && path.endsWith('/correct'))) {
      error.terminal = response.status >= 400 && response.status < 500
        && response.headers.get('X-Immunotherapy-Outcome') === 'rejected';
    }
    if (resource === 'settlements') {
      error.terminal = response.status >= 400 && response.status < 500
        && response.headers.get('X-Settlement-Outcome') === 'rejected';
    }
    error.ambiguous = mutation && response.status >= 500;
    if (resource === 'kits-orders') error.requestId = response.headers.get('X-Request-ID') || data?.error?.request_id;
    if (resource === 'immunotherapy-orders' && response.status === 422) {
      // Retain only known structural locations and machine codes, never server
      // validator messages, input values or untrusted extra-property names.
      const location = /^body(?:\.(?:orderDate|patientId|doctorId|mrId|dosage|histamine|saline|remarks|shipping|status|poNumber|idempotencyKey|expected_version|groups(?:\.\d{1,3}(?:\.(?:id|mrp|items(?:\.\d{1,3}(?:\.(?:allergenId|result|rate))?)?))?)?|attachmentIds(?:\.\d{1,2})?))?$/;
      const codes = new Set(['missing', 'uuid_parsing', 'uuid_type', 'string_type', 'string_too_short', 'string_too_long', 'string_pattern_mismatch', 'literal_error', 'too_short', 'too_long', 'list_type', 'model_type', 'value_error', 'extra_forbidden', 'int_type', 'greater_than_equal', 'invalid_value']);
      error.validationFields = (Array.isArray(data?.error?.fields) ? data.error.fields : []).slice(0, 20)
        .filter((item) => typeof item?.field === 'string' && location.test(item.field) && codes.has(item.code))
        .map(({ field, code }) => ({ field, code }));
      error.message = error.code === 'imm_prescription_required'
        ? 'Attach at least one verified prescription for the selected patient before saving or importing this order.'
        : error.code === 'imm_pricing' ? 'Admin approval requires every allergen/suborder rate and a verified prescription. PO number is optional. Rejection does not require pricing. Your draft is preserved.'
        : error.code === 'imm_admin_review' ? 'Use Approve order or Reject order on a pending saved order. Approval moves it directly to In process; ordinary status edits and imports cannot make that decision. Your draft is preserved.'
        : 'Some Immunotherapy order fields are invalid. Check required results in mm, bottle allergens, Admin rates, optional PO length, patient assignments and prescriptions. Your draft is preserved.';
    }
    if (invoiceSettingsOperation) {
      error.ambiguous = mutation && response.status >= 500;
      error.fields = Array.isArray(data?.error?.fields) ? data.error.fields : [];
    }
    if (resource === 'products' && response.status === 422) attachMasterValidation(error, data, 'Product');
    if (resource === 'in-house-stock' && response.status === 422) attachMasterValidation(error, data, 'In-house stock');
    if (batchOperation && path === '/batch-settings') {
      if (response.status === 422) {
        error.message = mutation
          ? 'Batch settings validation failed. Check the mode and prefix (up to 64 letters, digits, dots, underscores or hyphens). Your edits are preserved.'
          : 'The API rejected the batch settings read, which sends no fields. Ask the operator to check the running API version and route. No saved mode was loaded.';
      } else if ([404, 405].includes(response.status)) {
        error.message = 'The running API does not provide this batch settings operation. Ask the operator to align the API and development schema. Your edits are preserved.';
      }
    }
    throw error;
  }
  if (invoiceSettingsOperation || freeKitSettingsOperation) {
    // The focused Invoice Details adapter validates its own settings/history/QR
    // contracts. FreeKitSettings also checks its version, caps and save receipt.
    // These are never PurchaseOrder records or generic local actions.
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw uncertain('response');
    return data;
  }
  if (resource === 'order-cancellations') {
    const [, , identity, operation] = path.split('/');
    if (operation === 'review') {
      if (data?.orderId !== identity || data.version !== body.expected_version
        || typeof data.eligible !== 'boolean' || !Array.isArray(data.reasons) || !Array.isArray(data.effects)
        || !/^[0-9a-f]{64}$/.test(data.token || '') || data.disposition !== (body.disposition ?? null)) throw uncertain('response');
    } else if (!['committed', 'rejected', 'absent'].includes(data?.state)
      || (data.state === 'committed' && (data.orderId !== identity || data.version !== body.expected_version + 1
        || data.cancellation?.disposition !== (body.disposition ?? null)
        || data.cancellation?.actorId !== owner || typeof data.cancellation?.at !== 'string'))) throw uncertain('response');
    return data;
  }
  if (mutation && resource === 'settlements') {
    // Posting returns a SettlementBatchResult; verification returns a
    // SettlementRecord. Neither is a PurchaseOrder with number and lines.
    // Callers must still use confirmBatch against the frozen submission, or
    // verifyEntry's record/target-entry validation, before reporting success.
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw uncertain('response');
  } else if (mutation && (combinationOperation || pricingTransfer)) {
    // The bounded generation POST is read-only; saves return a batch envelope.
    // The specific service checks every response against its frozen request.
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw uncertain('response');
  } else if (mutation && gstSettingsOperation) {
    // A confirmed retry can load a later schedule, but must identify this
    // exact immutable request and its original committed revision.
    if (data?.configured !== true || data.confirmed_request_id !== body.request_id
      || data.confirmed_version !== body.expected_version + 1
      || !Number.isSafeInteger(data.version) || data.version < data.confirmed_version) throw uncertain();
  } else if (mutation && extractSettingsOperation && path === '/bulk/save') {
    if (!validExtractBulkReply(data, body, true)) throw uncertain('response');
  } else if (mutation && extractSettingsOperation) {
    // Object property order is not part of the JSON contract. Pydantic emits
    // inherited extract/dilution fields before compositionSize/rank. Compare
    // replies strictly with the canonical expectation, never rounded replies.
    if (data?.categoryId !== path.slice(1) || data.version !== body.expected_version + 1
        || !Number.isInteger(body.expected_version) || body.expected_version < 0 || body.expected_version > 2147483646
        || data.policy !== EXTRACT_POLICY || data.policy !== body.policy || data.dosage !== body.dosage
        || !/^(?:PD|DD|B[1-8])$/.test(data.dosage)
        || !Array.isArray(data.rows) || data.rows.length !== expectedExtractRows.length
        || data.rows.some((row, index) => !row || ['compositionSize', 'rank', 'extract', 'dilution']
          .some((field) => row[field] !== expectedExtractRows[index][field]))) throw uncertain('response');
  } else if (mutation && draftResource && !draftSubmission) {
    if (!validOrderDraft(data, draftKind, path.slice(1))) throw uncertain();
  } else if (batchOperation) {
    if (path === '/batch-settings') {
      if (!['manual', 'system', 'product'].includes(data?.mode) || !Number.isSafeInteger(data?.version) || data.version < 1
        || typeof data.prefix !== 'string' || !/^[A-Za-z0-9._-]{0,64}$/.test(data.prefix) || typeof data.policyToken !== 'string' || !data.policyToken) throw uncertain();
    } else if (data?.idempotencyKey !== body?.idempotencyKey || !Array.isArray(data.lines)
      || data.lines.length !== body.lineIds.length || new Set(data.lines.map((line) => line?.lineId)).size !== body.lineIds.length
      || data.lines.some((line) => !line || !body.lineIds.includes(line.lineId) || typeof line.batchNo !== 'string' || !line.batchNo.trim() || line.batchNo.length > 120)) throw uncertain();
  } else if (mutation && resource === 'shipments') {
    // Shipment replies are ShipmentRecord, not PurchaseOrder (no lines array).
    // Confirm the exact target, state and version before reporting success.
    const [, kind, identity, action] = path.split('/');
    if (data?.id !== identity || data?.type !== kind || data?.key !== `${kind}:${identity}`
      || typeof data.number !== 'string' || !data.number
      || !Number.isSafeInteger(data.version) || !Number.isSafeInteger(body.expected_version)
      || data.version <= body.expected_version
      || data.status !== (action === 'return' ? 'Returned' : action === 'delivered' ? 'Delivered' : 'Shipped')) throw uncertain();
    if (action === 'ship' && (data.trackingId !== body.tracking_id?.trim()
      || data.expectedDeliveryDate !== body.expected_delivery_date
      || data.actualDeliveryDate !== (body.actual_delivery_date ?? null))) throw uncertain();
    if (action === 'delivery' && data.actualDeliveryDate !== body.actual_delivery_date) throw uncertain();
  } else if (mutation && resource === 'spt-orders') {
    if (path === '/import/commit') {
      if (!Number.isInteger(data?.imported) || !Array.isArray(data.orders) || data.orders.length !== data.imported) throw uncertain();
    } else if (path === '/patients') {
      if (!data?.id || data.source !== 'spt' || typeof data.name !== 'string') throw uncertain();
    } else if (!data?.id || !data?.number || !Number.isInteger(data.version) || !Array.isArray(data.patients)) throw uncertain();
  } else if (mutation && responseResource === 'lupin-orders') {
    if (path.startsWith('/attachments/')) {
      if (!data?.id || data.cancelled !== true) throw uncertain();
    } else if (path === '/import/commit') {
      if (data?.imported !== body.entries.length || !Array.isArray(data.orders) || data.orders.length !== data.imported) throw uncertain();
    } else if (!data?.id || !data?.number || !Number.isInteger(data.version)
      || !data.doctor || !data.mr || !Array.isArray(data.patients)
      || !Array.isArray(data.attachments) || !Number.isInteger(data.patientCount)
      || !((data.price === null && data.total === null) || (typeof data.price === 'string' && typeof data.total === 'string'))) throw uncertain();
  } else if (mutation && responseResource === 'kits-orders') {
    if (path === '/import/commit') {
      if (data?.imported !== body.entries.length || !Array.isArray(data.orders)) throw uncertain();
    } else if (!data?.id || !data?.number || !Number.isInteger(data.version)
      || !data.doctor || !data.billing || !data.recipient || !Array.isArray(data.attachments)) throw uncertain();
  } else if (mutation && responseResource === 'immunotherapy-orders') {
    if (path === '/patient-registration') {
      if (!data?.id || !data?.doctorId || data.mrId !== state.user?.mr_id) throw uncertain();
    } else if (path === '/import/commit') {
      if (!Number.isInteger(data?.imported) || data.imported !== body.entries.length || !Array.isArray(data.orders)) throw uncertain();
    } else if (!data?.id || !data?.number || !Number.isInteger(data.version) || !Array.isArray(data.groups)
      || !data.patient || !data.doctor || !data.mr || !Array.isArray(data.attachments)) throw uncertain();
  } else if (mutation && resource === 'in-house-stock') {
    // Match ReserveInput's omitted-unit default without coercing malformed supplied units.
    if (body.unit !== undefined && typeof body.unit !== 'string') throw uncertain();
    const expectedUnit = body.unit === undefined ? '' : body.unit.trim();
    if (!/^[0-9a-f-]{36}$/i.test(data?.id || '') || data.reserveOnly !== true
      || data.allergenId !== body.allergenId || data.locationId !== body.locationId
      || data.concentration !== body.concentration.trim() || data.unit !== expectedUnit
      || data.expiryDate !== body.expiryDate || typeof data.quantity !== 'string'
      || !/^\d+\.\d{2}$/.test(data.quantity)
      || typeof data.actor !== 'string' || typeof data.createdAt !== 'string') throw uncertain();
  } else if (mutation && resource === 'products') {
    if (path === '/import/commit') {
      if (data?.kind !== 'product_import' || data.id !== params.idempotency_key
          || !Number.isSafeInteger(data.imported) || data.imported < 1 || data.imported > 500
          || !Number.isSafeInteger(data.memberRows) || data.memberRows < data.imported * 2 || data.memberRows > 1000) throw uncertain();
    } else if (method !== 'DELETE' && !data?.id) throw uncertain();
  } else if (mutation && resource === 'inventory' && path === '/adjustments/import/commit') {
    if (!Number.isSafeInteger(data?.imported) || !Number.isSafeInteger(data?.skipped) || !Array.isArray(data?.items)) throw uncertain();
  } else if (mutation && resource === 'inventory' && path.startsWith('/expiry/')) {
    if (path === '/expiry/review' ? (typeof data?.reviewToken !== 'string' || !data.reviewToken || !data.batch) : (!data || typeof data !== 'object')) throw uncertain();
    if (path === '/expiry/disposals' && !data.id) throw uncertain();
    if (path === '/expiry/costs' && (!data.id || typeof data.unitCost !== 'string' || !data.provenance)) throw uncertain();
  } else if (mutation && (!data?.id || (resource !== 'inventory' && !data?.number) || (!(resource === 'inventory' && path === '/adjustments') && !Array.isArray(data.lines)))) throw uncertain();
  if (mutation && draftSubmission && (!Number.isSafeInteger(data?.version) || data.version < 1
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data?.id || ''))) {
    // Includes the UUID safeguard in the normal Kits create wrapper, which
    // draft submission does not call. Never accept HTTP success alone.
    throw uncertain();
  }
  if (download) {
    if (!/^[0-9a-f-]{36}$/i.test(response.headers.get('X-Download-Log') || '')) throw new SessionError('Download logging could not be confirmed. No file was released. Retry.');
    serverDownloads.set(data, downloadGuard); serverInitiations.delete(downloadKey);
  }
  return data;
}

// Dedicated retained-document transport. It does not broaden order writes,
// generic file operations, product transfers or their response validators.
export async function immunotherapyBoxLabelRequest(orderId, operation = '', signal, kind = 'box-labels') {
  // Instructions and invoice are produced on demand: they only have a PDF read.
  const onDemand = ['instructions', 'invoice'].includes(kind);
  if (!(onDemand || ['box-labels', 'bottle-labels', 'shipping-address', 'abroad-letter'].includes(kind)) || !privateFileId(orderId)
      || !(onDemand ? ['pdf'] : ['', 'retry', 'prepare', 'pdf']).includes(operation)) {
    throw new SessionError('Unsupported label operation.');
  }
  const identityGuard = reportingIdentityGuard();
  const guard = () => {
    signal?.throwIfAborted();
    identityGuard();
    if (state.user?.identity_kind !== 'mr' && !hasCapability(state.user, 'immunotherapy', 'print')) {
      throw new SessionError('Print permission is required.', 403);
    }
    if (operation === 'prepare' && kind !== 'box-labels' && !['mr', 'super_admin'].includes(state.user?.identity_kind)) {
      throw new SessionError('Historical prescription preparation retains its protected actor rules.', 403);
    }
  };
  await sessionReady();
  guard();
  const writing = operation === 'retry' || operation === 'prepare';
  const failure = (message, code, status = 0) => {
    const wording = kind === 'shipping-address'
      ? message.replace(/\blabels\b/g, 'shipping documents').replace(/\blabel\b/g, 'shipping document')
        .replace(/\bLabel\b/g, 'Shipping document')
      : kind === 'abroad-letter'
        ? message.replace(/\blabels\b/g, 'abroad letters').replace(/\blabel\b/g, 'abroad letter')
          .replace(/\bLabel\b/g, 'Abroad letter')
        : onDemand
          ? message.replace(/\blabels?\b/g, 'document').replace(/\bLabel\b/g, 'Document')
          : message;
    const error = new SessionError(wording, status);
    error.code = code;
    return error;
  };
  const networkFailure = () => failure(writing
    ? 'The response was lost or timed out, so the result is unknown. Nothing was sent again.'
    : operation === 'pdf'
      ? 'The saved PDF could not be received because the connection failed or timed out. Try again. The PDF has not been regenerated.'
      : 'Document status could not be received. Check your connection, then choose Refresh.',
  'label_transport');
  let response;
  try {
    response = await readFetch(`/api/v1/admin/immunotherapy-orders/${orderId}/${kind}${operation ? `/${operation}` : ''}`, {
      method: writing ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      // A private document request must not follow a redirect to a login page
      // or another host. Keep routing failures separate from document state.
      redirect: 'manual',
      headers: { Authorization: `Bearer ${token}`, ...(writing ? { 'Content-Type': 'application/json' } : {}) },
      ...(writing ? { body: '{}' } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000),
    });
  } catch {
    if (pending) await pending;
    guard();
    throw networkFailure();
  }
  if (pending) await pending;
  guard();
  if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
    throw failure('The label request was redirected and did not reach the server. Restore access to the app, then try again.',
      'label_redirect', response.status);
  }
  let data;
  try {
    data = response.ok && operation === 'pdf' ? await response.blob() : await response.json();
  } catch (cause) {
    guard();
    // Preserve HTTP authentication/permission/service errors even when a proxy
    // returns HTML or an empty body instead of the API's error envelope.
    if (response.ok) {
      if (!(cause instanceof SyntaxError)) throw networkFailure();
      throw failure(writing
        ? 'The response is unreadable, so the result is unknown. Nothing was sent again.'
        : 'The server returned an unreadable response. Choose Refresh.',
      'label_response', response.status);
    }
  }
  if (pending) await pending;
  guard();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, portalOf(state.user));
    if (response.status === 403 && state.user?.identity_kind === 'staff') await verifySession(false, 'admin');
    throw failure(response.status === 401 ? 'Your session needed verification. Sign in if needed, then try again.'
      : response.status === 403 ? 'Access to these labels was denied. Your current identity needs permission to print this order.'
      : (typeof data?.error?.message === 'string' && data.error.message)
        || `The server returned HTTP ${response.status}. Try again.`,
    typeof data?.error?.code === 'string' ? data.error.code : 'label_http', response.status);
  }
  if (operation === 'pdf') {
    if (data.type !== 'application/pdf' || !data.size) throw failure('The saved PDF response is unreadable. Try again.', 'label_response');
    serverDownloads.set(data, guard);
  } else if (!['unavailable', 'pending', 'ready', 'failed', 'blocked'].includes(data?.state)
      || typeof data.message !== 'string' || (data.revision !== null && !privateFileId(data.revision))
      || (data.preparationAction != null && !['prepare', 'retry'].includes(data.preparationAction))) {
    throw failure(writing
      ? 'The response is unreadable, so the result is unknown. Nothing was sent again.'
      : 'Document status is unreadable. Choose Refresh.', 'label_response');
  }
  return data;
}

export async function immunotherapyFileRequest(path = '', { file, patientId, signal, download = false, kits = false, lupin = false, uploadId, contextFileId, orderId } = {}) {
  if (!/^(?:|\/[0-9a-f-]{36}(?:\/download)?)$/i.test(path)) throw new SessionError('Unsupported prescription operation.');
  const guard = reportingIdentityGuard();
  await sessionReady();
  guard();
  if (state.user?.identity_kind !== 'mr' && !hasCapability(state.user, lupin ? 'lupin' : kits ? 'kits' : 'immunotherapy',
    file ? 'upload_attachment' : 'read_attachment')) throw new SessionError('Access denied.', 403);
  const mrPresentation = state.user?.identity_kind === 'mr';
  if (file && !kits && !lupin && !/^[0-9a-f-]{36}$/i.test(patientId || '')) throw new SessionError('Choose a real patient before uploading.');
  const form = file ? new FormData() : null;
  if (form) form.append('file', file);
  let response, data;
  const safeFailure = (code) => {
    const requestId = response?.headers.get('X-Request-ID') || data?.error?.request_id;
    const error = new SessionError(`${privateUploadMessage(code, response?.status)} Your draft and selected files remain in this tab.${mrPresentation ? '' : privateRequestReference(requestId)}`, response?.status || 0);
    error.fileId = privateFileId(response?.headers.get('X-File-ID'));
    error.code = code;
    error.requestId = requestId;
    return error;
  };
  try {
    const context = new URLSearchParams();
    if (contextFileId) context.set('context_file_id', contextFileId);
    if (orderId) context.set('order_id', orderId);
    response = await readFetch(file ? (lupin ? `/api/v1/admin/lupin-orders/attachments?upload_id=${encodeURIComponent(uploadId || '')}` : kits ? '/api/v1/admin/kits-orders/attachments' : `/api/v1/admin/immunotherapy-orders/prescriptions/${patientId}${context.size ? `?${context}` : ''}`) : `/api/v1/files${path}`, {
      method: file ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
      ...(form ? { body: form } : {}), signal: signal || AbortSignal.timeout(60000),
    });
    data = response.ok && download ? await response.blob() : await response.json();
  } catch (error) {
    if (lupin) throw error; // Keep Lupin's separate retry contract unchanged.
    throw safeFailure();
  }
  guard();
  if (!response.ok) {
    if (response.status === 403 && state.user?.identity_kind === 'staff') await verifySession(false, 'admin');
    if (response.status === 401) await verifySession(true, portalOf(state.user));
    const error = lupin ? new SessionError(data?.error?.message || 'Order attachment unavailable. Your order draft is preserved; retry explicitly.', response.status)
      : safeFailure(data?.error?.code);
    if (lupin) error.fileId = response.headers.get('X-File-ID');
    throw error;
  }
  if (!lupin && !download && (!privateFileId(data?.id)
      || !['uploading', 'quarantined', 'verified', 'rejected', 'pending_delete', 'deleted'].includes(data?.state)
      || !['pending', 'clean', 'infected', 'unavailable', 'error'].includes(data?.scanner_status))) {
    throw safeFailure('file_response_invalid');
  }
  if (download) serverDownloads.set(data, guard);
  return data;
}
export async function reportingRequest(resource, params = {}, { signal } = {}) {
  const invitation = /^invitations\/(staff|mr|doctor)\/[0-9a-f-]{36}$/i.test(resource);
  if (!invitation && !['emails', 'communications', 'summary', 'users', 'sessions', 'events', 'activity', 'sessions/export', 'events/export', 'downloads', 'downloads/initiate', 'documents/preview'].includes(resource)) {
    throw new SessionError('Unsupported report.');
  }
  const mrKitsDownload = state.user?.identity_kind === 'mr' && resource === 'downloads/initiate'
    && ['kits_orders', 'spt_orders', 'lupin_orders'].includes(params.source) && ['template', 'export'].includes(params.kind) && ['CSV', 'XLSX'].includes(params.format);
  if (state.user?.identity_kind === 'mr' && !mrKitsDownload) throw new SessionError('Reporting access denied.', 403);
  if (state.user?.identity_kind === 'doctor' && resource !== 'activity') throw new SessionError('Reporting access denied.', 403);
  const epoch = generation;
  const owner = state.user?.id;
  const check = () => {
    signal?.throwIfAborted();
    if (state.user?.identity_kind === 'staff' && !reportingAllowed(state.user, resource, params)) {
      throw new SessionError('The saved reporting or document permission is not granted.', 403);
    }
    if (epoch !== generation || !owner || state.user?.id !== owner) {
      throw new SessionError('Your session changed. Please log in again.', 401);
    }
    if (state.status !== 'authenticated' || !token) {
      throw new SessionError(state.message || 'Authentication required.', 401);
    }
  };
  await sessionReady();
  check();
  const query = new URLSearchParams();
  const writing = invitation || resource === 'emails' || resource === 'communications' || resource === 'activity' || resource === 'downloads/initiate';
  const keys = invitation ? ['expected_version', 'deleted_staff_release'] : resource === 'emails' ? ['start', 'end', 'purpose', 'portal', 'status', 'recipient', 'limit', 'offset']
    : resource === 'communications' ? ['channel', 'outcome', 'start', 'end', 'purpose', 'portal', 'recipient', 'limit', 'offset']
    : resource === 'downloads/initiate' ? ['initiation_id', 'source', 'kind', 'format']
    : resource === 'downloads' ? ['q', 'user_id', 'start', 'end', 'format', 'limit', 'offset']
    : writing ? ['events'] : resource === 'users' ? ['q', 'account_kind', 'limit', 'offset']
    : resource === 'summary' ? [] : resource === 'sessions/export'
      ? ['user_id', 'start', 'end', 'state', 'q', 'account_kind']
       : resource === 'events/export' ? ['user_id', 'start', 'end', 'q', 'account_kind'] : resource === 'sessions'
      ? ['user_id', 'start', 'end', 'state', 'q', 'account_kind', 'limit', 'offset']
       : ['user_id', 'start', 'end', 'q', 'account_kind', 'limit', 'offset'];
  for (const [key, value] of Object.entries(params)) {
    if (!keys.includes(key)) throw new SessionError('Unsupported report filter.');
    if (!writing && value !== undefined && value !== null && value !== '') query.set(key, String(value));
  }
  const load = async (bearer) => {
    let response;
    try {
      response = await sessionFetch(`/api/v1/admin/reporting/${resource}${query.size ? `?${query}` : ''}`, {
        method: writing ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
        ...(writing ? { keepalive: true } : {}),
        headers: { Authorization: `Bearer ${bearer}`, ...(writing ? { 'Content-Type': 'application/json' } : {}) },
        ...(writing ? { body: JSON.stringify(params) } : {}),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
      }, check, !writing && !resource.includes('export'));
    } catch {
      signal?.throwIfAborted();
      if (pending) await pending;
      check();
      throw new SessionError('Unable to load reports. Check your connection and retry.');
    }
    if (pending) await pending;
    check();
    return response;
  };
  let response = await load(token);
  if (!response.ok) {
    if (response.status === 403 && state.user?.identity_kind === 'staff') await verifySession(false, 'admin');
    if (invitation && ![401, 403].includes(response.status)) {
      const data = await response.json().catch(() => null);
      throw new SessionError(data?.error?.message || data?.detail || 'Invitation could not complete. Check Communication Logs before trying again.', response.status);
    }
    if (response.status === 403 && state.user?.identity_kind !== 'staff') clear();
    else if (response.status === 403 && state.user?.identity_kind === 'staff') await verifySession();
    throw new SessionError(
      response.status === 403 ? 'This account is not permitted to perform this reporting or download action.'
        : response.status === 401 ? 'Session checked. Retry explicitly; nothing was repeated automatically beyond one safe read.'
        : response.status === 422 ? 'Invalid report filters. Check the date range.'
        : response.status === 409 && resource.endsWith('/export') ? 'More than 5,000 rows match. Narrow the user or UTC date filters and retry. No file was downloaded.'
        : 'Unable to load reports. Please retry.', response.status,
    );
  }
  let body;
  if (response.status === 204) return null;
  try { body = await response.json(); }
  catch { throw new SessionError('The reporting service returned an invalid response.'); }
  if (pending) await pending;
  check(); // also guard logout while decoding a delayed response body
  return body;
}

export function safeAdminReturn(value) {
  if (typeof value !== 'string' || !/^\/admin(?:\/|$)/.test(value) || value.startsWith('/admin/login') || /[\\?#%\u0000-\u0020]/.test(value)) return '/admin';
  if (value.split('/').some((part) => part === '.' || part === '..')) return '/admin';
  return value;
}

// Order event notifications: verified Super Admin or verified MR only. Never
// ordinary staff. Template/delivery administration is Super Admin only.
// Mutations are never replayed; an uncertain save keeps the caller's draft.
export async function orderNotificationRequest(path = '', body, { signal } = {}) {
  const inbox = /^\/notifications(?:\/[0-9a-f-]{36}\/(?:read|open))?$/i.test(path);
  const deliveries = /^\/admin\/order-notification-deliveries\?offset=\d+&limit=(?:[1-9]|1\d|2[0-5])$/.test(path);
  const templates = /^\/admin\/order-event-templates(?:\/[0-9a-f-]{36}\/(?:edit|delete|state))?$/i.test(path);
  if ((!inbox && !deliveries && !templates) || (body !== undefined && (deliveries || path === '/notifications'))
      || (body === undefined && /\/(?:read|open|edit|delete|state)$/.test(path))) {
    throw new SessionError('Unsupported notification operation.');
  }
  const mutation = body !== undefined;
  const epoch = generation;
  const owner = state.user?.id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || state.user?.id !== owner || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your session changed. Sign in again before retrying.', 401);
    }
    const kind = state.user.identity_kind;
    const action = deliveries ? 'history' : !mutation ? null : path.endsWith('/delete') ? 'delete'
      : path.endsWith('/edit') || path.endsWith('/state') ? 'edit' : 'add';
    if (path.endsWith('/state') && kind !== 'super_admin') throw new SessionError('Only the Super Admin can switch messages on or off.', 403);
    if (inbox ? !(kind === 'super_admin' || kind === 'mr')
      : !(action ? hasCapability(state.user, 'setting_templates', action) : canReadResource(state.user, 'setting_templates'))) {
      throw new SessionError('Order notifications are not available for this account.', 403);
    }
  };
  await sessionReady();
  check();
  const uncertain = () => {
    const error = new SessionError(mutation
      ? 'Outcome could not be confirmed. Load latest and review before retrying; the change may already be saved.'
      : 'Unable to load notifications. Check your connection and retry.');
    error.ambiguous = mutation;
    return error;
  };
  let response, data;
  try {
    response = await sessionFetch(`/api/v1${path}`, {
      method: mutation ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(mutation ? { 'Content-Type': 'application/json' } : {}) },
      ...(mutation ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    }, check, !mutation);
    data = await response.json().catch(() => null);
  } catch (e) {
    if (signal?.aborted) throw e;
    throw uncertain();
  }
  if (pending) await pending;
  try { check(); } catch (error) { error.ambiguous = mutation; throw error; }
  if (!response.ok) {
    const code = data?.error?.code;
    const error = new SessionError(response.status === 409
      ? 'Another template already uses this event for this channel, or the template changed. Your draft is kept. Load latest and review.'
      : response.status === 404 ? (path.endsWith('/open') ? 'This order is no longer available or you no longer have access to it.' : 'This item no longer exists. Load latest.')
      : response.status === 403 ? (path.endsWith('/open') ? 'You are not authorized to open this order.' : 'Order notifications are not available for this account.')
      : response.status === 422 ? 'Some fields are invalid. Check required values and allowed placeholders; your draft is kept.'
      : response.status === 401 ? 'Your session expired. Sign in again.'
      : uncertain().message, response.status);
    error.code = code;
    error.ambiguous = mutation && response.status >= 500;
    throw error;
  }
  if (data === null) throw uncertain();
  return data;
}

// Local session epoch (no server session ID is exposed). Changes on every
// sign-in/out/identity change so account-scoped UI can reset ephemeral state.
export const sessionEpoch = () => generation;

// Doctor Episodes: exact Doctor-only transport. Never replays writes, never caches
// clinical content, never exposes the bearer. Shapes are validated here, not via Spotlight.
const EP_UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const epIsUuid = (v) => typeof v === 'string' && new RegExp(`^${EP_UUID}$`, 'i').test(v);
const epText = (v) => typeof v === 'string' && v.length > 0;
function validEpisode(e) {
  return Boolean(e && epIsUuid(e.id) && epIsUuid(e.requestId) && epIsUuid(e.patientId)
    && typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date)
    && typeof e.createdAt === 'string' && !Number.isNaN(Date.parse(e.createdAt))
    && Array.isArray(e.symptoms) && e.symptoms.length > 0
    && e.symptoms.every((s) => s && (s.masterId === null || epIsUuid(s.masterId)) && epText(s.name))
    && ['Mild', 'Moderate', 'Severe'].includes(e.severity) && typeof e.notes === 'string'
    && (e.itSuborder === null || (e.itSuborder && epIsUuid(e.itSuborder.orderId) && epText(e.itSuborder.orderNumber) && epText(e.itSuborder.suborderId)))
    && Array.isArray(e.imageIds) && e.imageIds.length <= 6 && e.imageIds.every(epIsUuid));
}
const validCursorPage = (d, item) => Boolean(d && Array.isArray(d.items) && d.items.length <= 25
  && (d.nextCursor === null || epIsUuid(d.nextCursor)) && d.items.every(item));
const validOffsetPage = (d, params, item) => Boolean(d && Array.isArray(d.items) && Number.isSafeInteger(d.total) && d.total >= 0
  && d.limit === Number(params.limit) && d.offset === Number(params.offset) && d.items.length <= d.limit
  && d.items.length <= Math.max(0, d.total - d.offset)
  && new Set(d.items.map((entry) => entry?.id ?? `${entry?.orderId}/${entry?.suborderId}`)).size === d.items.length && d.items.every(item));
const validEpisodeSummary = (e) => Boolean(e && epIsUuid(e.id) && e.patient && epIsUuid(e.patient.id)
  && epText(e.patient.name) && epText(e.patient.code)
  && typeof e.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date)
  && ['Mild', 'Moderate', 'Severe'].includes(e.severity)
  && Array.isArray(e.symptoms) && e.symptoms.length > 0 && e.symptoms.length <= 30
  && e.symptoms.every((s) => s && (s.masterId === null || epIsUuid(s.masterId)) && epText(s.name)));
export async function doctorEpisodesRequest(path = '', { body, file, params = {}, signal, image = false } = {}) {
  const re = (x) => new RegExp(`^${x}$`, 'i').test(path);
  const kind = path === '/patients' ? 'patients' : path === '/symptoms' ? 'symptoms'
    : re(`/patients/${EP_UUID}/it-suborders`) ? 'it' : re(`/patients/${EP_UUID}/images`) ? 'upload'
    : re(`/patients/${EP_UUID}`) ? 'history' : re(`/requests/${EP_UUID}`) ? 'request'
    : re(`/${EP_UUID}/images/${EP_UUID}`) ? 'image' : path === '' ? (body === undefined ? 'listing' : 'create') : null;
  const paramKeys = { listing: ['patientId', 'limit', 'offset'], patients: ['query', 'limit', 'cursor'], symptoms: ['query', 'limit', 'cursor'], it: ['query', 'limit', 'offset'], history: ['limit', 'offset'] };
  const ok = kind && (
    kind === 'create' ? (body && typeof body === 'object' && file === undefined && !image && !Object.keys(params).length)
      : kind === 'upload' ? (file instanceof Blob && body === undefined && !image && ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) && file.size > 0 && file.size <= 5 * 1024 * 1024)
        : kind === 'image' ? (image && body === undefined && file === undefined)
          : (body === undefined && file === undefined && !image && Object.keys(params).every((k) => (paramKeys[kind] || []).includes(k))));
  if (!ok) throw new SessionError('Unsupported Episodes request.');
  const mutating = kind === 'create';
  const epoch = generation, owner = state.user?.id, doctor = state.user?.doctor_id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || !doctor || state.user?.id !== owner
        || state.user?.doctor_id !== doctor || state.user?.identity_kind !== 'doctor'
        || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your Doctor session changed. Verify your session before retrying.', 401);
    }
  };
  const uncertain = (code) => Object.assign(new SessionError('Save not confirmed. Draft kept. Check saved status or retry the identical request.'), { ambiguous: true, code });
  await sessionReady();
  check();
  let response, data;
  try {
    const qs = new URLSearchParams(params).toString();
    response = await readFetch(`/api/v1/doctor/episodes${path}${qs ? `?${qs}` : ''}`, {
      method: mutating || kind === 'upload' ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(file ? { 'Content-Type': file.type } : mutating ? { 'Content-Type': 'application/json' } : {}) },
      ...(mutating ? { body: JSON.stringify(body) } : file ? { body: file } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(file ? 90000 : 30000)]) : AbortSignal.timeout(file ? 90000 : 30000),
    });
    data = response.ok && image ? await response.blob() : await response.json().catch(() => null);
  } catch (cause) {
    if (mutating) throw uncertain();
    if (signal?.aborted) throw cause;
    throw new SessionError(file ? 'Upload not confirmed. Photo not attached; retry explicitly.' : 'Episodes could not be loaded. Retry explicitly.');
  }
  if (pending) await pending;
  try { check(); } catch (cause) { if (mutating) throw uncertain(); throw cause; }
  if (!response.ok) {
    if (mutating && (response.status >= 500 || response.status === 408)) throw uncertain(data?.error?.code);
    if (response.status === 401) await verifySession(true, 'doctor');
    if (!mutating && kind !== 'upload' && kind !== 'image') {
      throw Object.assign(new SessionError(episodeReadError({ status: response.status, code: data?.error?.code }), response.status),
        { code: data?.error?.code });
    }
    throw Object.assign(new SessionError(
      response.status === 401 ? 'Session checked. Retry explicitly.'
        : response.status === 403 || response.status === 404 ? 'Unavailable for your current patient assignment.'
          : response.status === 409 ? ({
            episode_request_conflict: 'This request ID already belongs to different episode content. Do not submit a replacement.',
            episode_symptom: 'A selected symptom is no longer active. Remove it and choose an active symptom or enter a custom symptom.',
            episode_it: 'The selected IT suborder is no longer eligible. Choose a Delivered suborder for this patient or save without an IT link.',
            episode_image: 'A photo is unavailable or already attached. Remove it and upload a verified photo for this patient.',
          }[data?.error?.code] || 'Episode choices changed. Review your selection before saving.')
            : response.status === 413 ? 'Photo exceeds 5 MiB.'
              : response.status === 415 ? (data?.error?.code === 'episode_scanner'
                ? 'Photo did not pass its malware scan and cannot be attached.'
                : 'Photo content could not be verified. Use a valid JPEG, PNG or WebP image.')
                : response.status === 422 ? 'Review patient, date, symptoms, severity, IT sub-order and photos.'
                  : response.status === 503 ? (data?.error?.code === 'episode_scanner'
                    ? 'Photo scanning is unavailable. The photo was not attached. Retry explicitly.'
                    : 'Service unavailable. Retry explicitly.')
                    : 'Request failed. Retry explicitly.', response.status), { code: data?.error?.code });
  }
  const valid = kind === 'image' ? (data instanceof Blob && data.size > 0 && data.size <= 5 * 1024 * 1024 && ['image/jpeg', 'image/png', 'image/webp'].includes(data.type))
    : kind === 'patients' ? validCursorPage(data, (p) => p && epIsUuid(p.id) && epText(p.code) && epText(p.name))
      : kind === 'symptoms' ? validCursorPage(data, (p) => p && epIsUuid(p.id) && epText(p.name))
        : kind === 'it' ? validOffsetPage(data, params, (p) => p && epIsUuid(p.orderId) && epText(p.orderNumber) && epText(p.suborderId))
          : kind === 'listing' ? validOffsetPage(data, params, validEpisodeSummary)
          : kind === 'history' ? validOffsetPage(data, params, validEpisode)
            : kind === 'upload' ? Boolean(data && epIsUuid(data.id) && data.state === 'verified' && data.scannerStatus === 'clean')
              : kind === 'request' ? Boolean(data && ((data.state === 'absent' && data.item === null) || (data.state === 'saved' && validEpisode(data.item))))
                : validEpisode(data);
  if (!valid) {
    if (mutating) throw uncertain();
    throw new SessionError(image ? 'Private photo response was invalid.' : 'Unreadable reply. Retry explicitly.');
  }
  return data;
}

const BP_UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export async function bestPracticesAdminRequest(path = '', { method, body, file, params = {}, signal, binary = false } = {}) {
  const validPath = path === '' || path === '/doctor-choices' || path === '/uploads'
    || new RegExp(`^/${BP_UUID}(?:/(?:activity|archive|history|thumbnail|revisions/${BP_UUID}/file))?$`, 'i').test(path);
  const verb = method || (body !== undefined || file ? 'POST' : 'GET');
  const upload = path === '/uploads' && verb === 'POST' && file instanceof Blob
    && ['application/pdf', 'video/mp4', 'video/webm'].includes(file.type)
    && file.size > 0 && file.size <= 100 * 1024 * 1024;
  const mutation = ['POST', 'PUT'].includes(verb);
  if (!validPath || !['GET', 'POST', 'PUT'].includes(verb)
      || (file !== undefined && !upload)
      || (body !== undefined && (!mutation || file !== undefined || typeof body !== 'object' || body === null))
      || (mutation && body === undefined && !upload)
      || (binary && (mutation || path === '/uploads'))) {
    throw new SessionError('Unsupported Best Practices operation.');
  }
  const epoch = generation, owner = state.user?.id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || state.user?.id !== owner || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your session changed. Sign in again before retrying.', 401);
    }
    if (!hasCapability(state.user, 'best_practices', 'manage')) {
      throw new SessionError('Best Practices management permission is not granted.', 403);
    }
  };
  await sessionReady();
  check();
  const query = new URLSearchParams(params).toString();
  const url = `/api/v1/admin/best-practices${path}${query ? `?${query}` : ''}`;
  let response, data;
  try {
    response = await sessionFetch(url, {
      method: verb, credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(file ? { 'Content-Type': file.type } : body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(file ? { body: file } : body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(file ? 180000 : 30000)]) : AbortSignal.timeout(file ? 180000 : 30000),
    }, check, verb === 'GET');
    if (pending) await pending;
    check();
    data = response.ok && binary ? await response.blob() : await response.json().catch(() => null);
  } catch (cause) {
    check();
    const error = new SessionError(file
      ? 'Upload outcome is unknown. Keep the file available and reload Best Practices before uploading again.'
      : mutation ? 'Save outcome is unknown. Reload Best Practices before submitting again.'
        : 'Best Practices could not be loaded. Retry explicitly.');
    error.ambiguous = mutation;
    throw error;
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'admin');
    throw new SessionError(response.status === 403 ? 'Best Practices management permission is not granted.'
      : response.status === 409 ? 'This item changed. Reload it before saving.'
        : response.status === 413 ? 'File exceeds 100 MiB.'
          : response.status === 415 ? 'File content could not be verified or malware scanning was unavailable.'
            : 'Best Practices request failed. Preserve your draft and retry explicitly.', response.status);
  }
  const fileTypes = path.endsWith('/thumbnail') ? ['image/jpeg'] : ['application/pdf', 'video/mp4', 'video/webm'];
  if (binary && (!(data instanceof Blob) || data.size === 0
      || !fileTypes.includes(data.type) || data.size > 100 * 1024 * 1024)) {
    throw new SessionError('Private Best Practices file response was invalid.');
  }
  if (!binary && (!data || typeof data !== 'object')) throw new SessionError('Best Practices returned an invalid response.');
  return data;
}

export async function doctorBestPracticesRequest(path = '', { method, body, signal, binary = false } = {}) {
  const match = new RegExp(`^/${BP_UUID}/(open|complete|file|thumbnail)$`, 'i').test(path);
  const verb = method || (body !== undefined ? 'POST' : 'GET');
  const isFile = match && /\/(?:file|thumbnail)$/.test(path) && verb === 'GET' && binary;
  const isProgress = match && /\/(?:open|complete)$/.test(path) && verb === 'POST' && body === undefined;
  const listing = path === '' && verb === 'GET' && body === undefined && !binary;
  if (!(listing || isFile || isProgress)) throw new SessionError('Unsupported Doctor Best Practices operation.');
  const epoch = generation, owner = state.user?.id, doctor = state.user?.doctor_id;
  const check = () => {
    signal?.throwIfAborted();
    if (epoch !== generation || !owner || !doctor || state.user?.id !== owner || state.user?.doctor_id !== doctor
        || state.user?.identity_kind !== 'doctor' || state.status !== 'authenticated' || !token) {
      throw new SessionError('Your Doctor session changed. Verify your session before retrying.', 401);
    }
  };
  await sessionReady();
  check();
  let response, data;
  try {
    response = await readFetch(`/api/v1/doctor/best-practices${path}`, {
      method: verb, credentials: 'same-origin', cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(isFile ? 60000 : 30000)]) : AbortSignal.timeout(isFile ? 60000 : 30000),
    });
    if (pending) await pending;
    check();
    data = response.ok && isFile ? await response.blob() : await response.json().catch(() => null);
  } catch (cause) {
    if (signal?.aborted) throw cause;
    check();
    const error = new SessionError(isProgress
      ? 'Progress could not be confirmed. Reload Best Practices before retrying.'
      : 'Best Practices could not be loaded. Retry explicitly.');
    error.ambiguous = isProgress;
    throw error;
  }
  if (pending) await pending;
  check();
  if (!response.ok) {
    if (response.status === 401) await verifySession(true, 'doctor');
    throw new SessionError(response.status === 403 || response.status === 404
      ? 'This material is unavailable to your authenticated Doctor identity.'
      : response.status === 503 ? 'Best Practices is temporarily unavailable. Retry explicitly.'
        : 'Best Practices request failed. Retry explicitly.', response.status);
  }
  const fileTypes = path.endsWith('/thumbnail') ? ['image/jpeg'] : ['application/pdf', 'video/mp4', 'video/webm'];
  if (isFile && (!(data instanceof Blob) || !data.size || data.size > 100 * 1024 * 1024
      || !fileTypes.includes(data.type))) {
    throw new SessionError('Private Best Practices file response was invalid.');
  }
  if (!isFile && (!data || typeof data !== 'object')) throw new SessionError('Best Practices returned an invalid response.');
  return data;
}
