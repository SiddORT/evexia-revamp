import { useRef, useState } from 'react';
import { loginAdmin } from './adminSession.js';
import SessionRecoveryCard from './SessionRecoveryCard.jsx';
import { sessionEndedNotice } from './sessionPresentation.js';

// Fresh password authentication only: never recover a revoked bearer through a
// newer shared cookie. AdminBoundary binds retained children to their owner ID.
export default function DraftSignIn({ session }) {
  // Keep the original explanation while an explicit login clears session state.
  const [notice] = useState(() => sessionEndedNotice(session));
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true); setError('');
    try { await loginAdmin(identifier, password, false); }
    catch (cause) { setError(cause.message || 'Sign-in failed. Please try again.'); }
    finally { setPassword(''); setBusy(false); submitting.current = false; }
  }
  return <SessionRecoveryCard title={notice.title} message={notice.message}>
    <form className="session-recovery-form" onSubmit={submit} aria-busy={busy} aria-describedby="retained-work-guidance">
      <div className="session-recovery-field">
        <label htmlFor="draft-signin-identifier">Email, employee code or mobile</label>
        <input id="draft-signin-identifier" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={identifier} disabled={busy} onChange={(event) => setIdentifier(event.target.value)} />
      </div>
      <div className="session-recovery-field">
        <label htmlFor="draft-signin-password">Password</label>
        <input id="draft-signin-password" type="password" autoComplete="current-password" required value={password} disabled={busy} onChange={(event) => setPassword(event.target.value)} />
      </div>
      <div aria-live="assertive" aria-atomic="true">{error && <p className="session-recovery-error">{error}</p>}</div>
      <button className="session-recovery-action" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <span className="session-recovery-status" role="status">{busy ? 'Checking your sign-in and workspace access…' : ''}</span>
    </form>
    <div className="session-recovery-guidance" id="retained-work-guidance">
      <strong>Your workspace is hidden and locked</strong>
      <p>Sign in to the same account to restore this page after access is confirmed. Any unsaved work remains only in this tab.</p>
      <p>Signing in to another account, reloading or leaving this page discards the retained workspace.</p>
    </div>
  </SessionRecoveryCard>;
}
