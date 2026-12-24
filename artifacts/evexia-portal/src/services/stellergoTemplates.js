import { stellergoRequest, SessionError, reportingIdentityGuard } from '../auth/adminSession.js';
import { downloadBlob } from './downloads.js';

const uuid = (value) => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
const revisionOK = (v) => Number.isSafeInteger(v) && v > 0;
export const PDF_RENDERER = 'stellergo-a4-v1';
export const PDF_MAX_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const photoMetaOK = (p) => p && uuid(p.id) && typeof p.key === 'string' && typeof p.content_type === 'string'
  && Number.isSafeInteger(p.size) && typeof p.checksum === 'string' && p.state === 'verified';
const pdfOK = (p) => p == null || (['pending', 'failed', 'ready'].includes(p.status)
  && (p.status !== 'ready' || (typeof p.key === 'string' && typeof p.checksum === 'string')));
// Saved items are frozen snapshots of the selected library revisions.
const snapshotTextOK = (value) => typeof value === 'string' && [...value].length <= 240
  && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
const itemOK = (i, languages) => uuid(i.id) && revisionOK(i.revision) && uuid(i.photo_id) && photoMetaOK(i.photo) && i.photo.id === i.photo_id
  && languages.every((l) => snapshotTextOK(i.texts?.[l.id]));
const visibilityOK = (v) => v && ['all', 'zones', 'hidden'].includes(v.mode)
  && Array.isArray(v.zone_ids) && v.zone_ids.every(uuid) && Array.isArray(v.zones) && v.zones.every((z) => zoneOK(z));
const templateOK = (v) => v && visibilityOK(v.visibility) && uuid(v.id) && Number.isSafeInteger(v.version) && v.version > 0
  && typeof v.name === 'string' && typeof v.heading === 'string' && v.languages?.length === 3
  && new Set(v.languages.map((l) => l.id)).size === 3
  && v.languages.every((l) => uuid(l.id) && typeof l.name === 'string')
  && Array.isArray(v.items) && v.items.length > 0 && v.items.length <= 200
  && new Set(v.items.map((i) => i.id)).size === v.items.length
  && v.items.every((i) => itemOK(i, v.languages))
  && typeof v.source_digest === 'string' && /^[0-9a-f]{64}$/i.test(v.source_digest) && pdfOK(v.pdf);
