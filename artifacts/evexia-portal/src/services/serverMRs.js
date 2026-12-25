import { roundRate } from './rates.js';
import { mrRequest } from '../auth/adminSession.js';
import { downloadServerBlob } from './downloads.js';
import { dialCountry, normalizePhone } from './phoneCountries.js';
import { ADDRESS_TEXT_FIELDS, businessTextErrors, masterNameError, normalizeMasterName, textLength } from './masterValidation.js';

// Server-backed MR Master. Separate from services/mrs.js, which serves the
// browser-local demo consumers and must stay untouched.
const clean = (params = {}) => Object.fromEntries(Object.entries(params)
  .filter(([, value]) => value !== undefined && value !== null && value !== '' && value !== 'all'));

export const MR_FIELDS = ['name', 'phone', 'dialCountry', 'userId', 'email', 'contactRequirement', 'zoneId', 'zoneIds', 'hq', 'employeeCode',
  'dateOfJoining', 'designation_id', 'reportingManagerId', 'reportingStaffId', 'reportingAdminId', 'paymentLimit', 'doctorDaysLimit', 'status', 'pincode',
  'addressLine1', 'addressLine2', 'landmark', 'city', 'state', 'country'];
export const MAX_LENGTH = { name: 200, employeeCode: 64, addressLine1: 300, addressLine2: 300, landmark: 200, city: 100, state: 100, country: 100, phone: 20, email: 320 };
export const USERNAME_PATTERN = /^(?:MR-[0-9]{3,}|[a-z][a-z0-9._-]{2,31})$/;
export const UUID_PATTERN = /^[0-9a-f-]{36}$/i;

export const listMRs = (params, signal) => mrRequest('', { params: clean(params), signal });
export const mrAssociatedDoctors = (id, params, signal) => mrRequest(`/${id}/doctors`, { params: clean(params), signal });
export const getMR = (id, signal) => mrRequest(`/${id}`, { signal });
export const MR_EMAIL_CONFLICT = 'This email is already used by an MR or Doctor. Enter a different email.';
export async function checkMREmail(email, signal) {
  const result = await mrRequest('/email-availability', { body: { email }, signal });
  if (typeof result?.available !== 'boolean') throw new Error('Email availability could not be confirmed.');
  return result.available;
}
export const resolveMRAccount = (username, signal) => mrRequest(`/account/${username}`, { signal });
export const resolveCreatedMR = (employeeCode, signal) => mrRequest('/created', { params: { employee_code: employeeCode }, signal });
export const mrReferences = (kind, { query = '', limit = 100, offset = 0, cursor, includeSaved, activeOnly } = {}, signal) =>
   mrRequest('/references', { params: clean({ kind, query, limit, offset, cursor, include_saved: includeSaved, active_only: activeOnly }), signal });
export const mrReportingChoices = ({ query = '', limit = 100, cursor, includeSaved, editedId, parentType = 'mr' } = {}, signal) =>
  mrRequest('/manager-choices', { params: clean({ query, limit: Math.min(limit, 100), cursor,
    selected_id: includeSaved, edited_id: editedId, parent_type: parentType }), signal });
export const mrReportingFilterChoices = ({ query = '', limit = 100, offset = 0, includeSaved } = {}, signal) =>
  mrRequest('/reporting-filter-choices', { params: clean({ query, limit: Math.min(limit, 100), offset, include_saved: includeSaved }), signal });
// Strictly parent-scoped MR coverage choices: kind zones | headquarters | areas.
export const mrTerritoryChoices = (kind, { query = '', limit = 100, offset = 0, includeSaved, zoneId, hqIds } = {}, signal) =>
  mrRequest('/territory-choices', { params: clean({ kind, query: query || undefined, limit: Math.min(limit, 100), offset, include_saved: includeSaved, zone_id: zoneId, hq_ids: hqIds?.length ? hqIds.join(',') : undefined }), signal });
