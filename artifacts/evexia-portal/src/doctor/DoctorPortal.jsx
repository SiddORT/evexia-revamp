import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, Link } from 'wouter';
import { Activity, BookOpen, CalendarCheck2, CalendarClock, CalendarDays, ChevronDown, Download, LayoutDashboard, Sparkles, LogOut, Settings, User, Users } from 'lucide-react';
import BrandMark from '../components/BrandMark.jsx';
import { getSession, subscribeSession, verifySession, logoutAdmin, sessionEpoch } from '../auth/adminSession.js';
import { flushActivityBeforeExit, recordPageVisit } from '../activity/activityTracker.js';
import { useAdminPreferences } from '../components/admin/adminPreferences.js';
import { usePlatformConfirm } from '../components/PlatformConfirmation.jsx';
import { interceptNavigation } from '../auth/navigationGuard.js';
import { Login } from './Entry.jsx';
import Patients from './Patients.jsx';
import DoctorSettings from './DoctorSettings.jsx';
import DoctorProfile from './DoctorProfile.jsx';
import DoctorBestPractices from './BestPractices.jsx';
import PatientFormPage from './PatientFormPage.jsx';
import AllergyTestDetails from '../components/scheduling/AllergyTestDetails.jsx';
import { allergyDetailRoute } from '../components/scheduling/allergyRoutes.js';
import AllergySchedule from '../components/scheduling/AllergySchedule.jsx';
import PortalBreadcrumbs from '../components/navigation/PortalBreadcrumbs.jsx';
import Testimonials from './spotlight/Testimonials.jsx';
import TestimonialForm from './spotlight/TestimonialForm.jsx';
import SuccessStories from './spotlight/SuccessStories.jsx';
import DownloadLogs from './DownloadLogs.jsx';
import Episodes from './episodes/Episodes.jsx';
import EpisodeList from './episodes/EpisodeList.jsx';
import FollowUps from './followups/FollowUps.jsx';
import MyDay from './myday/MyDay.jsx';
import Dashboard from './dashboard/Dashboard.jsx';
import Patient360 from '../components/patient360/Patient360.jsx';
import TestimonialEditor from './spotlight/TestimonialEditor.jsx';
import './spotlight/spotlight.css';
import '../admin.css';
import '../mr/mrWorkspace.css';
import './doctor.css';
import './doctorWorkspace.css';

const NAV = [['Dashboard', '/doctor/home', LayoutDashboard], ['My Day', '/doctor/my-day', CalendarDays], ['Patient Master', '/doctor/patients', Users], ['Schedule Allergy Test', '/doctor/allergy-tests', CalendarClock], ['Episodes', '/doctor/episodes', Activity], ['Follow-ups', '/doctor/follow-ups', CalendarCheck2], ['Best Practices', '/doctor/best-practices', BookOpen]];
const DETAIL = /^\/doctor\/allergy-tests\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/(?:results(?:\/review)?|insights))?$/i;
const PATIENT_360 = /^\/doctor\/patients\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/360$/i;
const SPOT_T = '/doctor/customer-spotlight/testimonials';
const SPOT_NEW = `${SPOT_T}/new`;
const SPOT_S = '/doctor/customer-spotlight/success-stories';
const SPOT_EDIT = /^\/doctor\/customer-spotlight\/testimonials\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/edit$/i;
const KNOWN = new Set(['/doctor/home', '/doctor/my-day', '/doctor/patients', '/doctor/patients/new', '/doctor/allergy-tests', '/doctor/profile', '/doctor/settings', '/doctor/download-logs', '/doctor/episodes', '/doctor/episodes/new', '/doctor/follow-ups', '/doctor/best-practices', SPOT_T, SPOT_NEW, SPOT_S]);

