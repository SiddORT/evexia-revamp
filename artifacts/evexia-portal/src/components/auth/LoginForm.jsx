import { useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import Field from './Field.jsx';
import '../../recovery.css';
import { useLocation } from 'wouter';
import { getSession, loginAdmin, loginMr, logoutAdmin, safeAdminReturn } from '../../auth/adminSession.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { sessionEndedNotice } from '../../auth/sessionPresentation.js';
import '../../auth/sessionRecovery.css';

export default function LoginForm({ role }) {
  const [, navigate] = useLocation();
  const session = useAdminSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const submitting = useRef(false);
  const endedNotice = role.short !== 'DOCTOR' && session.notice ? sessionEndedNotice(session) : null;

  function validate() {
    const nextErrors = {};
    if (!email.trim()) nextErrors.email = role.short === 'ADMIN' ? 'Enter your email or Employee Code.' : 'Enter your email or username.';
    if (!password) nextErrors.password = 'Enter your password.';
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting.current) return;
    setMessage('');
    if (!validate()) return;
    submitting.current = true;
    setIsLoading(true);
    if (role.short === 'ADMIN') {
      try {
        await loginAdmin(email.trim(), password, remember);
        if (getSession().status === 'authenticated') {
          navigate(safeAdminReturn(new URLSearchParams(window.location.search).get('returnTo')));
        }
      } catch (error) { setMessage(error.message); }
      finally { setPassword(''); setIsLoading(false); submitting.current = false; }
      return;
    }
    if (role.short === 'MR') {
      try {
        await loginMr(email.trim(), password, remember);
        if (getSession().status === 'authenticated') navigate('/mr/home');
      } catch (error) { setMessage(error.message); }
      finally { setPassword(''); setIsLoading(false); submitting.current = false; }
      return;
    }
    window.setTimeout(() => {
      setIsLoading(false);
      submitting.current = false;
      setMessage('Authentication is not connected in this preview. No credentials were sent.');
    }, 900);
  }

  function handleForgot() {
    if (role.short === 'ADMIN') {
      navigate('/forgot-password?portal=admin');
    } else if (role.short === 'MR') {
      navigate('/forgot-password?portal=mr');
    } else {
      setMessage('This preview portal has no connected account. Contact your EVEXIA administrator.');
    }
  }

  return (
    <form className={`auth-form${role.short === 'ADMIN' ? ' auth-form--admin' : ''}`} onSubmit={handleSubmit} aria-busy={isLoading} noValidate data-testid={`form-login-${role.short.toLowerCase()}`}>
      {endedNotice && !message && <div className="session-ended-notice" role="status" data-testid="status-session-ended">
        <strong>{endedNotice.title}</strong>
        <p>{endedNotice.message}</p>
      </div>}
      <Field
        id="email"
        label={role.short === 'ADMIN' ? 'Email or Employee Code' : 'Email or username'}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        error={errors.email}
        placeholder="you@company.com"
        autoComplete="username"
      />
      <Field
        id="password"
        label="Password"
        type={showPassword ? 'text' : 'password'}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        error={errors.password}
        placeholder="Enter your password"
        autoComplete="current-password"
      >
        <button
          type="button"
          className="password-toggle"
          onClick={() => setShowPassword((visible) => !visible)}
          aria-label={showPassword ? 'Hide password' : 'Show password'}
          data-testid="button-toggle-password"
        >
          {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </button>
      </Field>
      <div className="form-row">
        <label className="remember">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
            data-testid="checkbox-remember"
          />
          Remember me
        </label>
        <button type="button" className="forgot-button" onClick={handleForgot} data-testid="button-forgot-password">
          Forgot password?
        </button>
      </div>
      {(message || (!endedNotice && role.short !== 'DOCTOR' && session.message)) && <div className="form-message" role={message ? 'alert' : 'status'} data-testid="status-auth-message">{message || session.message}
        {role.short !== 'DOCTOR' && session.message.includes('revocation') && <button type="button" onClick={() => void logoutAdmin()}>Retry Sign Out</button>}
      </div>}
      <button className="submit-button" type="submit" disabled={isLoading} data-testid="button-submit-login">
        {isLoading ? <span className="submit-button__loading">Checking access</span> : 'Log in'}
      </button>
    </form>
  );
}