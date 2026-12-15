import { vendorRequest } from '../auth/adminSession.js';
import { downloadServerBlob } from './downloads.js';

const FILTER_KEYS = new Set(['status', 'state', 'city']);
const clean = (params = {}) => Object.fromEntries(
  Object.entries(params).filter(([key, value]) => value !== undefined && value !== null && value !== '' && !(FILTER_KEYS.has(key) && value === 'all')),
);
export const listVendors = (params, signal) => vendorRequest('', { params: clean(params), signal });
export async function vendorFilterChoices(signal) {
  const result = await vendorRequest('/filters', { signal });
  if (!result || !Number.isInteger(result.limit) || result.limit < 1) {
    throw new Error('Vendor filter choices are unavailable. Refresh before continuing.');
  }
  const states = Array.isArray(result.states) ? result.states : [];
  const cities = Array.isArray(result.cities) ? result.cities : [];
  const citiesByState = result.citiesByState && typeof result.citiesByState === 'object' && !Array.isArray(result.citiesByState) ? result.citiesByState : {};
  return { states, cities, citiesByState, limit: result.limit };
}
export const createVendor = (body) => vendorRequest('', { body });
export const getVendor = (id) => vendorRequest(`/${id}`);
export const editVendor = (record, values) => vendorRequest(`/${record.id}/edit`, { body: { ...values, expected_version: record.version } });
export const statusVendor = (record, status) => vendorRequest(`/${record.id}/status`, { body: { status, expected_version: record.version } });
export const deleteVendor = (record) => vendorRequest(`/${record.id}/delete`, { body: { expected_version: record.version } });
export const lookupVendorPIN = (pin, signal, action = 'add') => vendorRequest(`/postal/${pin}`, { signal, params: { action } });
export const reviewVendors = (file) => vendorRequest('/import/review', { file, params: { filename: file.name } });
export const importVendors = (file, digest) => vendorRequest('/import/commit', { file, params: { filename: file.name, digest, confirm: true } });
export const exportVendors = (params, format, signal) => vendorRequest('/export', { params: { ...clean(params), format }, download: true, signal });
export const sampleVendors = (format, signal) => vendorRequest('/sample', { params: { format }, download: true, signal });

export function downloadVendorFile(blob, format, sample = false) {
  downloadServerBlob(blob, `evexia-vendor-${sample ? 'template' : 'master'}.${format}`);
}
