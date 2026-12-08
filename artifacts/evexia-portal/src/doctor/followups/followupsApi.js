import { doctorFollowUpsRequest, doctorPatientsRequest } from '../../auth/adminSession.js';

export const FOLLOWUP_MODES = Object.freeze(['Call', 'Physical Checkup']);
export const FOLLOWUP_TYPES = Object.freeze(['Normal', 'Allergy Test', 'Dosage']);
export const FOLLOWUP_DOSAGES = Object.freeze(['PD', 'DD', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8']);
export const FOLLOWUP_STATUSES = Object.freeze(['Scheduled', 'Completed', 'Cancelled']);
export const PAGE = 25;

export const listFollowUps = ({ patientId, mode, type, status, offset = 0, limit = PAGE } = {}, signal) =>
  doctorFollowUpsRequest('', {
    method: 'GET',
    params: { patientId, mode, type, status, limit, offset },
    signal,
  });

export const createFollowUp = (body) =>
  doctorFollowUpsRequest('', { method: 'POST', body });

export const updateFollowUpStatus = (followupId, status) =>
  doctorFollowUpsRequest(`/${encodeURIComponent(followupId)}/status`, {
    method: 'PATCH',
    body: { status },
  });

export async function searchFollowUpPatients(query, cursor, signal) {
  const offset = typeof cursor === 'number' ? cursor : 0;
  const page = await doctorPatientsRequest({ limit: PAGE, offset, query: query || '', signal });
  const nextOffset = offset + page.items.length;
  return {
    items: page.items,
    nextCursor: nextOffset < page.total ? nextOffset : null,
  };
}
