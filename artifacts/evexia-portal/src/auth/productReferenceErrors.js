// Only Product member reads use this wording. Never echo server/provider text.
export function productReferenceMessage({ status = 0, code, reason } = {}) {
  const subject = 'Product allergen choices';
  if (status === 403) return `${subject} require Product access from your saved role. Ask an administrator to review access, then Retry. Your draft is preserved.`;
  if (status === 401) return 'Your session needs verification. Sign in if needed, then Retry loading Product allergen choices. Your draft is preserved.';
  if (['inventory_unavailable', 'pr_unavailable', 'quantity_precision_unavailable'].includes(code)) {
    return `${subject} are unavailable because inventory storage or its readiness checks failed. Ask the operator to review service compatibility and encrypted storage, then Retry. Your draft is preserved.`;
  }
  if (status === 429) return `${subject} are temporarily rate limited. Wait before using Retry. Your draft is preserved.`;
  if (status === 422) return `${subject} could not be searched with these filters. Shorten the search and Retry. Your draft is preserved.`;
  if (status === 404 || status === 405) return `${subject} are unavailable on the running API. Ask the operator to check the API version and routing, then Retry. Your draft is preserved.`;
  if (status >= 500) return `${subject} could not be loaded because the service failed. Retry; if this continues, ask the operator to investigate. Your draft is preserved.`;
  if (reason === 'delivery') return `${subject} could not be reached or timed out. Check your connection and Retry. Your draft is preserved.`;
  return `${subject} returned an unreadable response. Retry; no empty catalogue is assumed. Your draft is preserved.`;
}
