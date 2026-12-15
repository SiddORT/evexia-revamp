import { patientRequest } from '../auth/adminSession.js';
import { downloadServerBlob } from './downloads.js';

const clean = (params = {}) => Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '' && value !== 'all'));
export const listPatients = (params, signal) => patientRequest('', { params: clean(params), signal });
export const getPatient = (id, signal) => patientRequest(`/${id}`, { signal });
export const lookupPatientPIN = (pin, signal, action = 'add') => patientRequest(`/postal/${pin}`, { signal, params: { action } });
export const patientDoctorChoices = (params, signal) => patientRequest('/references', { params: clean(params), signal });
export async function patientLanguageChoices(params, signal, transport = patientRequest) {
  const data = await transport('/language-choices', { params: clean(params), signal });
  if (!data || !Array.isArray(data.items) || !Number.isInteger(data.limit) || data.limit < 1 || data.limit > 100
      || data.items.length > data.limit
      || !(data.nextCursor === null || (typeof data.nextCursor === 'string' && /^[0-9a-f-]{36}$/i.test(data.nextCursor)))
      || data.items.some((item) => typeof item?.name !== 'string' || item.name.trim() !== item.name
        || [...item.name].length < 1 || [...item.name].length > 200)) {
    throw new Error('Language choices could not be confirmed. Your patient draft is preserved. Retry languages.');
  }
  return data;
}
export async function patientFilterChoices(signal) {
  const result = await patientRequest('/filters', { signal });
  if (!result || !Array.isArray(result.items) || !Number.isInteger(result.limit) || result.limit < 1 || result.items.length > result.limit) {
    throw new Error('Patient filter choices are unavailable. Refresh before continuing.');
  }
  const doctors = Array.isArray(result.doctors) ? result.doctors : [];
  const languages = Array.isArray(result.languages) ? result.languages : [];
  const states = Array.isArray(result.states) ? result.states : [];
  const cities = Array.isArray(result.cities) ? result.cities : [];
  const citiesByState = result.citiesByState && typeof result.citiesByState === 'object' && !Array.isArray(result.citiesByState) ? result.citiesByState : {};
  if (doctors.length > result.limit) {
    throw new Error('Patient filter choices are unavailable. Refresh before continuing.');
  }
  return { items: result.items, doctors, languages, states, cities, citiesByState, limit: result.limit };
}
export async function patientMRChoices(signal) {
  const result = await patientFilterChoices(signal);
  return result.items;
}
// Patient Doctor Mapping (bounded list limit <= 100, history limit <= 50).
export const listPatientMappings = (params, signal) => patientRequest('/mappings', { params: clean({ ...params, limit: Math.min(Number(params?.limit) || 25, 100) }), signal });
export const patientAssignmentHistory = (id, { limit = 20, offset = 0 } = {}, signal) => patientRequest(`/${id}/assignment-history`, { params: { limit: Math.min(limit, 50), offset }, signal });
// expected_mr_id is the reviewed destination Doctor's MR; the server rejects a mismatch with 409 patient_stale (ignored for unmap).
export const assignPatientDoctor = (record, { doctorId, reason, expected_mr_id }) => patientRequest(`/${record.id}/assignment`, { body: {
  doctorId: doctorId || null, expected_version: record.version, expected_mr_id: doctorId ? (expected_mr_id || null) : null,
  ...(reason && reason.trim() ? { reason: reason.trim() } : {}), confirm_unmap: !doctorId,
} });
// Create never forwards edit-only safeguards such as expected_mr_id.
export const createPatient = ({ expected_mr_id: _ignored, ...body }) => patientRequest('', { body });
// Unmapped Patients may be edited without remapping: an empty doctorId is sent as null.
// expected_mr_id is only sent when the caller supplies it (Doctor link changed); unchanged links omit it.
export const editPatient = (record, { expected_mr_id: expectedMR, ...body }) => patientRequest(`/${record.id}/edit`, { body: {
  ...body, doctorId: body.doctorId || null, expected_version: record.version, ...(expectedMR ? { expected_mr_id: expectedMR } : {}),
} });
export const statusPatient = (record, status) => patientRequest(`/${record.id}/status`, { body: { status, expected_version: record.version } });
export const deletePatient = (record) => patientRequest(`/${record.id}/delete`, { body: { expected_version: record.version } });
export const samplePatients = (format, signal) => patientRequest('/sample', { params: { format }, download: true, signal });
export const exportPatients = (params, format, signal) => patientRequest('/export', { params: { ...clean(params), format }, download: true, signal });
export const reviewPatients = (file, signal) => patientRequest('/import/review', { file, params: { filename: file.name }, signal });
export const importPatients = (file, digest) => patientRequest('/import/commit', { file, params: { filename: file.name, digest, confirm: true } });
export const downloadPatientFile = (blob, format, sample = false) => downloadServerBlob(blob, `evexia-patient-${sample ? 'sample' : 'master'}.${format}`);
export function businessToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const get = (key) => parts.find((part) => part.type === key).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export function patientAge(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  const [y, m, d] = businessToday().split('-').map(Number);
  return y - year - (m < month || (m === month && d < day) ? 1 : 0);
}
