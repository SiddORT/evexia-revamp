// Anonymous, token-scoped consent transport. Deliberately independent of the
// portal session: no bearer, no cookies, no host lookup, no storage, no replay.
import { validConsentReply } from './spotlightResponse.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ConsentError extends Error {
  constructor(message, status = 0, extra = {}) { super(message); this.status = status; Object.assign(this, extra); }
}

const SAFE = {
  spotlight_link: 'This link is not valid, has expired or was replaced by a newer request. Use the most recent email from your Doctor, or ask them for a new link.',
  spotlight_consent_conflict: 'These choices do not match an earlier attempt. Refresh the page to see what is already saved.',
  spotlight_consent_consumed: 'An answer is already recorded for this testimonial. Saved answers cannot be changed here. Refresh to see them.',
  spotlight_rate: 'Too many attempts. Wait a few minutes and try again.',
  consent_token_expired: 'This link has expired. Ask your Doctor to send a new request if you still wish to respond.',
  consent_token_invalid: 'This link is not valid. Open the most recent email from your Doctor, or ask them for a new link.',
  consent_token_consumed: 'Every testimonial in this request has already been answered. No further choices are needed.',
  consent_token_superseded: 'A newer request replaced this link. Use the most recent email from your Doctor.',
  consent_decision_conflict: 'A different answer was already recorded for this request. Saved answers cannot be changed here.',
  consent_rate_limited: 'Too many attempts. Wait a few minutes and try again.',
};

export async function consentRequest(path, body, { signal, image = false } = {}) {
  if (!['/review', '/image', '/decisions'].includes(path) || !body || typeof body !== 'object' || typeof body.token !== 'string'
      || !body.token || body.token.length > 512 || (path === '/image') !== image) throw new ConsentError('Unsupported consent request.');
  if (path === '/decisions' && (!UUID.test(body.requestId) || !Array.isArray(body.choices) || !body.choices.length || body.choices.length > 25
      || body.choices.some((c) => !UUID.test(c?.testimonialId) || !['Approved', 'Declined'].includes(c?.decision)))) {
    throw new ConsentError('Choose Approve or Decline for at least one testimonial.');
  }
  const deciding = path === '/decisions';
  let response, data;
  try {
    response = await fetch(`/api/v1/spotlight-consent${path}`, {
      method: 'POST', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
    });
    data = response.ok && image ? await response.blob() : await response.json().catch(() => null);
  } catch (cause) {
    if (signal?.aborted) throw cause;
    throw new ConsentError(deciding
      ? 'We could not confirm whether your answer was saved. Use "Send again" to retry the exact same answer; it will not be recorded twice.'
      : 'This page could not reach the server. Check your connection and try again.', 0, { ambiguous: deciding });
  }
  if (!response.ok) {
    const code = data?.error?.code;
    if (deciding && (response.status >= 500 || response.status === 408)) {
      throw new ConsentError('We could not confirm whether your answer was saved. Retry the exact same answer; it will not be recorded twice.', response.status, { ambiguous: true });
    }
    const message = SAFE[code] || (typeof data?.error?.message === 'string' && response.status < 500 ? data.error.message.slice(0, 240)
      : response.status === 404 || response.status === 410 ? SAFE.consent_token_invalid
        : 'The service is unavailable right now. Please try again later.');
    throw new ConsentError(message, response.status, { code });
  }
  if (image) {
    if (!data?.size || data.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(data.type)) throw new ConsentError('A photo could not be shown.');
    return data;
  }
  if (!validConsentReply(path, data, body)) {
    throw new ConsentError(deciding ? 'We could not confirm the saved answer. Retry the exact same answer; it will not be recorded twice.'
      : 'The reply could not be read. Please try again.', 0, { ambiguous: deciding });
  }
  return data;
}
