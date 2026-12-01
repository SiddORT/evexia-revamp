import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, Link } from 'wouter';
import { ChevronDown } from 'lucide-react';
import BrandMark from '../components/BrandMark.jsx';
import { getSession, subscribeSession, verifySession, logoutAdmin, sessionEpoch } from '../auth/adminSession.js';
import { flushActivityBeforeExit, recordPageVisit } from '../activity/activityTracker.js';
import { resetDemo } from './doctorStore.js';
import { useAdminPreferences } from '../components/admin/adminPreferences.js';
import { usePlatformConfirm } from '../components/PlatformConfirmation.jsx';
import { Login } from './Entry.jsx';
import '../admin.css';
import './doctor.css';

function Frame({ prefs, children }) {
  return <div className="admin-shell dr-root dr-access-shell" data-admin-theme={prefs.theme}
    data-admin-appearance={prefs.appearance}>{children}</div>;
}

function Profile({ user, onLogout, busy }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => { if (!ref.current?.contains(event.target)) setOpen(false); };
    const escape = (event) => {
      if (event.key === 'Escape') { setOpen(false); ref.current?.querySelector('button')?.focus(); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  return <div className="admin-profile dr-profile" ref={ref}>
    <button type="button" className="admin-profile__trigger" aria-label="Doctor profile" aria-expanded={open}
      aria-haspopup="true" onClick={() => setOpen(!open)}>
      <span className="admin-profile__name">{user.display_name}</span><ChevronDown size={14} aria-hidden="true" />
    </button>
    {open && <div className="admin-dropdown__menu admin-profile__menu dr-menu">
      <div className="admin-profile__identity"><strong>{user.display_name}</strong><span>{user.doctor_number}</span><span>{user.email}</span></div>
      <button type="button" className="admin-dropdown__item admin-dropdown__item--danger"
        disabled={busy} onClick={onLogout}>{busy ? 'Logging out…' : 'Log out'}</button>
    </div>}
  </div>;
}

export default function DoctorPortal() {
  const [path, navigate] = useLocation();
  const session = useSyncExternalStore(subscribeSession, getSession, getSession);
  const prefs = useAdminPreferences();
  const [busy, setBusy] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const confirm = usePlatformConfirm();
  const epoch = sessionEpoch();
  const authorized = session.status === 'authenticated' && session.user?.identity_kind === 'doctor';
  useEffect(() => { void verifySession(false, 'doctor'); }, [path]);
  // Old fictional clinical/financial modules are deliberately not mounted.
  // Reset their in-memory state at every actor boundary, never migrate it.
  useEffect(() => { resetDemo(); setLogoutError(''); }, [session.user?.id, epoch]);
  useEffect(() => {
    if (authorized) {
      if (path === '/doctor' || path === '/doctor/') navigate('/doctor/home', { replace: true });
      recordPageVisit(path);
    } else if (session.status === 'anonymous' && path !== '/doctor') navigate('/doctor', { replace: true });
  }, [authorized, path, session.status, navigate]);
  async function logout() {
    if (busy || !await confirm('Log out of the Doctor portal? Any unsaved local draft will be discarded.')) return;
    setBusy(true); setLogoutError('');
    try {
      const revoked = await logoutAdmin({ beforeRevoke: flushActivityBeforeExit() });
      if (!revoked) throw new Error('Logout unconfirmed');
      resetDemo(); navigate('/doctor', { replace: true });
    } catch {
      setLogoutError('Local access ended, but server logout could not be confirmed. Retry logout before signing in again.');
    } finally { setBusy(false); }
  }
  if (!authorized) {
    if (['idle', 'checking', 'renewing'].includes(session.status)) return <Frame prefs={prefs}><main className="dr-entry dr-entry--single" role="status">Checking Doctor session…</main></Frame>;
    if (['error', 'renewal-error'].includes(session.status)) return <Frame prefs={prefs}><main className="dr-entry dr-entry--single"><section>
      <p role="alert">{session.message || 'Doctor session could not be verified.'}</p>
      <button type="button" className="admin-button" onClick={() => verifySession(false, 'doctor')}>Retry session check</button>
    </section></main></Frame>;
    // Sign-in shares the MR entry layout, outside the workspace's palette/font shell.
    return <><Login go={navigate} message={session.message} />{logoutError && <section role="alert">
      <p>{logoutError}</p><button type="button" disabled={busy} onClick={logout}>Retry log out</button>
    </section>}</>;
  }
  return <Frame prefs={prefs}>
    <main className="dr-access-main">
      <header className="admin-page-head dr-access-head"><BrandMark /><h1>Doctor portal</h1>
        <Profile user={session.user} onLogout={logout} busy={busy} />
      </header>
      <section className="admin-panel">
        <h2>{path === '/doctor/home' ? `Welcome, ${session.user.display_name}` : 'Service unavailable'}</h2>
        <p>Your Doctor login is active. This page shows your saved Doctor identity only.</p>
        <p>Patients, allergy tests, dosage, orders, payments, MR details, reports and feedback are not live Doctor services.
          Fictional preview records and actions are unavailable here. No clinical or financial records have been linked to this account.</p>
        {path !== '/doctor/home' && <Link href="/doctor/home">Return to Doctor home</Link>}
      </section>
      {logoutError && <p role="alert">{logoutError}</p>}
    </main>
  </Frame>;
}
