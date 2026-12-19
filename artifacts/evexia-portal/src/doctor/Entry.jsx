import { useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Link } from 'wouter';
import AuthLayout from '../components/auth/AuthLayout.jsx';
import Field from '../components/auth/Field.jsx';
import { getSession, loginDoctor } from '../auth/adminSession.js';
import { roleConfig } from '../config/roles.js';
import './doctorWorkspace.css';

export function Login({ go, message = '' }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    if (!email.trim() || !password) { setError('Enter your saved Doctor email and password.'); return; }
    submitting.current = true;
    setBusy(true); setError('');
    try {
      await loginDoctor(email.trim(), password, remember);
      if (getSession().status === 'authenticated' && getSession().user?.identity_kind === 'doctor') go('/doctor/home');
    } catch (cause) { setError(cause.message); }
    finally { setPassword(''); setBusy(false); submitting.current = false; }
  }
  return <AuthLayout role={roleConfig.doctor} className="auth-page--doctor"
    intro="Use the email saved in Doctor Master after accepting your administrator’s invitation."
    legal="Invitation-only Doctor access. There is no public registration or demo entry. For first-time setup, ask your administrator for an invitation. For an existing password, use Forgot password. Remember me keeps a bounded session cookie; otherwise it lasts for this browser session.">
      <form className="auth-form auth-form--doctor" onSubmit={submit} aria-busy={busy} data-testid="form-login-doctor">
        <Field id="dr-email" label="Email" type="email" autoComplete="username" required maxLength={320}
          placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} />
        <Field id="dr-password" label="Password" type={show ? 'text' : 'password'} autoComplete="current-password" required maxLength={128}
          placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy}>
          <button className="password-toggle" type="button" disabled={busy} onClick={() => setShow(!show)}
            aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
            {show ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          </button>
        </Field>
        <div className="form-row">
          <label className="remember">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} disabled={busy} data-testid="checkbox-remember" />
            Remember me
          </label>
          <Link href="/forgot-password?portal=doctor" className="forgot-button" data-testid="button-forgot-password">Forgot password?</Link>
        </div>
        {(error || message) && <div className="form-message" role="alert">{error || message}</div>}
        <button type="submit" className="submit-button" disabled={busy} data-testid="button-submit-login">
          {busy ? <span className="submit-button__loading">Checking access</span> : 'Log in'}
        </button>
      </form>
  </AuthLayout>;
}
