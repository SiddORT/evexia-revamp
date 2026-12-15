import { salesTargetRequest } from '../auth/adminSession.js';
import { downloadServerBlob } from './downloads.js';

const clean = (params = {}) => Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== ''));

export const listSalesTargets = (params, signal) => salesTargetRequest('', { params: clean(params), signal });
export const salesTargetChoices = (params, signal) => salesTargetRequest('/choices', { params: clean(params), signal });
export const getSalesTargetRollupPreview = (params, signal) => salesTargetRequest('/rollup-preview', { params: clean(params), signal });
export const createSalesTarget = (body) => salesTargetRequest('', { body });
export const getSalesTarget = (id, signal) => salesTargetRequest(`/${id}`, { signal });
export const editSalesTarget = (record, values) => salesTargetRequest(`/${record.id}/edit`, { body: { ...values, expected_version: record.version } });
export const statusSalesTarget = (record, status) => salesTargetRequest(`/${record.id}/status`, { body: { status, expected_version: record.version } });
export const deleteSalesTarget = (record) => salesTargetRequest(`/${record.id}/delete`, { body: { expected_version: record.version } });
export const reviewSalesTargets = (file) => salesTargetRequest('/import/review', { file, params: { filename: file.name } });
export const importSalesTargets = (file, digest) => salesTargetRequest('/import/commit', { file, params: { filename: file.name, digest, confirm: true } });
export const exportSalesTargets = (params, format, signal) => salesTargetRequest('/export', { params: { ...clean(params), format }, download: true, signal });
export const sampleSalesTargets = (format, signal) => salesTargetRequest('/sample', { params: { format }, download: true, signal });

export function downloadSalesTargetFile(blob, format, sample = false) {
  downloadServerBlob(blob, `evexia-sales-target-${sample ? 'template' : 'master'}.${format}`);
}

// Quarterly pre-portal history. Keyed by MR + financial start year on the
// server; survives target deletion and is not moved by target edits.
export const getSalesTargetHistory = (id, signal) => salesTargetRequest(`/${id}/history`, { signal });
// Body is sent exactly as given so an uncertain retry reuses the same request_id.
export const saveSalesTargetHistory = (id, body) => salesTargetRequest(`/${id}/history`, { body });
export const SALES_HISTORY_EVENT = 'evexia:sales-history-change';
export function announceSalesHistoryChange() {
  window.dispatchEvent(new CustomEvent(SALES_HISTORY_EVENT));
  if (typeof window.BroadcastChannel === 'function') { const c = new window.BroadcastChannel('evexia-sales-history'); c.postMessage({ type: 'changed' }); c.close(); }
  // Same-tab and cross-tab readers already refresh on the saved-order mechanisms.
  window.dispatchEvent(new CustomEvent('evexia:saved-order-change'));
  if (typeof window.BroadcastChannel === 'function') { const c = new window.BroadcastChannel('evexia-order-refresh'); c.postMessage({ type: 'sales-history' }); c.close(); }
}