function confirmed(data, writing = false) {
  if (templateOK(data)) return data;
  const error = new SessionError('Template response could not be confirmed. Preserve your draft and inspect saved versions.');
  error.ambiguous = writing;
  throw error;
}
export async function listTemplates({ limit = 10, offset = 0 } = {}, signal) {
  const data = await stellergoRequest('', { params: { limit, offset }, signal });
  if (!Array.isArray(data?.items) || !data.items.every(templateOK) || !Number.isSafeInteger(data.total)) throw new SessionError('Template listing could not be confirmed.');
  return data;
}
export async function getTemplate(id, signal, version) {
  const data = confirmed(await stellergoRequest(`/${id}`, { signal, params: version ? { version } : {} }));
  if (data.id !== id || (version && data.version !== version)) throw new SessionError('The requested saved template version was not returned.');
  return data;
}
export async function saveTemplate(body) {
  const data = confirmed(await stellergoRequest('', { body }), true);
  if (data.id !== body.id || data.version !== body.expected_version + 1) {
    const error = new SessionError('Saved version could not be confirmed. Inspect the saved template before retrying.');
    error.ambiguous = true;
    throw error;
  }
  return data;
}
export async function listLanguageChoices({ query = '', offset = 0, limit = 25 } = {}, signal) {
  const data = await stellergoRequest('/languages', { params: { query, offset, limit }, signal });
  if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total)
      || !data.items.every((v) => uuid(v.id) && typeof v.name === 'string')) throw new SessionError('Language choices could not be confirmed.');
  return data;
}
export async function listLibraryLanguages({ query = '', offset = 0, limit = 25 } = {}, signal) {
  const data = await stellergoRequest('/allergens/languages', { params: { query, offset, limit }, signal });
  if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total)
      || !data.items.every((v) => uuid(v.id) && typeof v.name === 'string')) throw new SessionError('Saved library language choices could not be confirmed.');
  return data;
}
/** Labels for saved language IDs (1..100), including inactive/deleted ones. Not author choices. */
export async function getLanguageLabels(ids, signal) {
  return Object.fromEntries((await getLanguageDetails(ids, signal)).map((v) => [v.id, v.name]));
}
export async function getLanguageDetails(ids, signal) {
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  if (unique.length > 100 || !unique.every(uuid)) throw new SessionError('Too many or invalid language IDs to label.');
  const data = await stellergoRequest('/languages/labels', { params: { ids: unique.join(',') }, signal });
  if (!Array.isArray(data?.items) || !data.items.every((v) => uuid(v.id) && typeof v.name === 'string'
      && (v.translation_code == null || (typeof v.translation_code === 'string' && /^[a-z]{2}$/.test(v.translation_code))))) throw new SessionError('Language labels could not be confirmed.');
  const names = Object.fromEntries(data.items.filter((v) => unique.includes(v.id)).map((v) => [v.id, v.name]));
  if (unique.some((v) => !names[v])) throw new SessionError('Some saved language labels were not returned. Retry.');
  return data.items.filter((v) => unique.includes(v.id));
}
export async function suggestAllergenNames(body, signal) {
  const data = await stellergoRequest('/name-suggestions', { body, signal });
  const ids = body.target_language_ids;
  if (!Array.isArray(data?.suggestions) || data.suggestions.length !== ids.length
      || new Set(data.suggestions.map((s) => s.language_id)).size !== ids.length
      || !data.suggestions.every((s) => ids.includes(s.language_id) && typeof s.text === 'string'
        && s.text.trim() && [...s.text].length <= 240)) throw new SessionError('Translation suggestions could not be confirmed. Your work is unchanged.');
  return data.suggestions;
}
// Frozen template snapshot photograph (never the current library photo).
export const getPhoto = (templateId, assetId, signal, version) =>
  stellergoRequest(`/${templateId}/photos/${assetId}`, { signal, image: true, params: version ? { version } : {} });

/* ---------- Allergen library ---------- */
function confirmedSeed(data, writing = false) {
  const outcomes = ['imported', 'skipped', 'conflicting', 'pending'];
  if (data && ['not_started', 'partial', 'already_seeded', 'conflicting', 'blocked'].includes(data.state)
      && /^[0-9a-f]{64}$/.test(data.fingerprint) && data.source_rows === 200 && data.source_photos === 198
      && typeof data.can_seed === 'boolean' && Array.isArray(data.blockers) && data.blockers.every((v) => typeof v === 'string')
      && [...outcomes, 'incomplete'].every((k) => Number.isSafeInteger(data.counts?.[k]) && data.counts[k] >= 0 && data.counts[k] <= 200)
      && outcomes.reduce((n, k) => n + data.counts[k], 0) === 200
      && Array.isArray(data.rows) && data.rows.length === 200
      && data.rows.every((r, i) => r.number === i + 1 && outcomes.includes(r.outcome) && typeof r.reason === 'string' && typeof r.incomplete === 'boolean')
      && outcomes.every((k) => data.rows.filter((r) => r.outcome === k).length === data.counts[k])
      && data.rows.filter((r) => r.incomplete).length === data.counts.incomplete
      && (data.next_row === null || (Number.isSafeInteger(data.next_row) && data.rows[data.next_row - 1]?.outcome === 'pending'))
      && (!data.can_seed || (!data.blockers.length && data.next_row !== null && ['not_started', 'partial'].includes(data.state)))) return data;
  const error = new SessionError('Setup status could not be confirmed. Reconcile status before any further setup step.');
  error.ambiguous = writing;
  throw error;
}
export async function getLibrarySeedStatus(signal) {
  return confirmedSeed(await stellergoRequest('/allergens/seed', { signal }));
}
export async function seedLibraryStep(status) {
  return confirmedSeed(await stellergoRequest('/allergens/seed/step', {
    body: { fingerprint: status.fingerprint, number: status.next_row, confirm: true },
  }), true);
}

