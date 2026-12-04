import { privateFileId, privateRequestReference } from './privateFileErrors.js';

// Read-only guidance: never echo storage/SQL/provider messages or change the
// mutation transport's uncertain-outcome and reconciliation rules.
const SAFE_CODES = new Set([
  'inventory_unavailable', 'pr_unavailable', 'quantity_precision_unavailable',
  'inventory_uninitialized', 'inventory_scope', 'expiry_scope', 'pr_scope_limit',
  'authentication_required', 'access_denied', 'invalid_request', 'not_found',
  'service_unavailable', 'internal_error', 'rate_limited', 'request_failed',
  'finished_missing', 'opening_scope',
]);

export function inventoryReadFailure(path, { response, data, reason } = {}) {
  const status = response?.status || 0;
  const code = SAFE_CODES.has(data?.error?.code) ? data.error.code : undefined;
  const requestId = privateFileId(response?.headers.get('X-Request-ID'))
    || privateFileId(data?.error?.request_id);
  const resource = path === '/opening-stock/references/items' ? 'Opening stock item choices'
    : /^\/expiry(?:\/|$)/.test(path) ? 'Expiry and disposal records' : 'Inventory records';
  const message = status === 401
    ? 'Inventory session checked. Retry explicitly after signing in if needed.'
    : status === 403 ? 'Your saved role does not grant access to these inventory records.'
    : code === 'inventory_uninitialized'
      ? 'Inventory receipts need administrator/operator review and controlled initialization before complete records can be shown. Retrying does not initialize receipts.'
    : ['inventory_scope', 'expiry_scope', 'pr_scope_limit', 'opening_scope'].includes(code)
      ? `${resource} exceed the safe read limit. Ask the operator to review the scope; no partial list or totals are shown.`
    : code === 'inventory_unavailable' || code === 'pr_unavailable' || code === 'quantity_precision_unavailable'
      ? `${resource} are unavailable because the inventory database or encrypted storage is not ready. Ask the operator to review service compatibility and storage, then retry loading explicitly.`
    : status >= 500 ? `${resource} could not be loaded because the inventory service failed. Retry or Refresh explicitly; contact the operator if this continues.`
    : status === 429 ? 'Too many inventory requests. Wait before retrying explicitly.'
    : status === 404 ? `${resource} could not be found. Ask the operator to review the running service and routing.`
    : status === 422 ? 'These inventory filters could not be accepted. Review them and retry.'
    : reason === 'delivery' && !response
      ? `${resource} could not be reached or the request timed out. Check your connection and retry explicitly.`
    : `${resource} returned an unreadable or unsuccessful response. Retry or Refresh explicitly; no partial list or totals are shown.`;
  return { message: message + privateRequestReference(requestId), status, code, requestId, ambiguous: false };
}
