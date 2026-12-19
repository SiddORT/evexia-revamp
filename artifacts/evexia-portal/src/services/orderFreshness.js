import { useEffect, useRef } from 'react';
import { getSession, purchaseOrderRequest, reportingIdentityGuard } from '../auth/adminSession.js';
import { normalizeQuantity } from './quantities.js';

const EVENT = 'evexia:saved-order-change';
const CHANNEL = 'evexia-order-refresh';
let confirmEligibility = null;
// Body objects are retained by existing uncertain-outcome editors. Once sent,
// retries must go straight to server idempotent replay, not a new eligibility
// decision that could hide a successful placement. Confirmed payloads remain
// memory-only and are released with their editor/request body; never persisted.
const attempted = new WeakMap();
const IMM_SAVE_WARNING = 'The entered MRP and Extract/Dilution quantities will be saved and may differ from current standards. Review the values below before continuing. Saving does not consume stock; stock is consumed only on explicit approval.';

// No-quote saves retain existing values, including historical pricing bases.
// This is display-only; it must never fill defaults or modify the frozen request.
function retainedImmunotherapyValues(body) {
  const amount = (value) => value == null || value === '' ? 'Not recorded' : `₹${value}`;
  if (body.pricingBasis !== 'suborder_mrp_v1') {
    return body.groups.map((group, index) => [
      `Saved group ${index + 1}${body.pricingBasis === 'allergen_rates' ? '' : ` — MRP: ${amount(group.mrp)}`}`,
      ...group.items.map((item) => `Allergen ${item.allergenId}${body.pricingBasis === 'allergen_rates' ? ` — rate: ${amount(item.rate)}` : ''}`),
    ].join('\n')).join('\n\n') + '\n\nHistorical Extract/Dilution quantities remain unchanged; this save does not submit replacement quantities.';
  }
  const quantity = (value) => {
    if (value == null || value === '') return 'Not recorded';
    const [whole, fraction] = value.split('.');
    return `${normalizeQuantity((whole.replace(/^0+/, '') || '0') + (fraction == null ? '' : `.${fraction}`), { maximum: '999999.999999' })} ml`;
  };
  return body.groups.map((group, index) => [
    `SUB ${index + 1} — MRP: ${amount(group.mrp)}`,
    ...group.items.map((item) => `Allergen ${item.allergenId}: Extract ${quantity(item.extract)}; Dilution ${quantity(item.dilution)}.`),
  ].join('\n')).join('\n\n');
}

export function registerEligibilityConfirmation(confirm) {
  confirmEligibility = confirm;
  return () => { if (confirmEligibility === confirm) confirmEligibility = null; };
}

function eligibilityError(message, code = 'mr_eligibility_cancelled') {
  const error = new Error(message);
  error.status = 409;
  error.code = code;
  error.ambiguous = false; // This preview has not dispatched an order write.
  return error;
}