function SpotlightNav({ clean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const btn = useRef(null);
  const active = clean.startsWith('/doctor/customer-spotlight/');
  useEffect(() => { setOpen(false); }, [clean]);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key); };
  }, [open]);
  return <div className="spot-nav mrw-orders-nav" ref={ref} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <button type="button" ref={btn} className="spot-nav__toggle mrw-nav__orders" aria-expanded={open} aria-controls="drw-spotlight-menu"
      data-active={active || undefined} onClick={() => setOpen(!open)} data-testid="button-nav-customer-spotlight">
      <Sparkles className="mrw-nav__icon" size={20} aria-hidden="true" /><span>Customer Spotlight</span><ChevronDown size={14} aria-hidden="true" />
    </button>
    <div id="drw-spotlight-menu" className="mrw-orders-subnav spot-nav__menu" hidden={!open}>
      <Link href={SPOT_T} aria-current={clean === SPOT_T || clean === SPOT_NEW ? 'page' : undefined} data-testid="link-nav-testimonials">Testimonials</Link>
      <Link href={SPOT_S} aria-current={clean === SPOT_S ? 'page' : undefined} data-testid="link-nav-success-stories">Success Stories</Link>
    </div>
  </div>;
}

function Frame({ prefs, children }) {
  return <div className="admin-shell mrw drw" data-admin-theme={prefs.theme} data-admin-appearance={prefs.appearance}>{children}</div>;
}

function Profile({ user, onLogout, busy, error }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const btn = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    ref.current?.querySelector('[role="menuitem"]')?.focus();
    const outside = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const key = (e) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key); };
  }, [open]);
  function keys(e) {
    const items = [...ref.current.querySelectorAll('[role="menuitem"]:not(:disabled)')];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    const to = { ArrowDown: (i + 1) % items.length, ArrowUp: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault(); items[to].focus();
  }
  return <div className="mrw-profile" ref={ref} onBlur={(e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
  }}>
    <button type="button" ref={btn} className="mrw-avatar" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? 'drw-profile-menu' : undefined}
      aria-label={`Profile menu for ${user.display_name}. Doctor number: ${user.doctor_number}.`}
      onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); } }}
      onClick={() => setOpen(!open)} data-testid="button-profile-menu">
      <User size={20} aria-hidden="true" /><span className="mrw-profile__identity"><strong>{user.display_name}</strong><span>{user.doctor_number}</span></span>
    </button>
    {open && <div id="drw-profile-menu" className="mrw-menu" role="menu" aria-label="Profile" onKeyDown={keys}>
      <div className="mrw-menu__id" data-testid="text-doctor-account"><strong>{user.display_name}</strong><span>{user.doctor_number}</span><br /><span>{user.email}</span></div>
      <Link href="/doctor/profile" role="menuitem" onClick={() => { setOpen(false); btn.current?.focus(); }} data-testid="link-doctor-profile">
        <User size={16} aria-hidden="true" /> Profile</Link>
      <Link href="/doctor/settings" role="menuitem" onClick={() => { setOpen(false); btn.current?.focus(); }} data-testid="link-doctor-settings">
        <Settings size={16} aria-hidden="true" /> Settings</Link>
      <Link href="/doctor/download-logs" role="menuitem" onClick={() => { setOpen(false); btn.current?.focus(); }} data-testid="link-doctor-download-logs">
        <Download size={16} aria-hidden="true" /> Download Logs</Link>
      <button type="button" role="menuitem" disabled={busy} onClick={() => { setOpen(false); btn.current?.focus(); onLogout(); }} data-testid="button-doctor-signout">
        <LogOut size={16} aria-hidden="true" /> {busy ? 'Logging out…' : 'Logout'}</button>
    </div>}
    {error && !open && <p className="drw-menu-error" role="alert">{error}</p>}
  </div>;
}

