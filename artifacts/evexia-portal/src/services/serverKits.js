import { getSession, immunotherapyFileRequest } from '../auth/adminSession.js';
import { downloadServerBlob } from './downloads.js';
import { privateUploadMessage } from '../auth/privateFileErrors.js';
import { orderRequest } from './orderFreshness.js';
import { validGSTDate, validGSTRate } from './serverGSTSettings.js';
import { businessTextError, businessTextErrors } from './masterValidation.js';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function failure(error, stage, mrPresentation) {
  const upload = stage === 'upload';
  const messages = {
    kits_stale: 'Another save changed this order. Your draft is preserved. Open the saved View in a separate tab to compare; this draft will not overwrite the newer version.',
    order_edit_closed: 'Admin approved or closed this order. It can no longer be edited by MR. Your mounted draft is preserved.',
    order_stale: 'The saved order changed. Reopen View before approving; no newer order will be overwritten.',
    order_approval: 'Only a complete submitted pending order can be approved.',
    kits_pricing: 'Enter unit rates for each included item, valid nonnegative amounts, and a percent discount from 0–100 or fixed discount no greater than gross.',
    gst_quote_stale: 'Applicable GST changed. Refresh GST evidence and compare the new preview. Your draft is preserved.',
    gst_confirmation_required: 'The protected Super Admin must compare and confirm the opening Applicable GST policy in Settings before first pricing.',
    gst_unavailable: 'Applicable GST or saved tax evidence is unavailable. No default tax rate has been substituted.',
    kits_relationship: 'Review the current Doctor/MR assignment and any selected Patient’s billing Doctor.',
    mr_order_assignment: 'The order MR must be your signed-in MR. Ask an administrator to review your saved assignment.',
    kits_attachment: 'An attachment is no longer eligible. Ask the operator to review its private upload state.',
    kits_retry: 'Keep this draft unchanged. Ask the operator to review the original submission before starting another order.',
  };
  const detail = upload ? privateUploadMessage(error?.code, error?.status)
    : /^mr_(?:payment_limit|doctor_days_limit|eligibility_)/.test(error?.code || '') ? error.message
    : (Object.hasOwn(messages, error?.code) ? messages[error.code] : '')
    || (error?.status === 401 ? 'Check your sign-in before retrying this draft.'
      : error?.status === 403 ? 'Access was denied. Ask an administrator to review your access.'
      : error?.status === 413 ? 'The request exceeds the service limit. Review the selected file sizes.'
      : error?.status === 429 ? 'The service is busy. Wait before retrying.'
      : !upload && error?.status === 422 ? 'Check kit product, positive volume and whole quantities, billing Doctor, MR shipping and any selected Patient’s assignment. Patient remains optional.'
      : 'The service could not complete or confirm this step. Check your connection; ask the operator to review the request if it persists.');
  const reference = !mrPresentation && typeof error?.requestId === 'string' && UUID.test(error.requestId)
    ? ` Request reference: ${error.requestId}.` : '';
  const ambiguous = !upload && (Boolean(error?.ambiguous) || error?.code === 'kits_retry');
  const result = new Error(`${upload ? 'Attachment upload failed. The order request was not sent.' : 'Order save failed or could not be confirmed.'} ${detail} ${upload
    ? 'Your values and selected files remain here; previously verified uploads will be reused.'
    : ambiguous ? 'Keep this draft open and use Retry unchanged save; do not start a duplicate order.'
      : 'Your draft and verified uploads remain here.'}${reference}`);
  result.stage = !upload && error?.status === 422 ? 'validation' : stage;
  result.ambiguous = ambiguous;
  result.code = error?.code;
  result.status = error?.status;
  return result;
}

