// Runs before any other app module. Captures the anonymous consent token from
// the URL fragment into memory only and removes it from the address bar and
// history immediately. Never stored, logged or sent anywhere but the consent API.
const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
export const CONSENT_PATH = '/testimonial-consent';
let token = '';
let capturedPath = false;
try {
  const path = window.location.pathname.slice(base.length) || '/';
  if (path === CONSENT_PATH) {
    capturedPath = true;
    const meta = document.createElement('meta');
    meta.name = 'referrer'; meta.content = 'no-referrer';
    document.head.prepend(meta);
    const match = /^#token=([A-Za-z0-9_-]{16,512})$/.exec(window.location.hash || '');
    if (match) token = match[1];
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  }
} catch { token = ''; }

/** One-time hand-off of the in-memory token. */
export function takeConsentToken() { const t = token; token = ''; return t; }
export const isConsentEntry = () => capturedPath;