async function beforePlacement(path, options, resource) {
  const body = options?.body;
  if (body && attempted.has(body)) return { ...options, body: attempted.get(body) };
  if (!body || typeof body !== 'object'
      || (getSession().user?.identity_kind !== 'mr' && resource !== 'immunotherapy-orders')
      || !['immunotherapy-orders', 'kits-orders', 'spt-orders', 'lupin-orders'].includes(resource)
      || !(path === '' || /^\/[0-9a-f-]{36}\/(?:edit|resubmit)$/i.test(path))) return options;
  const guard = reportingIdentityGuard();
  const serialized = JSON.stringify(body);
  const frozen = JSON.parse(serialized);
  const isMr = getSession().user?.identity_kind === 'mr';
  const match = /^\/([0-9a-f-]{36})\/(edit|resubmit)$/i.exec(path);
  const immunotherapySave = resource === 'immunotherapy-orders' && match?.[2] !== 'resubmit';
  const saveAction = match ? 'Confirm & save changes' : 'Confirm & place order';
  const preview = await purchaseOrderRequest('/eligibility', {
    body: { orderId: match?.[1] || null, resubmit: match?.[2] === 'resubmit', values: frozen },
    signal: options.signal,
  }, resource);
  guard();
  if (typeof preview?.eligible !== 'boolean' || !Array.isArray(preview.reasons) || !Array.isArray(preview.stockAdvice)) {
    throw eligibilityError('Eligibility could not be confirmed. Your draft and uploads remain here.', 'mr_eligibility_unavailable');
  }
  if (immunotherapySave && isMr) {
    if (!preview.replay) {
      if (!confirmEligibility) throw eligibilityError('Order confirmation is unavailable. Keep this draft open and retry.');
      const warnings = preview.stockAdvice.filter((advice) => advice.state !== 'healthy');
      const accepted = await confirmEligibility(
        preview.eligible
          ? 'Confirm your Immunotherapy order details before submitting for Admin review.'
          : 'This order cannot be placed right now. Review the eligibility restrictions below.',
        {
          title: match ? 'Confirm Immunotherapy changes' : 'Confirm Immunotherapy order',
          actionLabel: saveAction,
          cancelLabel: 'Return to order', destructive: false,
          actionDisabled: !preview.eligible,
          financialReview: {
            mrOnly: true,
            savingExisting: Boolean(match),
            reasons: [...new Set(preview.reasons.map((reason) => reason.message))],
            stockAdvice: [...new Set(warnings.map((advice) => `${advice.name}: ${advice.message}`))],
          },
        },
      );
      if (!preview.eligible) throw eligibilityError(preview.reasons.map((reason) => reason.message).join(' '), preview.reasons[0]?.code);
      if (!accepted) throw eligibilityError('Save cancelled. Your order details and verified uploads remain available.');
      if (preview.quoteToken) frozen.quoteToken = preview.quoteToken;
    }
    guard();
    if (JSON.stringify(body) !== serialized) throw eligibilityError('Order details changed during eligibility review. Review this draft again.');
    options.signal?.throwIfAborted();
    return { ...options, body: frozen };
  }
  if (preview.priceQuote) {
    if (!confirmEligibility || !preview.quoteToken) throw eligibilityError('Financial confirmation is unavailable. Keep this draft open and retry.');
    const amount = (value) => value == null ? 'Unavailable' : `₹${value}`;
    const days = preview.doctorDaysLimit == null ? 'Unavailable'
      : `${preview.doctorDaysLimit} days${preview.doctorDaysLimit === 0 ? ' (restriction disabled)' : ''}`;
    const total = preview.priceQuote.totalMinor;
    if (!Number.isSafeInteger(total) || total < 0) throw eligibilityError('The quoted total is unreadable. Your draft is preserved.');
    const orderAmount = `${Math.floor(total / 100)}.${String(total % 100).padStart(2, '0')}`;
    let totalSuborderMrps = null;
    if (['category_count_total_mrp_v1', 'configured_combination_mrp_v1'].includes(preview.priceQuote.policy)) {
      const groups = preview.priceQuote.groups;
      if (!Array.isArray(groups) || !groups.length || groups.some((g) =>
        typeof g?.amount !== 'string' || !/^(?:0|[1-9][0-9]{0,11})\.[0-9]{2}$/.test(g.amount))
        || groups.reduce((sum, g) => sum + BigInt(g.amount.replace('.', '')), 0n) !== BigInt(total)) {
        throw eligibilityError('The Total Suborder MRP headers do not match the quoted total. Your draft is preserved.');
      }
      totalSuborderMrps = groups.map((g) => `₹${g.amount}`).join(' + ');
    }
    const warnings = preview.stockAdvice.filter((advice) => advice.state !== 'healthy');
    const accepted = await confirmEligibility('Review the order total, suborder quantities, and account limits before confirming.', {
      title: 'Immunotherapy financial confirmation',
      actionLabel: body.refreshQuote ? 'Confirm refreshed quote' : saveAction,
      cancelLabel: 'Return to order', destructive: false,
      actionDisabled: !preview.eligible,
      financialReview: {
        saveWarning: body.refreshQuote
          ? 'Review the replacement MRP and Extract/Dilution quantities below before saving this refreshed quote. Stock is consumed only on explicit approval.'
          : IMM_SAVE_WARNING,
        savingExisting: Boolean(match),
        orderDate: preview.priceQuote.orderDate ?? 'Unavailable',
        totalSuborderMrps,
        doctorPending: amount(preview.doctorPendingBalance),
        doctorDaysLimit: days,
        oldestAge: preview.oldestDoctorUnpaidAgeDays == null
          ? 'Unavailable — no relevant unpaid order established' : `${preview.oldestDoctorUnpaidAgeDays} days`,
        oldestDate: preview.oldestDoctorUnpaidDate ?? 'Unavailable — no relevant unpaid order established',
        outstanding: amount(preview.outstanding),
        orderAmount: `₹${orderAmount}`,
        resultingExposure: amount(preview.resultingOutstanding),
        paymentLimit: `${amount(preview.paymentLimit)}${preview.paymentLimit === '0.00' ? ' (restriction disabled)' : ''}`,
        reasons: [...new Set(preview.reasons.map((reason) => reason.message))],
        stockAdvice: [...new Set(warnings.map((advice) => `${advice.name}: ${advice.message}`))],
        refreshQuote: Boolean(body.refreshQuote),
        effectiveGroups: preview.priceQuote.groups.map((g, index) => ({
          amount: g.amount, standardAmount: g.standardAmount ?? g.tariff?.totalMrp ?? null,
          items: preview.priceQuote.basis.groups[index].map((i) => ({
            name: g.components.find((c) => c.materialId === i.allergenId)?.name || 'Allergen',
            extract: i.extract, dilution: i.dilution,
          })),
        })),
      },
    });
    if (!preview.eligible) throw eligibilityError(preview.reasons.map((reason) => reason.message).join(' '), preview.reasons[0]?.code);
    if (!accepted) throw eligibilityError('Save cancelled. Your order details and verified uploads remain available.');
    frozen.quoteToken = preview.quoteToken;
  } else if (!preview.eligible) {
    throw eligibilityError(preview.reasons.map((reason) => reason.message).join(' '), preview.reasons[0]?.code || 'mr_eligibility_unavailable');
  }
  const warnings = preview.stockAdvice.filter((advice) => advice.state !== 'healthy');
  if (immunotherapySave && !preview.priceQuote && !preview.replay) {
    if (!confirmEligibility) throw eligibilityError('Save confirmation is unavailable. Keep this draft open and retry.');
    const accepted = await confirmEligibility(
      `${IMM_SAVE_WARNING}\n\n${retainedImmunotherapyValues(frozen)}${warnings.length ? `\n\nStock advice (advisory only):\n${warnings.map((advice) => `${advice.name}: ${advice.message}`).join('\n')}` : ''}`,
      { title: 'Review Immunotherapy values before saving', actionLabel: saveAction, cancelLabel: 'Return to order', destructive: false, preserveLines: true },
    );
    if (!accepted) throw eligibilityError('Save cancelled. Your order details and verified uploads remain available.');
  } else if (warnings.length && !preview.priceQuote) {
    if (!confirmEligibility) throw eligibilityError('Stock advice is available, but confirmation is not ready. Keep this draft open and retry.');
    const accepted = await confirmEligibility(
      `${warnings.map((advice) => `${advice.name}: ${advice.message}`).join('\n\n')}\n\nThese are advisory warnings, not placement restrictions. Continue placing this unchanged order?`,
      { title: 'Allergen stock advice', actionLabel: 'Continue placing order', cancelLabel: 'Return to order', destructive: false, preserveLines: true },
    );
    if (!accepted) throw eligibilityError('Placement cancelled. Your order details and verified uploads remain available.');
  }
  guard();
  if (JSON.stringify(body) !== serialized) throw eligibilityError('Order details changed during eligibility review. Review this draft again.');
  options.signal?.throwIfAborted();
  return { ...options, body: frozen };
}

