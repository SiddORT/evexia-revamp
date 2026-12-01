import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Link } from 'wouter';
import BrandMark from '../components/BrandMark.jsx';
import Field from '../components/auth/Field.jsx';
import { roleConfig } from '../config/roles.js';
import { useAdminPreferences } from '../components/admin/adminPreferences.js';
import { forgetSessionAfterPasswordReset } from '../auth/adminSession.js';
import { getDoctorInvitationContext, recoveryToken, requestRecovery, resetPassword, setInvitedPassword, validateReset } from '../services/passwordRecovery.js';
import '../entryTheme.css';
import '../recovery.css';

function scrubFragment() {
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
}

export default function PasswordRecoveryPage({ reset = false }) {
  const invitation = reset && new URLSearchParams(window.location.search).get('invitation') === '1';
  const { theme: preferredTheme } = useAdminPreferences();
  const theme = invitation ? 'modern' : preferredTheme;
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [token, setToken] = useState(() => reset ? recoveryToken(window.location.hash) : '');
  const generation = useRef(0);
  const [kind, setKind] = useState(() =>
    ['mr', 'doctor'].includes(new URLSearchParams(window.location.search).get('portal'))
      ? new URLSearchParams(window.location.search).get('portal') : 'admin');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [invitationContext, setInvitationContext] = useState(null);
  const doctorInvitation = invitation && kind === 'doctor';
  const isSuperAdminRecovery = !reset && kind === 'admin'
    && identifier.trim().toLowerCase() === 'reena.ai20206@gmail.com';
  useEffect(() => {
    document.title = `${invitation ? 'Set password' : reset ? 'Reset password' : 'Forgot password'} — EVEXIA`;
    function acceptLink(event) {
      if (!reset) return;
      // Strict Mode can re-run this effect after the fragment was scrubbed.
      // Reuse only the in-memory initial token, never a URL email parameter.
      const next = recoveryToken(window.location.hash)
        || (!event && !window.location.hash ? token : '');
      if (!next) {
        if (window.location.hash || event) {
          generation.current += 1;
          setInvitationContext(null);
          setToken(''); setDone(false); setBusy(false); setMessage(''); setFailed(false);
          setPassword(''); setConfirmation('');
          scrubFragment();
        }
        return;
      }
      generation.current += 1;
      const epoch = generation.current;
      setInvitationContext(null);
      setToken(next); setDone(false); setBusy(false); setMessage(''); setFailed(false);
      setPassword(''); setConfirmation('');
      const params = new URLSearchParams(window.location.search);
      const portal = params.get('portal');
      setKind(['mr', 'doctor'].includes(portal) ? portal : 'admin');
      scrubFragment();
      if (params.get('invitation') === '1' && portal === 'doctor') {
        getDoctorInvitationContext(next).then(result => {
          if (epoch === generation.current) {
            setInvitationContext({ epoch, email: result.email });
          }
        }).catch(error => {
          if (epoch === generation.current) {
            setInvitationContext({ epoch, message: error.message });
          }
        });
      }
    }
    acceptLink();
    window.addEventListener('hashchange', acceptLink);
    window.addEventListener('popstate', acceptLink);
    return () => {
      generation.current += 1;
      window.removeEventListener('hashchange', acceptLink);
      window.removeEventListener('popstate', acceptLink);
    };
  }, [reset]);

  async function submit(event) {
    event.preventDefault();
    if (busy || done) return;
    if (isSuperAdminRecovery) { setMessage(''); setFailed(false); return; }
    const error = reset ? validateReset(password, confirmation)
      : !identifier.trim() ? (kind === 'doctor' ? 'Enter your saved Doctor email.' : kind === 'admin' ? 'Enter your saved Email ID.' : 'Enter your email or User ID.') : '';
    if (error) { setMessage(error); setFailed(true); return; }
    // Submission supersedes any outstanding context read. Its own authoritative
    // checks can invalidate an address previously resolved for this invitation.
    const epoch = doctorInvitation ? ++generation.current : generation.current;
    if (doctorInvitation) {
      setInvitationContext(previous => ({
        epoch, ...(previous?.email ? { email: previous.email }
          : { message: 'Email ID is unavailable. Password setup will validate your invitation again.' }),
      }));
    }
    setMessage(''); setFailed(false); setBusy(true);
    try {
      const result = reset ? await (invitation ? setInvitedPassword : resetPassword)(token, password)
        : await requestRecovery(identifier, kind);
      if (epoch !== generation.current) return;
      if (reset) {
        setInvitationContext(null);
        setKind(result.identity_kind);
        forgetSessionAfterPasswordReset();
      }
      setMessage(result.message); setFailed(false); setDone(true);
    } catch (error) {
      if (epoch === generation.current) {
        if (doctorInvitation) {
          setInvitationContext({ epoch, message: 'Email ID is unavailable. Open a valid invitation to view it again.' });
        }
        setMessage(error.message); setFailed(true);
      }
    }
    finally {
      if (epoch === generation.current) { setPassword(''); setConfirmation(''); setBusy(false); }
    }
  }

  const invalidLink = reset && !token;
  const role = roleConfig[['mr', 'doctor'].includes(kind) ? kind : 'admin'];

  return (
    <main className="auth-page app-shell entry-theme recovery-page" data-admin-theme={theme}>
      <img className="recovery-background"
        src={`${import.meta.env.BASE_URL}${role.loginImage.replace(/^\//, '')}`}
        style={{ objectPosition: role.loginImagePosition }}
        alt="" aria-hidden="true" />
      <section className="recovery-card" aria-labelledby="recovery-title">
        <BrandMark />
        <h1 id="recovery-title">{invitation ? 'Set your EVEXIA password' : reset ? 'Reset password' : 'Forgot password'}</h1>
        <p className="auth-form-wrap__intro">
          {reset ? 'Choose a new password. All existing sessions will be signed out.'
            : kind === 'doctor' ? 'Enter your saved Doctor email. First-time password setup still requires your administrator’s invitation.'
              : 'Enter your current account email or User ID. Staff should use their issued User ID.'}
        </p>
        {isSuperAdminRecovery && (
          <p className="admin-recovery-callout" style={{ marginTop: -8, marginBottom: 20 }} data-testid="text-super-admin-recovery">
            Super Admin: Contact the tech team to reset your password.
          </p>
        )}
        {invalidLink ? (
          <div className="recovery-alert" role="alert">
            <strong>Link missing or invalid</strong>
            {invitation ? 'This invitation is missing or invalid. Ask your administrator for a new invitation.' : 'This recovery link is missing or invalid. Request a new link.'}
          </div>
        ) : !done && (
          <form className={`auth-form${invitation ? ' auth-form--admin' : ''}`} onSubmit={submit} noValidate={kind !== 'doctor'} aria-busy={busy} data-testid="form-password-recovery">
            {reset ? <>
              {doctorInvitation && (
                <div className="recovery-invitation-email" aria-live="polite" aria-atomic="true">
                  <span id="invitation-email-label" className="recovery-invitation-email__label">Email ID</span>
                  {invitationContext?.epoch === generation.current && invitationContext.email ? (
                    <p aria-labelledby="invitation-email-label" data-testid="text-invitation-email">{invitationContext.email}</p>
                  ) : (
                    <p className="recovery-invitation-email__status" role="status">
                      {invitationContext?.epoch === generation.current && invitationContext.message
                        ? invitationContext.message : 'Loading invitation email…'}
                    </p>
                  )}
                </div>
              )}
              <input type="text" name="username" autoComplete="username" value="" readOnly hidden />
              <Field id="new-password" type={showNew ? 'text' : 'password'} label="New password" autoComplete="new-password"
                value={password} onChange={event => setPassword(event.target.value)}>
                <button type="button" className="password-toggle" onClick={() => setShowNew(visible => !visible)}
                  aria-label={showNew ? 'Hide new password' : 'Show new password'} aria-pressed={showNew}>
                  {showNew ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                </button>
              </Field>
              <Field id="confirm-password" type={showConfirm ? 'text' : 'password'} label="Confirm new password" autoComplete="new-password"
                value={confirmation} onChange={event => setConfirmation(event.target.value)}>
                <button type="button" className="password-toggle" onClick={() => setShowConfirm(visible => !visible)}
                  aria-label={showConfirm ? 'Hide confirm new password' : 'Show confirm new password'} aria-pressed={showConfirm}>
                  {showConfirm ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                </button>
              </Field>
              <p className="recovery-hint">Use 12 to 128 characters. Longer passphrases are fine.</p>
            </> : <Field id="recovery-identifier" label={kind === 'doctor' ? 'Doctor email' : kind === 'admin' ? 'Email ID' : 'Email or User ID'} autoComplete="username"
              type={kind === 'doctor' ? 'email' : 'text'} required={kind === 'doctor'} maxLength={kind === 'doctor' ? 320 : undefined} disabled={kind === 'doctor' ? busy : undefined}
              value={identifier} onChange={event => setIdentifier(event.target.value)} />}
            <button className="submit-button" disabled={busy} type="submit">
              {busy ? 'Please wait…' : invitation ? 'Set password' : reset ? 'Reset password' : 'Send recovery link'}
            </button>
          </form>
        )}
        {message && (failed ? (
          <div className="recovery-alert" role="alert" data-testid="status-recovery-error">
            <strong>We could not complete that</strong>
            {message}
            {!/^Enter |match|characters|invalid|expired|already|used|no longer/i.test(message) && (
              <> If this looks temporary, wait a few minutes and try again.</>
            )}
          </div>
        ) : (
          <div className="recovery-success" role="status" data-testid="status-recovery-success">
            <strong>{reset ? 'Password updated' : 'Request received'}</strong>
            {message}
          </div>
        ))}
        {done && !reset && (
          <p className="recovery-note">
            Request accepted does not mean delivered. If an eligible account matches, we will attempt to send a link. Check spam, and request a new link if nothing arrives.
          </p>
        )}
        <nav className="recovery-links" aria-label="Recovery navigation">
          {done && !reset && <button className="auth-back recovery-retry" type="button"
            onClick={() => { setDone(false); setMessage(''); }}>Request another link</button>}
          {reset && !invitation && <Link className="auth-back" href={`/forgot-password?portal=${kind}`}>Request a new recovery link</Link>}
          {invitation && <p className="recovery-note">Need another invitation? Ask your administrator to send a new link.</p>}
          <Link className="auth-back" href={kind === 'doctor' ? '/doctor' : kind === 'mr' ? '/mr' : '/admin/login'}>Back to sign in</Link>
        </nav>
      </section>
    </main>
  );
}