export const COVERAGE_LABEL = { zone: 'Entire Zone', hq: 'Entire selected HQs', area: 'Selected Areas only' };
export const coverageScopeOf = (values) => values.areaIds?.length ? 'area' : values.hqIds?.length ? 'hq' : 'zone';
// Hide only the retired territory notice, not lifecycle or manager warnings.
export const mrAssignmentWarnings = (mr) => (mr?.assignmentWarnings || []).filter((warning) =>
  String(warning?.message || warning) !== 'Legacy territory: responsibility has not been reviewed. Missing HQ/Area collections do not authorize broad coverage.');
export const generateMRUsername = (signal) => mrRequest('/username', { signal });
export const lookupPincode = (pin, signal, action = 'add') => mrRequest(`/postal/${pin}`, { signal, params: { action } });
export const createMR = (values, initialPassword) => {
  const { userId: _serverGenerated, ...profile } = values;
  return mrRequest('', { body: { ...profile, initialPassword: initialPassword || null } });
};
export const editMR = (record, values) => mrRequest(`/${record.id}/edit`, { body: { ...values, expected_version: record.version } });
export const statusMR = (record, status) => mrRequest(`/${record.id}/status`, { body: { status, expected_version: record.version } });
export const contactMR = (record, contactRequirement) => mrRequest(`/${record.id}/contact`, { body: { contactRequirement, expected_version: record.version } });
export const deleteMR = (record) => mrRequest(`/${record.id}/delete`, { body: { expected_version: record.version } });
export const resetMRPassword = (record) => mrRequest(`/${record.id}/reset`, { body: { expected_version: record.version } });
export async function sendMRResetPasswordLink(record) {
  const data = await mrRequest(`/${record.id}/reset-link`, { body: { expected_version: record.version } });
  if (!data?.id || !['pending', 'sending', 'smtp_accepted', 'failed', 'unknown'].includes(data.status)
      || typeof data.message !== 'string') {
    throw new Error('Reset password link outcome is unknown. Check Communication Logs before sending again.');
  }
  return data;
}
export const reviewMRs = (file) => mrRequest('/import/review', { file, params: { filename: file.name } });
export const importMRs = (file, digest) => mrRequest('/import/commit', { file, params: { filename: file.name, digest, confirm: true } });
export const exportMRs = (params, format, signal) => mrRequest('/export', { params: clean({ ...params, format }), download: true, signal });
export const sampleMRs = (format, signal) => mrRequest('/sample', { params: { format }, download: true, signal });

export function downloadMRFile(blob, format, sample = false) {
  downloadServerBlob(blob, `evexia-mr-${sample ? 'template' : 'master'}.${format}`);
}

export function emptyMRValues(mr) {
  return { ...Object.fromEntries(MR_FIELDS.map((key) => [key,
    key === 'zoneIds' ? [...(mr?.zoneIds || (mr?.zoneId ? [mr.zoneId] : []))]
      : key === 'dialCountry' ? (mr?.dialCountry || 'IN')
      : key === 'contactRequirement' ? (mr?.contactRequirement || 'required')
      : key === 'status' ? (mr?.status || 'active')
      : key === 'country' ? (mr ? (mr.country ?? '') : 'India')
      : key === 'paymentLimit' ? (mr ? String(mr.paymentLimit ?? '0.00') : '')
      : key === 'doctorDaysLimit' ? (mr ? String(mr.doctorDaysLimit ?? 0) : '')
      : key === 'dateOfJoining' ? String(mr?.[key] ?? '').slice(0, 10)
      : String(mr?.[key] ?? '')])), ...territoryValues(mr) };
}

export function savedMRTerritory(mr) {
  return {
    coverageScope: mr.coverageScope ?? null,
    zoneId: String(mr.zoneId ?? ''),
    zoneIds: [...(mr.zoneIds || (mr.zoneId ? [mr.zoneId] : []))],
    hq: String(mr.hq ?? ''),
    hqIds: [...(mr.hqIds || [])],
    areaIds: [...(mr.areaIds || [])],
  };
}