export async function request(path = '', options) {
  // Other Kits reads/transfers keep their existing transport contract.
  if (path !== '' || options?.body === undefined) return orderRequest(path, options, 'kits-orders');
  const mrPresentation = getSession().user?.identity_kind === 'mr';
  try {
    const result = await orderRequest(path, options, 'kits-orders');
    if (!UUID.test(result?.id || '')) {
      // A successful HTTP status alone does not identify the persisted order.
      // Keep the original key/payload when a committed result cannot be read.
      const error = new Error();
      error.ambiguous = true;
      throw error;
    }
    return result;
  } catch (error) { throw failure(error, 'save', mrPresentation); }
}
export async function updateOrder(id, body) {
  const mrPresentation = getSession().user?.identity_kind === 'mr';
  try {
    const result = await orderRequest(`/${id}/edit`, { body }, 'kits-orders');
    if (result?.id !== id || !Number.isSafeInteger(result.version) || result.version < body.expected_version + 1) {
      const error = new Error(); error.ambiguous = true; throw error;
    }
    return result;
  } catch (error) { throw failure(error, 'save', mrPresentation); }
}
export async function loadKitsGST(recordId, signal) {
  const evidence = await request('/gst-evidence', { params: recordId ? { record_id: recordId } : {}, signal });
  if (!evidence || !validGSTRate(evidence.rate) || !validGSTDate(evidence.applicable_from)
      || !validGSTDate(evidence.order_date) || evidence.applicable_from > evidence.order_date
      || !Number.isSafeInteger(evidence.policy_revision) || evidence.policy_revision < 0) {
    throw new Error('Applicable GST evidence could not be confirmed. No default rate is assumed.');
  }
  return evidence;
}
export const KIT_PRODUCTS = Object.freeze(['200', '250', '100', '85', '70', '58', 'Customized']);
export const STATUSES = Object.freeze(['Confirmed', 'In process', 'Shipped', 'Delivered', 'Rejected', 'Returned', 'Cancelled']);
export const PAYMENT_STATUSES = Object.freeze(['Unpaid', 'Paid', 'Part paid', 'Unavailable', 'Pending pricing', 'Free kit']);
// Never fall back to the legacy paymentStatus used by protected saves/imports.
// Ledger label; credit-settled orders are never shown as cash Paid.
export function paymentStatusLabel(order) {
  if (order?.freeKit?.classification === 'Free kit') return 'Free kit';
  const status = order?.ledgerPaymentStatus;
  if (!PAYMENT_STATUSES.includes(status)) return 'Unavailable';
  const raw = order?.ledgerCredited;
  const credited = typeof raw === 'string' && /^(0|[1-9]\d{0,13})\.\d{2}$/.test(raw) && raw !== '0.00' && !/^0\.00$/.test(raw);
  if (!credited) return status;
  if (status === 'Paid') return 'Settled';
  if (status === 'Part paid') {
    const paid = order?.ledgerPaid;
    if (typeof paid !== 'string' || !/^\d+\.\d{2}$/.test(paid)) return 'Part settled';
    return paid === '0.00' ? 'Part credited' : 'Part paid + credit';
  }
  return status;
}
export function validateAttachments(files, existing = []) {
  if (files.length + existing.length > 10) return 'Select at most ten files.';
  const allowed = { 'application/pdf': ['pdf'], 'image/jpeg': ['jpg', 'jpeg'], 'image/png': ['png'], 'image/webp': ['webp'] };
  for (const f of files) {
    if (!allowed[f.type]?.includes(f.name.split('.').at(-1).toLowerCase())) return 'Choose matching PDF, JPEG, PNG or WebP files.';
    if (!f.size || f.size > 10485760) return 'Each file must be nonempty and at most 10 MB.';
  }
  return '';
}
export const fileSize = (n) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
// Explicitly authored fields only. Saved people and typed references are not revalidated.
export function kitsBusinessErrors(v) {
  const errors = businessTextErrors(v, ['remarks']);
  const other = v.other || {};
  const nameError = businessTextError(other.name);
  if (nameError) errors['other-name'] = nameError;
  for (const key of ['line1', 'line2', 'landmark', 'country', 'state', 'city']) {
    const error = businessTextError(other.address?.[key]);
    if (error) errors[`other-${key}`] = error;
  }
  return errors;
}
export const addressText = (a) => a ? [a.line1, a.line2, a.landmark, a.city, a.state, a.pincode, a.country].filter(Boolean).join(', ') : '';
export function productSummary(v) {
  const parts = [], kit = v.kit || {};
  if (kit.product) parts.push(`Stallergo Skin Prick Kit: ${kit.product === 'Customized' ? `Customized (${kit.custom})` : kit.product}, ${kit.volume} ml × ${kit.quantity}`);
  for (const [key, label] of [['lancets', 'Lancets'], ['applicators', 'Applicators'], ['tray', 'Tray']]) if (v[key]) parts.push(`${label}: ${v[key]}`);
  return parts.join('; ');
}
export const blankOrder = () => ({
  orderFor: 'doctor', doctorId: '', mrId: '', patientId: '',
  kit: { product: '', custom: '', volume: '', quantity: '' },
  lancets: '', applicators: '', tray: '', shipping: 'doctor', remarks: '',
  other: { name: '', phone: '', address: { line1: '', line2: '', landmark: '', country: '', state: '', city: '', pincode: '' } },
  status: 'Confirmed', paymentStatus: 'Unpaid', attachments: [],
});
export const orderInput = (v) => ({
  orderFor: v.orderFor, doctorId: v.doctorId, mrId: v.mrId || null, patientId: v.patientId || null,
  kit: { product: v.kit.product, custom: v.kit.product === 'Customized' ? v.kit.custom : '', volume: v.kit.volume, quantity: v.kit.quantity },
  lancets: v.lancets, applicators: v.applicators, tray: v.tray, shipping: v.shipping,
  other: v.other, remarks: v.remarks, status: v.status || 'Confirmed', paymentStatus: v.paymentStatus || 'Unpaid',
  attachmentIds: (v.attachments || []).map((f) => f.id),
});
export async function uploadAttachment(file) {
  const mrPresentation = getSession().user?.identity_kind === 'mr';
  let result;
  try {
    result = await immunotherapyFileRequest('', { file, kits: true });
  } catch (error) { throw failure(error, 'upload', mrPresentation); }
  if (!UUID.test(result?.id || '') || result.state !== 'verified' || result.scanner_status !== 'clean'
      || result.size !== file.size || result.content_type !== file.type) {
    const error = new Error('Attachment verification was not confirmed. The order request was not sent. Your values and files remain here. Ask the operator to check scanning and the upload response before retrying.');
    error.stage = 'upload';
    throw error;
  }
  return { id: result.id, name: file.name, size: result.size, type: result.content_type, state: result.state };
}
export async function downloadAttachment(file, signal) {
  const blob = await immunotherapyFileRequest(`/${file.id}/download`, { download: true, kits: true, signal });
  signal?.throwIfAborted();
  downloadServerBlob(blob, file.name);
}
export async function attachmentBlob(file, signal) {
  if (file.restricted || file.state !== 'verified') throw new Error('This attachment is restricted or is not verified.');
  const blob = await immunotherapyFileRequest(`/${file.id}/download`, { download: true, kits: true, signal });
  signal?.throwIfAborted();
  if (!blob.size) throw new Error('The attachment is empty.');
  if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(blob.type)) {
    const error = new Error('This attachment type cannot be previewed. Use Download instead.');
    error.code = 'unsupported_file_type';
    throw error;
  }
  return blob;
}
