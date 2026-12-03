import { stellergoRequest, SessionError } from '../auth/adminSession.js';

const uuid = (value) => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
const templateOK = (v) => v && uuid(v.id) && Number.isSafeInteger(v.version) && v.version > 0
  && typeof v.name === 'string' && typeof v.heading === 'string' && v.languages?.length === 3
  && new Set(v.languages.map((l) => l.id)).size === 3
  && v.languages.every((l) => uuid(l.id) && typeof l.name === 'string')
  && Array.isArray(v.items) && v.items.length > 0 && v.items.length <= 200
  && v.items.every((i) => uuid(i.id) && uuid(i.photo_id) && v.languages.every((l) => typeof i.texts?.[l.id] === 'string' && i.texts[l.id].trim()));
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
export async function uploadPhoto(templateId, file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file?.type) || file.size > 10 * 1024 * 1024 || !file.size) {
    throw new Error('Choose a JPEG, PNG or WebP image up to 10 MiB (or the configured smaller server limit).');
  }
  const data = await stellergoRequest(`/${templateId}/photos`, { file, params: { filename: file.name } });
  if (!uuid(data?.id) || data.template_id !== templateId || data.state !== 'verified') {
    throw new Error('Photograph verification could not be confirmed. Retry the image upload; the previous photo is unchanged.');
  }
  return data;
}
export const getPhoto = (templateId, assetId, signal) => stellergoRequest(`/${templateId}/photos/${assetId}`, { signal, image: true });

export function templateErrors(draft) {
  const errors = [];
  if (!draft.name?.trim()) errors.push('Enter a template name.');
  if (!draft.heading?.trim()) errors.push('Enter the printed heading.');
  const languages = draft.languages || [];
  if (languages.length !== 3 || languages.some((v) => !v?.id) || new Set(languages.map((v) => v?.id)).size !== 3) errors.push('Choose exactly three distinct languages in display order.');
  if (!draft.items?.length) errors.push('Add at least one test item.');
  draft.items?.forEach((item, index) => {
    languages.forEach((language, column) => {
      if (language?.id && !item.texts?.[language.id]?.trim()) errors.push(`Row ${index + 1}: enter ${language.name || `language ${column + 1}`} text.`);
    });
    if (!item.photo_id) errors.push(`Row ${index + 1}: upload a verified photograph.`);
  });
  return errors;
}
export function templatePayload(draft) {
  return { request_id: crypto.randomUUID(), id: draft.id, expected_version: draft.version || 0, name: draft.name, heading: draft.heading,
    language_ids: draft.languages.map((l) => l.id),
    items: draft.items.map((i) => ({ id: i.id, photo_id: i.photo_id, texts: Object.fromEntries(draft.languages.map((l) => [l.id, i.texts[l.id]])) })) };
}