// Draft submission uses the same MR eligibility/advisory review before its
// atomic endpoint. Retain attempted-body identity across uncertain retries.
export async function prepareOrderPlacement(path, options, resource) {
  const checked = await beforePlacement(path, options, resource);
  attempted.set(options.body, checked.body);
  return checked;
}

export function announceOrderChange(kind) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: kind }));
  if (typeof window.BroadcastChannel === 'function') {
    const channel = new window.BroadcastChannel(CHANNEL);
    channel.postMessage(kind); // Type only: no identity, reason or order data.
    channel.close();
  }
}

export async function orderRequest(path, options, resource) {
  const checked = await beforePlacement(path, options, resource);
  if (options?.body && typeof options.body === 'object'
      && (path === '' || /\/(?:edit|resubmit)$/.test(path))) attempted.set(options.body, checked.body);
  const result = await purchaseOrderRequest(path, checked, resource);
  if (options?.body !== undefined && (path === '' || /\/(?:edit|business-parking|approve|reject|resubmit|irn|irn\/correct)$/.test(path))) {
    try { announceOrderChange(resource); }
    catch { console.warn('Live order refresh is unavailable in this browser. Use Refresh saved orders; visible lists also refresh periodically.'); }
  }
  return result;
}

// Lists own authoritative aggregates and restart cursor traversal on refresh.
// No editor subscribes: background refresh must never replace unsaved values.
export function useOrderListFreshness(kind, refresh) {
  const current = useRef(refresh);
  current.current = refresh;
  useEffect(() => {
    const update = () => { if (document.visibilityState === 'visible') current.current(); };
    const local = (event) => { if (event.detail === `${kind}-orders`) update(); };
    const channel = typeof window.BroadcastChannel === 'function' ? new window.BroadcastChannel(CHANNEL) : null;
    if (channel) channel.onmessage = (event) => { if (event.data === `${kind}-orders`) update(); };
    window.addEventListener(EVENT, local);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    const timer = window.setInterval(update, 45000);
    return () => {
      channel?.close(); window.clearInterval(timer);
      window.removeEventListener(EVENT, local); window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [kind]);
}
