import { allergenRequest } from '../auth/adminSession.js';
import { downloadServerBlob } from './downloads.js';
import { catalogueRate } from './rates.js';
import { masterNameError, normalizeMasterName, textLength } from './masterValidation.js';

export const DECIMAL_RE = /^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,6})?$/;
export const listAllergens = (params, signal) => allergenRequest('', { params, signal });
export const createAllergen = (body) => allergenRequest('', { body });
export const getAllergen = (id) => allergenRequest(`/${id}`);
export const setupDilutionMaterial = (values, idempotencyKey) => allergenRequest('/setup-dilution', { body: { ...values, idempotencyKey } });
export const editAllergen = (record, values) => allergenRequest(`/${record.id}/edit`, { body: { ...values, expected_version: record.version } });
export const statusAllergen = (record, status) => allergenRequest(`/${record.id}/status`, { body: { status, expected_version: record.version } });
export const deleteAllergen = (record) => allergenRequest(`/${record.id}/delete`, { body: { expected_version: record.version } });
export const listAllergenReferences = (kind, params, signal) => {
  if (!['categories', 'locations'].includes(kind)) throw new Error('Unsupported reference kind.');
  return allergenRequest(`/references/${kind}`, { params: { limit: 25, offset: 0, include_unusable: false, ...params }, signal });
};
export const reviewAllergens = (file) => allergenRequest('/import/review', { file, params: { filename: file.name } });
export const importAllergens = (file, digest) => allergenRequest('/import/commit', { file, params: { filename: file.name, digest, confirm: true } });
export const exportAllergens = (params, format, signal) => allergenRequest('/export', { params: { ...params, format }, download: true, signal });
export const sampleAllergens = (format, signal) => allergenRequest('/sample', { params: { format }, download: true, signal });
export const downloadAllergenFile = (blob, format, sample = false) => downloadServerBlob(blob, `evexia-allergen-${sample ? 'template' : 'master'}.${format}`);

// Exact decimal compare of plain strings, no Number rounding.
export function compareDecimal(a, b) {
  const [ai, af = ''] = a.split('.'); const [bi, bf = ''] = b.split('.');
  const x = ai.padStart(12, '0') + af.padEnd(6, '0'); const y = bi.padStart(12, '0') + bf.padEnd(6, '0');
  return x < y ? -1 : x > y ? 1 : 0;
}
export function validatePriceBounds(min, max) {
  const errors = {};
  for (const [key, value] of [['min', min], ['max', max]]) {
    if (value) { try { catalogueRate(value); } catch { errors[key] = 'Use a plain decimal with up to 12 integer and 6 source places; rounded maximum 999999999999.99.'; } }
  }
  if (!errors.min && !errors.max && min && max && compareDecimal(catalogueRate(min), catalogueRate(max)) > 0) errors.max = 'Maximum price must not be below minimum price.';
  return errors;
}
export function validateAllergen(v, { dilutionSetup = false, inventoryOnly = false, isNew = false, existing = null } = {}) {
  const e = {};
  const fresh = isNew || !existing;
  const code = String(v.hsn_code ?? '').trim();
  const pairUnchanged = !fresh && code === String(existing.hsn_code ?? '') && String(v.gst).trim() === String(existing.gst ?? '');
  if (code && !/^[0-9]{1,16}$/.test(code)) e.hsn_code = 'HSN code uses 1 to 16 digits only.';
  else if (!code && !(dilutionSetup || inventoryOnly) && !pairUnchanged) e.hsn_code = 'HSN code is required. Select an active mapping matching this GST.';
  const nameError = masterNameError(v.name, 'allergen name');
  if (nameError) e.name = nameError;
  if (!v.category_id) e.category_id = 'Select an allergen category.';
  if (!v.storage_location_id) e.storage_location_id = 'Select a storage location.';
  const price = v.selling_price?.trim() || '';
  if (price) { try { catalogueRate(price); } catch { e.selling_price = 'Use up to 12 integer and 6 source decimal digits; rounded maximum 999999999999.99.'; } }
  const gst = v.gst.trim();
  if (!gst) e.gst = 'GST is required.'; else if (!/^(?:0|[1-9][0-9]{0,2})(?:\.[0-9]{1,6})?$/.test(gst) || compareDecimal(gst, '100') > 0) e.gst = 'GST must be between 0 and 100 with up to 6 decimals.';
  const conc = v.concentration.trim();
  if (!conc) e.concentration = 'Concentration is required.'; else if (textLength(conc) > 200) e.concentration = 'Concentration must be 200 characters or fewer.';
  const remark = String(v.remark ?? '').trim();
  if (remark && textLength(remark) > 500) e.remark = 'Remark must be 500 characters or fewer.';
  const th = v.threshold_limit.trim();
  if (!th && !(dilutionSetup || inventoryOnly) && (fresh || (existing.threshold_limit != null && existing.threshold_limit !== ''))) e.threshold_limit = 'Low stock alert is required.';
  if (th && !DECIMAL_RE.test(th)) e.threshold_limit = 'Enter a plain nonnegative decimal (12 integer, 6 fractional digits max).';
  if (!['active', 'inactive'].includes(v.status)) e.status = 'Select a status.';
  if (typeof v.mix !== 'boolean') e.mix = 'Select Mix or No Mix.';
  if (dilutionSetup) {
    if (price) e.selling_price = 'Leave selling price blank for Dilution setup. Configure actual cutoff rates later in Pricing Rules.';
    if (v.status !== 'active') e.status = 'Select Active for Dilution setup.';
  }
  if ((dilutionSetup || inventoryOnly) && v.mix !== true) e.mix = 'Dilution must remain Mix.';
  return e;
}
export const allergenPayload = (v) => ({ name: normalizeMasterName(v.name), category_id: v.category_id, storage_location_id: v.storage_location_id, ...(v.selling_price === undefined ? {} : { selling_price: v.selling_price?.trim() ? catalogueRate(v.selling_price) : null }), gst: catalogueRate(v.gst, true), concentration: v.concentration.trim(), ...(v.remark === undefined ? {} : { remark: v.remark?.trim() ? v.remark.trim() : null }), threshold_limit: v.threshold_limit.trim() || null, hsn_code: String(v.hsn_code ?? '').trim() || null, status: v.status, mix: v.mix });