const allergenOK = (a) => a && uuid(a.id) && Number.isSafeInteger(a.revision) && a.revision > 0 && typeof a.name === 'string'
  && ['active', 'inactive'].includes(a.status)
  && a.texts && typeof a.texts === 'object' && Object.entries(a.texts).every(([k, v]) => uuid(k) && typeof v === 'string')
  && Array.isArray(a.zone_ids) && a.zone_ids.length <= 100 && a.zone_ids.every(uuid)
  && new Set(a.zone_ids).size === a.zone_ids.length
  && Array.isArray(a.zones) && a.zones.length === a.zone_ids.length
  && a.zones.every((v) => zoneOK(v) && a.zone_ids.includes(v.id)) && new Set(a.zones.map((v) => v.id)).size === a.zones.length
  && (a.photo === null || photoMetaOK(a.photo)) && Array.isArray(a.photos);
const zoneOK = (v) => v && uuid(v.id) && typeof v.name === 'string' && typeof v.eligible === 'boolean';
function confirmedAllergen(data, writing = false) {
  if (allergenOK(data)) return data;
  const error = new SessionError('Library entry response could not be confirmed. Your form is kept; reload the entry to review.');
  error.ambiguous = writing;
  throw error;
}
/** Entry is usable in a template only with a verified photo and at least one name. */
export const allergenComplete = (a) => !!a?.photo && Object.values(a.texts || {}).some((t) => t.trim());
export const allergenEligible = (a) => a?.status === 'active' && allergenComplete(a);
/** Reasons an entry cannot be used yet (missing names and/or photograph). */
export const allergenGaps = (a) => [...(Object.values(a?.texts || {}).some((t) => t.trim()) ? [] : ['no names']), ...(a?.photo ? [] : ['no photo'])];
const libraryFilters = ({ query = '', languageId, zoneId, status = 'all' } = {}) => ({
  query, status, ...(languageId ? { language_id: languageId } : {}), ...(zoneId ? { zone_id: zoneId } : {}),
});
export async function listAllergens({ query = '', limit = 25, offset = 0, languageId, zoneId, status = 'all' } = {}, signal) {
  const data = await stellergoRequest('/allergens', { params: { ...libraryFilters({ query, languageId, zoneId, status }), limit, offset }, signal });
  if (!Array.isArray(data?.items) || !data.items.every(allergenOK) || !Number.isSafeInteger(data.total)) throw new SessionError('Allergen library could not be confirmed.');
  return data;
}
/** Read the entire matching set sequentially; never return a partial collection. */
export async function collectAllergens({ query = '', zoneId } = {}, signal, onProgress) {
  const limit = 100;
  const entries = new Map();
  let total;
  for (let offset = 0; ; offset += limit) {
    signal.throwIfAborted();
    const page = await listAllergens({ query: query.trim(), zoneId, limit, offset, status: 'active' }, signal);
    signal.throwIfAborted();
    if (total === undefined) total = page.total;
    if (total < 0 || total > 1000000 || page.total !== total
        || page.items.length !== Math.min(limit, Math.max(0, total - offset))) {
      throw new SessionError('The matching library results changed or could not be collected completely. Retry; nothing was added.');
    }
    page.items.forEach((a) => entries.set(a.id, a));
    onProgress?.(Math.min(offset + limit, total), total);
    if (offset + limit >= total) break;
  }
  if (entries.size !== total) {
    throw new SessionError('The matching library results changed while paging. Retry; nothing was added.');
  }
  return [...entries.values()];
}
export async function getAllergen(id, signal) {
  const data = confirmedAllergen(await stellergoRequest(`/allergens/${id}`, { signal }));
  if (data.id !== id) throw new SessionError('The requested library entry was not returned.');
  return data;
}
export async function saveAllergen(body) {
  const data = confirmedAllergen(await stellergoRequest('/allergens', { body }), true);
  if (data.id !== body.id || data.revision !== body.expected_revision + 1) {
    const error = new SessionError('Saved library revision could not be confirmed. Reload the entry to review before saving again.');
    error.ambiguous = true;
    throw error;
  }
  return data;
}
export async function setAllergenStatus(id, body) {
  const data = confirmedAllergen(await stellergoRequest(`/allergens/${id}/status`, { body }), true);
  if (data.id !== id || data.revision !== body.expected_revision + 1 || data.status !== body.status) {
    const error = new SessionError('Status save could not be confirmed. Load the latest entry before deciding again.');
    error.ambiguous = true;
    throw error;
  }
  return data;
}
export async function uploadAllergenPhoto(id, expectedRevision, file) {
  if (!IMAGE_TYPES.includes(file?.type) || file.size > 10 * 1024 * 1024 || !file.size) {
    throw new Error('Choose a JPEG, PNG or WebP image up to 10 MiB (or the configured smaller server limit).');
  }
  const data = confirmedAllergen(await stellergoRequest(`/allergens/${id}/photos`, { file, params: { filename: file.name, expected_revision: expectedRevision } }), true);
  if (data.id !== id || data.revision !== expectedRevision + 1 || !data.photo) {
    const error = new SessionError('Photograph attachment could not be confirmed. Reload the entry to check the current photograph.');
    error.ambiguous = true;
    throw error;
  }
  return data;
}
export const getAllergenPhoto = (id, photoId, signal) => stellergoRequest(`/allergens/${id}/photos/${photoId}`, { signal, image: true });

