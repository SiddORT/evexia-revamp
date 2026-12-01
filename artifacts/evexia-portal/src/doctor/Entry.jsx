import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Link } from 'wouter';
import BrandMark from '../components/BrandMark.jsx';
import { loginDoctor } from '../auth/adminSession.js';
import { roleConfig } from '../config/roles.js';

export function Login({ go, message = '' }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (!email.trim() || !password) { setError('Enter your saved Doctor email and password.'); return; }
    setBusy(true); setError('');
    try {
      await loginDoctor(email.trim(), password);
      go('/doctor/home');
    } catch (cause) { setError(cause.message); }
    finally { setPassword(''); setBusy(false); }
  }
  return <main className="dr-entry dr-entry--photo">
    <div className="dr-entry__photo" aria-hidden="true">
      <img
        src={`${import.meta.env.BASE_URL}${roleConfig.doctor.loginImage.replace(/^\//, '')}`}
        alt=""
        style={{ objectPosition: roleConfig.doctor.loginImagePosition }}
      />
    </div>
    <section className="dr-entry__panel">
      <BrandMark /><h1>Doctor sign in</h1>
      <p>Use the email saved in Doctor Master after accepting your administrator’s invitation.</p>
      <form className="dr-form" onSubmit={submit} aria-busy={busy}>
        <div className="dr-entry__field">
          <label htmlFor="dr-email">Email</label>
          <input id="dr-email" type="email" autoComplete="username" required maxLength={320}
            value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} />
        </div>
        <div className="dr-entry__field">
          <label htmlFor="dr-password">Password</label>
          <span className="dr-pass">
            <input id="dr-password" type={show ? 'text' : 'password'} autoComplete="current-password" required maxLength={128}
              value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} />
            <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
              {show ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </span>
        </div>
        {(error || message) && <p role="alert">{error || message}</p>}
        <button type="submit" className="admin-button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p className="dr-fine">There is no public registration or demo entry. Need to set or replace your password? Ask your administrator for a new invitation.</p>
      <Link href="/">Back to portal selection</Link>
    </section>
  </main>;
}