export default function DoctorPortal() {
  const [path, navigate] = useLocation();
  const session = useSyncExternalStore(subscribeSession, getSession, getSession);
  const prefs = useAdminPreferences();
  const [busy, setBusy] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [patientsRevision, setPatientsRevision] = useState(0);
  const [savedFor, setSavedFor] = useState(null);
  const [testimonialSaved, setTestimonialSaved] = useState(null);
  const [episodeSaved, setEpisodeSaved] = useState(null);
  const confirm = usePlatformConfirm();
  const epoch = sessionEpoch();
  const mainRef = useRef(null);
  const first = useRef(true);
  const authorized = session.status === 'authenticated' && session.user?.identity_kind === 'doctor';
  // Retain mounted drafts during transient verification, but authorize nothing.
  const retainedDoctor = session.user?.identity_kind === 'doctor' && ['renewing', 'renewal-error'].includes(session.status);
  const clean = path.replace(/\/+$/, '') || '/doctor';
  const allergy = allergyDetailRoute(clean);
  useEffect(() => { void verifySession(false, 'doctor'); }, [path]);
  useEffect(() => { setLogoutError(''); }, [session.user?.id, epoch]);
  // The save notice belongs only to this Doctor's immediate return to the list.
  useEffect(() => {
    const owner = `${session.user?.id}/doctor/${session.user?.doctor_id ?? ''}`;
    setTestimonialSaved((current) => clean === SPOT_T && current?.owner === owner ? current : null);
    setEpisodeSaved((current) => clean === '/doctor/episodes' && current?.owner === owner ? current : null);
  }, [clean, session.user?.id, session.user?.doctor_id]);
  useEffect(() => {
    if (authorized) {
      // Root and any unknown/legacy Doctor URL resolve to the Dashboard; no sample pages exist.
      if (!KNOWN.has(clean) && !DETAIL.test(clean) && !SPOT_EDIT.test(clean) && !PATIENT_360.test(clean)) { navigate('/doctor/home', { replace: true }); return; }
      recordPageVisit(path);
    } else if (session.status === 'anonymous' && path !== '/doctor') navigate('/doctor', { replace: true });
  }, [authorized, clean, path, session.status, navigate]);
  useEffect(() => {
    if (!authorized) return;
    if (first.current) { first.current = false; return; }
    mainRef.current?.querySelector('h1')?.focus();
  }, [clean, authorized]);
  async function logout() {
    if (interceptNavigation({ kind: 'run', run: logoutNow })) return;
    return logoutNow();
  }
  async function logoutNow() {
    if (busy || !await confirm('Log out of the Doctor portal? Any unsaved local draft will be discarded.')) return;
    setBusy(true); setLogoutError('');
    try {
      const revoked = await logoutAdmin({ beforeRevoke: flushActivityBeforeExit() });
      if (!revoked) throw new Error('Logout unconfirmed');
      navigate('/doctor', { replace: true });
    } catch {
      setLogoutError('Local access ended, but server logout could not be confirmed. Retry logout before signing in again.');
    } finally { setBusy(false); }
  }
  if (!authorized && !retainedDoctor) {
    if (['idle', 'checking', 'renewing'].includes(session.status)) return <Frame prefs={prefs}><main className="mrw-main" role="status">Checking Doctor session…</main></Frame>;
    if (['error', 'renewal-error'].includes(session.status)) return <Frame prefs={prefs}><main className="mrw-main"><section className="mrw-card">
      <p role="alert">{session.message || 'Doctor session could not be verified.'}</p>
      <button type="button" className="admin-button" onClick={() => verifySession(false, 'doctor')}>Retry session check</button>
    </section></main></Frame>;
    return <><Login go={navigate} message={session.message} />{logoutError && <section role="alert" className="drw-recovery">
      <p>{logoutError}</p><button type="button" disabled={busy} onClick={logout}>{busy ? 'Logging out…' : 'Retry log out'}</button>
    </section>}</>;
  }
  const user = session.user;
  // Spotlight editors key on identity only, so session renewal (epoch) never restarts a mounted draft.
  const spotKey = `${user.id}/doctor/${user.doctor_id ?? ''}`;
  const listKey = `${user.id}/doctor/${user.doctor_id ?? ''}/${epoch}`;
  return <Frame prefs={prefs}>
    {retainedDoctor && <section className="mrw-card" role={session.status === 'renewal-error' ? 'alert' : 'status'}>
      <p>{session.status === 'renewing' ? 'Checking Doctor session… Your draft is kept.' : (session.message || 'Session verification failed. Your draft is kept.')}</p>
      {session.status === 'renewal-error' && <button type="button" className="admin-button" onClick={() => verifySession(false, 'doctor')}>Retry session check</button>}
    </section>}
    <div hidden={!authorized} inert={!authorized ? true : undefined}>
    <header className="mrw-top"><div className="mrw-top__bar">
      <Link href="/doctor/home" className="mrw-brand" aria-label="EVEXIA Doctor dashboard"><BrandMark /></Link>
      <nav className="mrw-nav" aria-label="Doctor navigation">{NAV.map(([l, h, Icon]) =>
        <Link key={h} href={h} aria-current={clean === h || (h === '/doctor/episodes' && clean === '/doctor/episodes/new') || (h === '/doctor/patients' && (clean === '/doctor/patients/new' || PATIENT_360.test(clean))) || (h === '/doctor/allergy-tests' && DETAIL.test(clean)) ? 'page' : undefined} data-testid={`link-nav-${h === '/doctor/my-day' ? 'my-day' : h === '/doctor/patients' ? 'patients' : h === '/doctor/allergy-tests' ? 'allergy-tests' : h === '/doctor/episodes' ? 'episodes' : h === '/doctor/follow-ups' ? 'follow-ups' : l.toLowerCase()}`}>
          <Icon className="mrw-nav__icon" size={20} aria-hidden="true" /><span>{l}</span></Link>)}
        <SpotlightNav clean={clean} /></nav>
      <Profile user={user} onLogout={logout} busy={busy} error={logoutError} />
    </div></header>
    <main className="mrw-main" ref={mainRef} data-testid="page-doctor">
      {clean !== '/doctor/patients/new' && <PortalBreadcrumbs user={user} />}
      {clean === '/doctor/patients/new'
        ? <PatientFormPage key={listKey} onCreated={() => { setSavedFor(listKey); setPatientsRevision((n) => n + 1); }} />
        : PATIENT_360.test(clean)
        ? <Patient360 key={`${listKey}/${clean}`} id={clean.match(PATIENT_360)[1].toLowerCase()} role="doctor" />
        : DETAIL.test(clean)
        ? <AllergyTestDetails key={`${spotKey}/${allergy.id}`} role="doctor" id={allergy.id} view={allergy.view} />
        : clean === '/doctor/allergy-tests'
        ? <AllergySchedule key={listKey} role="doctor" />
        : clean === '/doctor/patients'
        ? <Patients key={`${listKey}/${patientsRevision}`} saved={savedFor === listKey} />
        : clean === '/doctor/episodes/new'
        ? <Episodes key={spotKey} onSaved={(item) => {
          setEpisodeSaved({ owner: spotKey, createdAt: item.createdAt }); navigate('/doctor/episodes');
        }} />
        : clean === '/doctor/episodes'
        ? <EpisodeList key={listKey} authorized={authorized} saved={episodeSaved?.owner === spotKey ? episodeSaved : null} />
        : clean === '/doctor/follow-ups'
        ? <FollowUps key={listKey} authorized={authorized} />
        : clean === '/doctor/download-logs'
        ? <DownloadLogs key={listKey} authorized={authorized} />
        : SPOT_EDIT.test(clean)
        ? <TestimonialEditor key={`${spotKey}/${clean}`} id={clean.match(SPOT_EDIT)[1].toLowerCase()} onClose={() => navigate(SPOT_T)}
            onSaved={(record, action) => { setTestimonialSaved({ owner: spotKey, message: `Testimonial for ${record?.patient?.name || 'the patient'} saved. Review current marketing consent before use.`,
              pdfRecord: action?.openPdf ? record : null }); navigate(SPOT_T); }} />
        : clean === SPOT_NEW
        ? <TestimonialForm key={spotKey} onClose={() => navigate(SPOT_T)} onSaved={(record, action) => {
          setTestimonialSaved({ owner: spotKey, message: `Testimonial for ${record?.patient?.name || 'the patient'} saved.`,
            pdfRecord: action?.openPdf ? record : null });
          navigate(SPOT_T);
        }} />
        : clean === SPOT_T
        ? <Testimonials key={spotKey} authorized={authorized} saved={testimonialSaved?.owner === spotKey ? testimonialSaved.message : ''}
            openPdfRecord={testimonialSaved?.owner === spotKey ? testimonialSaved.pdfRecord : null} />
        : clean === SPOT_S
        ? <SuccessStories key={spotKey} />
        : clean === '/doctor/best-practices'
        ? <DoctorBestPractices key={listKey} />
        : clean === '/doctor/settings'
        ? <DoctorSettings key={listKey} authorized={authorized} />
        : clean === '/doctor/profile'
        ? <DoctorProfile key={listKey} authorized={authorized} identityKey={listKey} />
        : clean === '/doctor/my-day'
        ? <MyDay key={listKey} authorized={authorized} />
        : <Dashboard key={listKey} authorized={authorized} />}
    </main>
    </div>
  </Frame>;
}