/* ---------- Image-free library transfers and Zone Master choices ---------- */
async function zoneChoices(path, { query = '', limit = 25, offset = 0 } = {}, signal) {
  const data = await stellergoRequest(path, { params: { query, limit, offset }, signal });
  if (!Array.isArray(data?.items) || !data.items.every(zoneOK) || !Number.isSafeInteger(data.total)
      || data.total < 0 || data.items.length > limit) throw new SessionError('Zone choices could not be confirmed. Retry.');
  return data;
}
export const listZoneChoices = (params, signal) => zoneChoices('/zones', params, signal);
export const listLibraryZones = (params, signal) => zoneChoices('/allergens/zones', params, signal);

async function libraryDownload(path, params, format, kind, signal) {
  if (!['csv', 'xlsx'].includes(format)) throw new Error('Choose CSV or XLSX.');
  const guard = reportingIdentityGuard();
  const blob = await stellergoRequest(path, { params: { ...params, format }, transfer: true, signal });
  await downloadBlob(blob, `evexia-stellergo-library${kind === 'sample' ? '-sample' : ''}.${format}`,
    { source: 'stellergo', kind, format: format.toUpperCase() }, { signal, guard });
}
export const exportLibrary = (filters, format, signal) => libraryDownload('/allergens/export', libraryFilters(filters), format, 'export', signal);
export const downloadLibrarySample = (format, signal) => libraryDownload('/allergens/import/sample', {}, format, 'sample', signal);

function importFile(file) {
  if (!file?.size || file.size > 2 * 1024 * 1024 || !/\.(csv|xlsx)$/i.test(file.name)) {
    throw new Error('Choose a non-empty CSV or XLSX file up to 2 MiB.');
  }
}
const transferRowsOK = (rows) => Array.isArray(rows) && rows.length > 0 && rows.length <= 1000
  && rows.every((r, index) => r.row === index + 2 && typeof r.reference === 'string' && typeof r.name === 'string'
    && typeof r.status === 'string' && r.texts && typeof r.texts === 'object' && !Array.isArray(r.texts)
    && Object.entries(r.texts).every(([id, text]) => uuid(id) && typeof text === 'string')
    && r.language_names && typeof r.language_names === 'object' && !Array.isArray(r.language_names)
    && Object.entries(r.language_names).every(([id, name]) => uuid(id) && typeof name === 'string')
    && Array.isArray(r.zones) && r.zones.length <= 100 && r.zones.every(zoneOK)
    && Array.isArray(r.errors) && r.errors.every((e) => typeof e === 'string'));
