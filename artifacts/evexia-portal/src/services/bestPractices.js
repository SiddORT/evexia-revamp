import { bestPracticesAdminRequest, doctorBestPracticesRequest } from '../auth/adminSession.js';

export const listAdminBestPractices = (signal) =>
  bestPracticesAdminRequest('', { signal });
export const listBestPracticeDoctorChoices = (query = '', signal, offset = 0, limit = 100) =>
  bestPracticesAdminRequest('/doctor-choices', { params: { query, offset, limit }, signal });
export const uploadBestPracticeFile = (file) =>
  bestPracticesAdminRequest('/uploads', { file, params: { filename: file.name } });
export const createBestPractice = (body) =>
  bestPracticesAdminRequest('', { method: 'POST', body });
export const updateBestPractice = (id, body) =>
  bestPracticesAdminRequest(`/${id}`, { method: 'PUT', body });
export const archiveBestPractice = (id, expectedVersion) =>
  bestPracticesAdminRequest(`/${id}/archive`, { method: 'POST', body: { expectedVersion } });
export const bestPracticeActivity = (id, signal) =>
  bestPracticesAdminRequest(`/${id}/activity`, { signal });
export const bestPracticeHistory = (id, signal) =>
  bestPracticesAdminRequest(`/${id}/history`, { signal });
export const readBestPracticeRevisionFile = (id, revisionId, signal) =>
  bestPracticesAdminRequest(`/${id}/revisions/${revisionId}/file`, { signal, binary: true });

export const readAdminBestPracticeThumbnail = (item, signal) =>
  bestPracticesAdminRequest(`/${item.id}/thumbnail`, { signal, binary: true });

export const listDoctorBestPractices = (signal) =>
  doctorBestPracticesRequest('', { signal });
export const markBestPracticeOpened = (revisionId) =>
  doctorBestPracticesRequest(`/${revisionId}/open`, { method: 'POST' });
export const markBestPracticeComplete = (revisionId) =>
  doctorBestPracticesRequest(`/${revisionId}/complete`, { method: 'POST' });
export const readDoctorBestPracticeThumbnail = (item, signal) =>
  doctorBestPracticesRequest(`/${item.revisionId}/thumbnail`, { signal, binary: true });
export const readDoctorBestPracticeFile = (revisionId, signal) =>
  doctorBestPracticesRequest(`/${revisionId}/file`, { signal, binary: true });