// Presentation only: never choose one of several saved Zones, and show the
// saved scalar HQ without converting its unreviewed scope into responsibility.
function territoryValues(mr) {
  const saved = mr ? savedMRTerritory(mr) : null;
  return {
    coverageScope: mr ? (mr.coverageScope ?? null) : 'zone',
    zoneId: saved?.zoneIds.length === 1 ? saved.zoneIds[0] : '',
    hqIds: [...(mr?.hqIds?.length ? mr.hqIds : mr?.coverageScope == null && mr?.hq ? [mr.hq] : [])],
    areaIds: [...(mr?.areaIds || [])],
  };
}

export function mrTerritoryChanged(values, mr) {
  if (!mr) return true;
  const initial = territoryValues(mr);
  const sameIds = (left, right) => left.length === right.length && left.every((id) => right.includes(id));
  return values.zoneId !== initial.zoneId || !sameIds(values.hqIds, initial.hqIds) || !sameIds(values.areaIds, initial.areaIds);
}

function istToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function validateMRValues(values, { creating, password = '', confirm = '', unchangedTerritory = false } = {}) {
  values = normalizedValues(values);
  const errors = businessTextErrors(values, ADDRESS_TEXT_FIELDS);
  const explicit = values.coverageScope !== null;
  const required = ['name', ...(explicit ? [] : ['hq']), 'zoneId', 'employeeCode', 'dateOfJoining', 'designation_id', 'pincode', 'addressLine1', 'city', 'state', 'country'];
  if (!creating) required.push('userId');
  if (!values.phone && !values.email) {
    errors.phone = errors.email = 'Enter either a phone number or an email address.';
  }
  required.forEach((key) => { if (!values[key].trim()) errors[key] = 'This field is required.'; });
  if ((creating || !unchangedTerritory) && values.hqIds.length > 1) errors.hqIds = 'Select at most one HQ.';
  if (explicit) {
    if (!values.zoneId) errors.zoneId = 'Select exactly one Zone.';
    if (values.hqIds.some((id) => !UUID_PATTERN.test(id)) || new Set(values.hqIds).size !== values.hqIds.length) errors.hqIds = 'Select distinct saved headquarters.';
    if (values.areaIds.some((id) => !UUID_PATTERN.test(id)) || new Set(values.areaIds).size !== values.areaIds.length) errors.areaIds = 'Select distinct saved areas.';
    if (values.areaIds.length && !values.hqIds.length) errors.areaIds = 'Areas require at least one selected HQ.';
  } else if (!values.zoneIds.length || values.zoneIds.length > 10000 || values.zoneIds.some((id) => !UUID_PATTERN.test(id))) errors.zoneId = 'Select between 1 and 10,000 saved zones.';
  for (const [key, max] of Object.entries(MAX_LENGTH)) if (textLength(values[key]) > max) errors[key] = `Use at most ${max} characters.`;
  for (const key of MR_FIELDS) if (key !== 'name' && key !== 'zoneIds' && /\p{C}/u.test(values[key])) errors[key] = 'Control and invisible characters are not permitted.';
  const nameError = masterNameError(values.name, 'MR name', { personal: true });
  if (nameError) errors.name = nameError;
  if (!explicit && (new Set(values.zoneIds).size !== values.zoneIds.length || !values.zoneIds.includes(values.zoneId))) errors.zoneId = 'Select distinct zones and include the primary zone.';
   if (!dialCountry(values.dialCountry)) errors.dialCountry = 'Choose a supported phone country.';
   if (values.phone && normalizePhone(values.phone, values.dialCountry, 'mr') === null) errors.phone = 'Enter a valid phone number for the selected country.';
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errors.email = 'Enter a valid email address.';
  if (values.userId && !USERNAME_PATTERN.test(values.userId)) errors.userId = 'Keep the generated MR number, or use 3–32 characters: lowercase letter first, then lowercase letters, digits, dot, underscore or hyphen.';
  if (values.dateOfJoining) {
    const date = values.dateOfJoining;
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) errors.dateOfJoining = 'Enter a valid joining date.';
    else if (date > istToday()) errors.dateOfJoining = 'Joining date cannot be in the future (India time).';
  }
  if (values.pincode && !/^[1-9][0-9]{5}$/.test(values.pincode)) errors.pincode = 'Enter a 6-digit pincode.';
  if (values.paymentLimit && (!/^\d{1,9}(\.\d{1,2})?$/.test(values.paymentLimit))) errors.paymentLimit = 'Enter an amount from 0 to 999999999.99 with up to 2 decimals.';
  if (values.doctorDaysLimit && (!/^\d{1,4}$/.test(values.doctorDaysLimit) || Number(values.doctorDaysLimit) > 3650)) errors.doctorDaysLimit = 'Enter a whole number from 0 to 3650.';
  if (!['active', 'inactive'].includes(values.status)) errors.status = 'Choose a valid status.';
  for (const key of ['hq', 'zoneId', 'designation_id', 'reportingManagerId', 'reportingStaffId', 'reportingAdminId']) if (values[key] && !UUID_PATTERN.test(values[key])) errors[key] = 'Select a saved server record.';
  if (['reportingManagerId', 'reportingStaffId', 'reportingAdminId'].filter((key) => values[key]).length > 1) errors.reportingManagerId = 'Choose one reporting parent only.';
  if (creating && (password || confirm)) {
    const length = Array.from(password).length;
    if (length < 8 || length > 128) errors.password = 'Use 8 to 128 characters, or leave both fields blank to generate one.';
    if (!confirm) errors.confirmPassword = 'Confirm the password, or clear both fields for server generation.';
    else if (password !== confirm) errors.confirmPassword = 'Passwords do not match.';
  }
  return errors;
}

