import { staffRequest } from '../auth/adminSession.js';
import { presentExportTable } from './exportDatePresentation.js';
import { dialCountry, normalizePhone } from './phoneCountries.js';
import { businessTextErrors } from './masterValidation.js';

// Retained only as a legacy identifier. This module never reads or mutates it.
export const STAFF_KEY = 'evexia.admin.staff.v1';
// Historical labels only, retained for legacy consumers; never new form choices.
export const STAFF_ROLES = ['Staff', 'Manager', 'Accountant', 'Back End', 'Sub Admin', 'Super Admin'];
export const STAFF_COLUMNS = [
  ['name', 'Name'], ['phone', 'Phone No.'], ['dialCountry', 'Dial Country'], ['employeeCode', 'Employee Code'],
  ['email', 'Email ID'], ['role', 'Role'], ['status', 'Status'], ['designationName', 'Designation'], ['dateOfJoining', 'Date of Joining'],
];
const INPUTS = STAFF_COLUMNS.map(([key]) => key === 'designationName' ? 'designation_id' : key === 'role' ? 'custom_role_id' : key);

// Dedicated no-store transport: do not put decrypted access rows in query caches.
export function loadStaffAccess({ query = '', status = '', login = '', cursor = null, offset = 0, pageSize = 10 }, signal) {
  const filters = {
    ...(status ? { status } : {}),
    ...(login ? { workspace_login_enabled: login === 'enabled' } : {}),
  };
  if (query) return staffRequest('/access-directory/search', { query, cursor, limit: 100, ...filters }, { signal });
  const params = new URLSearchParams({ offset: String(offset), limit: String(pageSize), ...filters });
  return staffRequest(`/access-directory?${params}`, undefined, { signal });
}

export function validateStaff(values, _records = [], _exceptId = null, designations = [], roles = []) {
  const fields = Object.fromEntries(INPUTS.map((key) => [key, typeof values[key] === 'string' ? values[key].trim() : '']));
  const errors = businessTextErrors(values, ['name']);
  for (const key of INPUTS) {
    if (key === 'custom_role_id') continue;
    if (key === 'employeeCode') {
      if (!fields[key] && _exceptId) errors[key] = 'Employee Code is required.';
      if (!fields[key] && !_exceptId) fields[key] = null;
      if ([...(fields[key] || '')].length > 64 || /[\u0000-\u001f\u007f-\u009f]/.test(values[key] ?? '')) errors[key] = 'Employee Code must be at most 64 characters without control characters.';
      continue;
    }
    if (!fields[key]) errors[key] = `${key === 'designation_id' ? 'Designation' : key === 'custom_role_id' ? 'Role' : STAFF_COLUMNS.find(([field]) => key === field)[1]} is required.`;
    if (fields[key].length > (key === 'email' ? 320 : 200)) errors[key] = 'Value is too long.';
  }
  const country = dialCountry(fields.dialCountry);
  const digits = normalizePhone(fields.phone, fields.dialCountry, 'staff');
  if (!country) errors.dialCountry = 'Choose a supported country.';
  if (country && digits === null) errors.phone = 'Enter a valid phone number for the selected country.';
  if (!errors.phone) fields.phone = digits;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) errors.email = 'Enter a valid email address.';
  if (!fields.custom_role_id && _exceptId) {
    fields.custom_role_id = null;
    if (_records.some((record) => record.id === _exceptId && record.role_resolution_required)) {
      errors.custom_role_id = 'Choose a current role, or resolve No role explicitly in Access before editing this record.';
    }
  }
  else if (!UUID.test(fields.custom_role_id) ||
    (!roles.some((role) => role.id === fields.custom_role_id && !role.deleted_at) &&
    !_records.some((record) => record.id === _exceptId && record.custom_role_id === fields.custom_role_id
      && !record.role_resolution_required && record.role_available))) errors.custom_role_id = 'Choose a current saved role.';
  if (!['active', 'inactive'].includes(fields.status)) errors.status = 'Choose a valid status.';
  const day = fields.dateOfJoining;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day)) ||
    new Date(day).toISOString().slice(0, 10) !== day || day < '1900-01-01' || day > new Date().toISOString().slice(0, 10)) errors.dateOfJoining = 'Enter a valid joining date that is not in the future.';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fields.designation_id) ||
    (!designations.some((item) => item.id === fields.designation_id && item.status === 'active' && !item.deleted_at) &&
    !_records.some((record) => record.id === _exceptId && record.designation_id === fields.designation_id))) errors.designation_id = 'Choose an active designation.';
  return { fields, errors };
}