export async function reviewLibraryImport(file, requestId, signal) {
  importFile(file);
  if (!uuid(requestId)) throw new Error('Start a fresh review.');
  const data = await stellergoRequest('/allergens/import/review', {
    file, params: { filename: file.name, request_id: requestId }, signal,
  });
  if (!data || data.request_id !== requestId || !/^[0-9a-f]{64}$/.test(data.digest)
      || !transferRowsOK(data.rows) || data.valid !== data.rows.filter((r) => !r.errors.length).length) {
    throw new SessionError('Import review could not be confirmed. Nothing was saved. Review again.');
  }
  return data;
}
export async function commitLibraryImport(file, review, signal) {
  importFile(file);
  if (!uuid(review?.request_id) || !/^[0-9a-f]{64}$/.test(review?.digest)) throw new Error('Review the file before confirming.');
  const data = await stellergoRequest('/allergens/import/commit', {
    file, params: { filename: file.name, request_id: review.request_id, digest: review.digest, confirm: true }, signal,
  });
  if (!data || data.request_id !== review.request_id || !transferRowsOK(data.rows)
      || !Number.isSafeInteger(data.imported) || data.imported < 1
      || data.imported !== data.rows.filter((r) => !r.errors.length).length
      || data.skipped !== data.rows.length - data.imported || !Array.isArray(data.entry_ids)
      || data.entry_ids.length !== data.imported || !data.entry_ids.every(uuid)
      || new Set(data.entry_ids).size !== data.imported) {
    const error = new SessionError('Import outcome could not be confirmed. Keep this review and retry the original confirmation safely.');
    error.ambiguous = true;
    throw error;
  }
  return data;
}

/* ---------- Retained PDF for a saved version ---------- */
const pdfPath = (id, version) => `/${id}/versions/${version}/pdf`;
function confirmedVersion(data, id, version, writing) {
  const t = confirmed(data, writing);
  if (t.id !== id || t.version !== version) {
    const error = new SessionError('PDF status for this saved version could not be confirmed. Reload the status.');
    error.ambiguous = writing;
    throw error;
  }
  return t;
}
export async function uploadTemplatePdf(template, blob, signal) {
  if (!(blob instanceof Blob) || blob.type !== 'application/pdf' || !blob.size || blob.size > PDF_MAX_BYTES) {
    throw new Error('The rendered PDF is larger than 10 MiB or empty. Shorten the template or use smaller photographs.');
  }
  return confirmedVersion(await stellergoRequest(pdfPath(template.id, template.version), {
    file: blob, signal, params: { source_digest: template.source_digest, renderer: PDF_RENDERER },
  }), template.id, template.version, true);
}
export async function recordPdfFailure(template, signal) {
  return confirmedVersion(await stellergoRequest(`${pdfPath(template.id, template.version)}/failure`, {
    signal, body: { source_digest: template.source_digest, reason: 'render_failed' },
  }), template.id, template.version, true);
}
export const getTemplatePdf = (id, version, signal) => stellergoRequest(pdfPath(id, version), { signal, pdf: true });

/* ---------- Draft helpers ---------- */
export const itemLabel = (item, languages) => item.name
  || languages.map((l) => (l?.id ? item.texts?.[l.id] : '')).find((v) => v?.trim())
  || Object.values(item.texts || {}).find((v) => v?.trim()) || 'Library entry';

export function templateErrors(draft) {
  const errors = [];
  if (!draft.name?.trim()) errors.push('Enter a template name.');
  if (!draft.heading?.trim()) errors.push('Enter the printed heading.');
  const languages = draft.languages || [];
  if (languages.length !== 3 || languages.some((v) => !v?.id) || new Set(languages.map((v) => v?.id)).size !== 3) errors.push('Choose exactly three distinct languages in display order.');
  if (!draft.items?.length) errors.push('Add at least one allergen from the library.');
  draft.items?.forEach((item, index) => {
    if (!item.photo_id) errors.push(`Row ${index + 1}: the library entry has no verified photograph. Attach one in the library, then refresh this row.`);
  });
  return errors;
}
const visibilityBody = (v) => ({ mode: v.mode, zone_ids: v.mode === 'zones' ? v.zones.map((z) => z.id) : [] });
export async function setTemplateVisibility(id, visibility) {
  const data = await stellergoRequest(`/${id}/visibility`, { body: visibilityBody(visibility) });
  if (!visibilityOK(data) || data.mode !== visibility.mode) throw new SessionError('Visibility could not be confirmed. Save it again.');
  return data;
}
export function templatePayload(draft) {
  return {
    ...(draft.version ? {} : { visibility: visibilityBody(draft.visibility) }), request_id: crypto.randomUUID(), id: draft.id, expected_version: draft.version || 0, name: draft.name, heading: draft.heading,
    language_ids: draft.languages.map((l) => l.id),
    items: draft.items.map((i) => ({ id: i.id, revision: i.revision })) };
}
