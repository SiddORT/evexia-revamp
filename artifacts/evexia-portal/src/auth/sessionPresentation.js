// Presentation only. These reasons are set by verified session handling, never
// parsed from a URL, response body or human-readable error message.
export function sessionEndedNotice(session) {
  switch (session.notice) {
    case 'expired':
      return { title: 'Session expired', message: 'Your session has expired. Please sign in again to continue.' };
    case 'replaced':
      return { title: 'Session ended', message: session.message };
    case 'denied':
      return { title: 'Access is not available', message: session.message };
    default:
      return { title: 'Sign in again', message: session.message || 'Please sign in again to check your workspace access.' };
  }
}