const directoryFilters = (filters = {}) => Object.fromEntries(['status', 'designation_id', 'role']
  .filter((key) => filters[key]).map((key) => [key, filters[key]]));
export const loadStaff = (offset = 0, options = {}) => staffRequest(`?${new URLSearchParams({ limit: 100, offset, ...directoryFilters(options.filters) })}`, undefined, options);
export const searchStaff = (query, cursor = null, options = {}) => staffRequest('/search', { query, cursor, limit: 100, ...directoryFilters(options.filters) }, options);
export const staffDesignationChoices = (cursor = null) => staffRequest(`/filter-designations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
// RemoteSelect's fourth argument is a continuation cursor, never a role policy.
export async function staffRoleChoices(query, offset, signal, _cursor = null, includeRetained = false) {
  if (typeof includeRetained !== 'boolean') throw new Error('Invalid retained-role option.');
  const page = await staffRequest(`/role-choices?${new URLSearchParams({ query, offset, include_retained: includeRetained })}`, undefined, { signal });
  if (!Array.isArray(page?.items) || !Number.isSafeInteger(page.total) || page.total < 0 ||
      page.items.some((item) => typeof item.name !== 'string' || !item.name || [...item.name].length > 100)) {
    throw new Error('Role choices could not be read. Retry before choosing a role.');
  }
  return { items: page.items.map((item) => ({ value: includeRetained ? item.name : item.id, label: item.name, raw: item })), total: page.total };
}
export const getStaff = (id) => staffRequest(`/${id}`);
export const createStaff = (values) => staffRequest('', values);
export const updateStaff = (record, values) => staffRequest(`/${record.id}/edit`, { ...values, expected_version: record.version });
export const setStaffStatus = (record, status) => staffRequest(`/${record.id}/status`, { status, expected_version: record.version });
export const deleteStaff = (record) => staffRequest(`/${record.id}/delete`, { expected_version: record.version });

function csvCell(value) {
  const text = String(value ?? '');
  const protectedText = /^[\s\u0000-\u001f]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${protectedText.replaceAll('"', '""')}"`;
}
export function exportStaffCSV(records, preferences) {
  // Explicit allowlist excludes passwords, hashes, internal User/profile UUIDs and audit references.
  const rows = presentExportTable(STAFF_COLUMNS.map(([, label]) => label),
    records.map((row) => STAFF_COLUMNS.map(([key]) => row[key])), { calendarColumns: [8] }, preferences);
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// Both staff editing and Access persist this same stable permission-bearing ID.
const UUID = /^[0-9a-f-]{36}$/;
export function validateAccess({ customRoleId, loginEnabled }) {
  if (customRoleId !== null && !(typeof customRoleId === 'string' && UUID.test(customRoleId))) return 'Choose a role from the list or select no role.';
  if (typeof loginEnabled !== 'boolean') return 'Choose whether workspace login is enabled.';
  return '';
}
export const accessOf = (record) => ({ customRoleId: record?.custom_role_id ?? null, loginEnabled: record?.workspace_login_enabled === true });
export function setStaffAccess(record, { customRoleId, loginEnabled }) {
  const problem = validateAccess({ customRoleId, loginEnabled });
  if (problem) return Promise.reject(Object.assign(new Error(problem), { code: 'access_invalid' }));
  return staffRequest(`/${record.id}/access`, { custom_role_id: customRoleId, workspace_login_enabled: loginEnabled, expected_version: record.version });
}
