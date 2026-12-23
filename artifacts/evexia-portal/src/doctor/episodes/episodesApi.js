import { doctorEpisodesRequest } from '../../auth/adminSession.js';

export const SEVERITIES = Object.freeze(['Mild', 'Moderate', 'Severe']);
export const PAGE = 25;
export const MAX_PHOTOS = 6;
export const IMAGE_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);
export const MAX_IMAGE = 5 * 1024 * 1024;
const seg = (v) => encodeURIComponent(v);
const cursorParams = (query, cursor) => ({ query: query || '', limit: PAGE, ...(cursor ? { cursor } : {}) });

export const searchEpisodePatients = (query, cursor, signal) => doctorEpisodesRequest('/patients', { params: cursorParams(query, cursor), signal });
export const searchSymptoms = (query, cursor, signal) => doctorEpisodesRequest('/symptoms', { params: cursorParams(query, cursor), signal });
export const listItSuborders = (patientId, { query = '', offset = 0 }, signal) =>
  doctorEpisodesRequest(`/patients/${seg(patientId)}/it-suborders`, { params: { query, limit: PAGE, offset }, signal });
export const listEpisodes = (patientId, offset, signal) =>
  doctorEpisodesRequest(`/patients/${seg(patientId)}`, { params: { limit: PAGE, offset }, signal });
export const listSavedEpisodes = ({ patientId, offset = 0 }, signal) =>
  doctorEpisodesRequest('', { params: { limit: PAGE, offset, ...(patientId ? { patientId } : {}) }, signal });
export const createEpisode = (body) => doctorEpisodesRequest('', { body });
export const episodeRequestStatus = (requestId) => doctorEpisodesRequest(`/requests/${seg(requestId)}`);
export const uploadEpisodeImage = (patientId, file) => doctorEpisodesRequest(`/patients/${seg(patientId)}/images`, { file });
export const episodeImage = (episodeId, imageId, signal) => doctorEpisodesRequest(`/${seg(episodeId)}/images/${seg(imageId)}`, { image: true, signal });

export const symptomKey = (s) => s.masterId ? `m:${s.masterId}` : `c:${s.name.trim().replace(/\s+/g, ' ').toLocaleLowerCase()}`;

// A saved reply must equal the frozen body (master names are server-authored).
export function matchesEpisode(item, body) {
  if (!item || !body) return false;
  return item.requestId === body.requestId && item.patientId === body.patientId && item.date === body.date
    && item.severity === body.severity && (item.notes || '') === body.notes
    && item.symptoms.length === body.symptoms.length
    && item.symptoms.every((s, i) => (s.masterId || null) === body.symptoms[i].masterId
      && (s.masterId || s.name === body.symptoms[i].name))
    && (item.itSuborder?.orderId || null) === (body.itSuborder?.orderId || null)
    && (item.itSuborder?.suborderId || null) === (body.itSuborder?.suborderId || null)
    && item.imageIds.length === body.imageIds.length && item.imageIds.every((id, i) => id === body.imageIds[i]);
}