export function payloadFromValues(values, unchangedMR = null) {
  const trimmed = normalizedValues(values);
  return {
    ...trimmed,
    phone: trimmed.phone ? normalizePhone(trimmed.phone, trimmed.dialCountry, 'mr') : '',
    email: trimmed.email,
    reportingManagerId: trimmed.reportingManagerId || null,
    reportingStaffId: trimmed.reportingStaffId || null,
    reportingAdminId: trimmed.reportingAdminId || null,
    paymentLimit: trimmed.paymentLimit === '' ? '0.00' : /^\d{1,9}(?:\.\d{1,2})?$/.test(trimmed.paymentLimit) ? roundRate(trimmed.paymentLimit) : trimmed.paymentLimit,
    doctorDaysLimit: trimmed.doctorDaysLimit === '' ? 0 : Number(trimmed.doctorDaysLimit),
    ...(trimmed.coverageScope === null
      // Legacy: preserve scope=null and every saved zone; never collapse.
      ? { coverageScope: null, hqIds: trimmed.hqIds, areaIds: trimmed.areaIds, hq: trimmed.hq || null }
      : { coverageScope: coverageScopeOf(trimmed), zoneIds: [trimmed.zoneId], hqIds: trimmed.hqIds, areaIds: trimmed.areaIds, hq: trimmed.hqIds[0] || null }),
    // Preserve the exact historical shape rather than deriving a single HQ or
    // scope from saved arrays during an unrelated form edit.
    ...(unchangedMR ? { ...savedMRTerritory(unchangedMR), hq: unchangedMR.hq || null } : {}),
  };
}

function normalizedValues(values) {
  const normalized = Object.fromEntries(MR_FIELDS.map((key) => [key, key === 'zoneIds'
    ? [...(values.zoneIds || (values.zoneId ? [values.zoneId] : []))] : String(values[key] ?? '').trim()]));
  normalized.userId = /^MR-\d{3,}$/i.test(normalized.userId) ? normalized.userId.toUpperCase() : normalized.userId.toLowerCase();
  normalized.name = normalizeMasterName(normalized.name);
  normalized.email = normalized.email.toLowerCase();
  normalized.dialCountry = String(values.dialCountry || 'IN');
  normalized.coverageScope = values.coverageScope === undefined ? null : values.coverageScope;
  normalized.hqIds = [...(values.hqIds || [])];
  normalized.areaIds = [...(values.areaIds || [])];
  return normalized;
}
