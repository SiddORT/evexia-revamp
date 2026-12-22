import { doctorMyDayRequest } from '../../auth/adminSession.js';

export const getMyDay = (signal) => doctorMyDayRequest('', { signal });
export const getMyDaySection = (section, offset) => doctorMyDayRequest('', { params: { section, offset } });
export const getEngagement = (patientId, signal) => doctorMyDayRequest(`/patients/${patientId}`, { signal });
export const saveEngagement = (patientId, body) => doctorMyDayRequest(`/patients/${patientId}`, { body });
export const markNotResponding = (patientId, expectedVersion) =>
  doctorMyDayRequest(`/patients/${patientId}/not-responding`, { body: { expectedVersion } });
