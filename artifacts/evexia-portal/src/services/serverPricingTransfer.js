import { purchaseOrderRequest } from '../auth/adminSession.js';
import { downloadServerBlob } from './downloads.js';
import { MalformedResponseError } from './serverPricingRules.js';
import { hasImportOutcome } from './importOutcome.js';

export const PRICING_TRANSFER_COLUMNS = ['Allergen Category ID', 'Allergen Category Name', 'Dosage',
  'Allergen 1 ID', 'Allergen 1 Name', 'Allergen 2 ID', 'Allergen 2 Name', 'Allergen 3 ID', 'Allergen 3 Name',
  'Total MRP', 'Effective From', 'Status'];
const request = (path, options) => purchaseOrderRequest(`/combinations/${path}`, options, 'pricing-rules');
const malformed = () => { throw new MalformedResponseError('Pricing Rules transfer'); };
export const pricingTransferSample = (format, signal) => request('sample', { params: { format }, download: true, signal });
export const pricingTransferExport = (params, signal) => request('export', { params, download: true, signal });
export const downloadPricingTransfer = (blob, format, sample = false) => downloadServerBlob(blob,
  `evexia-pricing-rules-${sample ? 'template' : 'latest-recorded'}.${format}`);

export async function reviewPricingTransfer(file, signal) {
  const value = await request('import/review', { file, params: { filename: file.name }, signal });
  if (!value || typeof value.valid !== 'boolean' || !/^[a-f0-9]{64}$/.test(value.digest)
    || !Array.isArray(value.rows) || !value.rows.length || value.rows.length > 1000
    || value.rows.some((row, index) => row?.row !== index + 2 || !Array.isArray(row.values) || row.values.length !== 12
      || row.values.some((v) => typeof v !== 'string') || !Array.isArray(row.errors)
      || row.errors.some((v) => typeof v !== 'string'))
    || value.valid !== value.rows.some((row) => row.errors.length === 0)) malformed();
  return value;
}
function outcome(value, key) {
  if (!value || value.requestId !== key || !['imported', 'rejected', 'cancelled'].includes(value.outcome)
    || !Number.isSafeInteger(value.imported) || value.imported < 0 || value.imported > 1000
    || (value.outcome === 'imported' ? !value.imported : value.imported !== 0)
    || typeof value.message !== 'string' || !hasImportOutcome(value, { legacy: true })) malformed();
  return value;
}
export async function commitPricingTransfer(attempt, signal) {
  const value = outcome(await request('import/commit', { file: attempt.file, signal,
    params: { filename: attempt.file.name, digest: attempt.digest, confirm: true, idempotencyKey: attempt.key } }), attempt.key);
  if (value.outcome === 'imported' && value.imported !== attempt.count) malformed();
  return value;
}
export async function recoverPricingTransfer(key, signal) {
  return outcome(await request('import/recover', { body: { idempotencyKey: key }, signal }), key);
}
