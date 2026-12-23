import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, Redirect, useLocation } from 'wouter';
import { CalendarClock, LayoutDashboard, LogOut, Stethoscope, Target, Settings as Cog, User } from 'lucide-react';
import { useAdminSession } from '../auth/AdminBoundary.jsx';
import { interceptNavigation } from '../auth/navigationGuard.js';
import { logoutAdmin, sessionEpoch } from '../auth/adminSession.js';
import { mrDisplayIdentity } from '../auth/displayIdentity.js';
import NotificationBell from '../components/notifications/NotificationBell.jsx';
import BrandMark from '../components/BrandMark.jsx';
import { useAdminPreferences } from '../components/admin/adminPreferences.js';
import { createWorkspace } from '../services/mrWorkspaceDemo.js';
import '../admin.css';
import './mrWorkspace.css';
import { Empty, WsContext } from './common.jsx';
import { Dashboard, Settings, Targets } from './Screens.jsx';
import { DoctorDetail, DoctorForm, DoctorImport, DoctorList } from './Doctors.jsx';
import LiveOrders from './LiveOrders.jsx';
import OrdersNavigation from './OrdersNavigation.jsx';
import AccountsNavigation from './AccountsNavigation.jsx';
import AllergyTestDetails from '../components/scheduling/AllergyTestDetails.jsx';
import { allergyDetailRoute } from '../components/scheduling/allergyRoutes.js';
import { UUID } from '../components/scheduling/schedulingUtils.js';
import AllergySchedule from '../components/scheduling/AllergySchedule.jsx';
import MRAccountsSettlements from './AccountsSettlements.jsx';
import PortalBreadcrumbs, { BreadcrumbRecordProvider } from '../components/navigation/PortalBreadcrumbs.jsx';
import { getBoosterScope } from '../services/boosterReports.js';
import { MRBoosterConversions, MRBoosterNotifications } from '../pages/admin/BoosterReports.jsx';

const NAV = [['Dashboard', '/mr/home', 'home', LayoutDashboard], ['My Doctors', '/mr/doctors', 'doctors', Stethoscope], ['Orders', '/mr/orders', 'orders'], ['Targets', '/mr/targets', 'targets', Target], ['Accounts', '/mr/accounts', 'accounts'], ['Allergy Tests Schedules', '/mr/allergy-tests', 'allergy-tests', CalendarClock]];
const dec = (s) => { try { return decodeURIComponent(s); } catch { return ''; } };

function Provider({ owner, children }) {
  const [state, setState] = useState(() => createWorkspace(owner));
  const [flash, setFlashState] = useState(null);
  const [path] = useLocation();
  const ref = useRef(state);
  ref.current = state;
  const apply = useCallback((fn) => {
    try { const next = fn(ref.current); ref.current = next; setState(next); return { ok: true, state: next }; }
    catch (e) { return { ok: false, message: e?.message || 'Could not complete this demo action.' }; }
  }, []);
  const pathRef = useRef(path);
  pathRef.current = path;
  const setFlash = useCallback((text, to) => setFlashState({ text, path: to, born: pathRef.current }), []);
  useEffect(() => { setFlashState((f) => (f && path !== (f.path ?? f.born) ? null : f)); }, [path]);
  const clearFlash = useCallback(() => setFlashState(null), []);
  return <WsContext.Provider value={{ state, apply, flash, setFlash, clearFlash }}>{children}</WsContext.Provider>;
}

function AllergyRoute() {
  const { user } = useAdminSession();
  if (user?.identity_kind !== 'mr' || !user?.mr_id) return <div className="mrw-card"><Empty title="Not available" text="Allergy Test schedules require your active MR identity." to="/mr/home" action="Go to dashboard" /></div>;
  return <AllergySchedule key={`${user.id}/mr/${user.mr_id}/${sessionEpoch()}`} role="mr" />;
}

function AllergyDetailRoute({ id, view }) {
  const { user } = useAdminSession();
  if (user?.identity_kind !== 'mr' || !user?.mr_id || !UUID.test(id)) return <div className="mrw-card"><Empty title="Not available" text="This Allergy Test could not be opened." to="/mr/allergy-tests" action="Back to schedules" /></div>;
  // Keyed on identity only so session renewal keeps a mounted draft.
  return <AllergyTestDetails key={`${user.id}/mr/${user.mr_id}/${id}`} role="mr" id={id} view={view} />;
}

function Routes() {
  const [path] = useLocation();
  const seg = path.replace(/\/+$/, '').split('/').slice(2).map(dec);
  const [a, b, c] = seg;
  const allergy = allergyDetailRoute(path.replace(/\/+$/, ''));
  if (seg.length === 0 || (a === 'home' && !b)) return <Dashboard />;
  if (a === 'doctors') { if (!b) return <DoctorList />; if (b === 'new' && !c) return <DoctorForm />; if (b === 'import' && !c) return <DoctorImport />; if (!c) return <DoctorDetail key={b} id={b} />; }
  if (a === 'orders') return <LiveOrders />;
  if (a === 'booster-notifications' && !b) return <MRBoosterNotifications />;
  if (a === 'booster-conversions' && !b) return <MRBoosterConversions />;
  if (a === 'targets' && !b) return <Targets />;
  if (path.replace(/\/+$/, '') === '/mr/allergy-tests') return <AllergyRoute />;
  if (allergy?.role === 'mr') return <AllergyDetailRoute id={allergy.id} view={allergy.view} />;
  // Legacy demo Payments URLs (list, new, detail ids) never resolve to fictional receipts.
  if (a === 'payments') return <Redirect to="/mr/accounts" replace />;
  if (a === 'accounts') return b ? <Redirect to="/mr/accounts" replace /> : <MRAccountsSettlements />;
  if (a === 'settings' && !b) return <Settings />;
  return <div className="mrw-card"><Empty title="Page not found" text="That MR page does not exist." to="/mr/home" action="Go to dashboard" /></div>;
}

function Shell() {
  const { user } = useAdminSession();
  const { theme, appearance } = useAdminPreferences();
  const [path, navigate] = useLocation();
  const { flash, setFlash } = useContextFlash();
  const [menu, setMenu] = useState(false);
  const [boosterTeamAccess, setBoosterTeamAccess] = useState(false);
  const menuRef = useRef(null);
  const btnRef = useRef(null);
  const mainRef = useRef(null);
  const first = useRef(true);
  useEffect(() => { if (menu) menuRef.current?.querySelector('[role="menuitem"]')?.focus(); }, [menu]);
  function menuKeys(e) {
    const items = [...menuRef.current.querySelectorAll('[role="menuitem"]')];
    const i = items.indexOf(document.activeElement);
    const to = { ArrowDown: (i + 1) % items.length, ArrowUp: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault(); items[to].focus();
  }
  useEffect(() => { setMenu(false); if (first.current) { first.current = false; return; } mainRef.current?.querySelector('h1')?.focus(); }, [path]);
  useEffect(() => {
    if (!menu) return undefined;
    const down = (e) => { if (!menuRef.current?.contains(e.target)) setMenu(false); };
    const key = (e) => { if (e.key === 'Escape') { setMenu(false); btnRef.current?.focus(); } };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [menu]);
  useEffect(() => {
    if (user?.identity_kind !== 'mr' || !user?.mr_id) { setBoosterTeamAccess(false); return undefined; }
    const controller = new AbortController();
    getBoosterScope({ signal: controller.signal })
      .then((data) => setBoosterTeamAccess(Boolean(data.manager && data.team.length > 1)))
      .catch(() => { if (!controller.signal.aborted) setBoosterTeamAccess(false); });
    return () => controller.abort();
  }, [user?.id, user?.identity_kind, user?.mr_id]);
  function signOut() {
    if (interceptNavigation({ kind: 'run', run: signOutNow })) return;
    return signOutNow();
  }
  async function signOutNow() {
    await logoutAdmin();
    navigate('/mr', { replace: true });
  }
  const { name, account } = mrDisplayIdentity(user);
  const active = (k) => (k === 'home' ? path === '/mr/home' || path === '/mr' : path.startsWith(`/mr/${k}`));
  return <div className="admin-shell mrw" data-admin-theme={theme} data-admin-appearance={appearance}>
    <header className="mrw-top"><div className="mrw-top__bar">
      <Link href="/mr/home" className="mrw-brand" aria-label="EVEXIA MR dashboard"><BrandMark /></Link>
      <nav id="mrw-nav" className="mrw-nav" aria-label="MR navigation">{NAV.map(([l, h, k, Icon]) => k === 'orders' ? <OrdersNavigation key={k} /> : k === 'accounts' ? <AccountsNavigation key={k} /> : <Link key={k} href={h} aria-current={active(k) ? 'page' : undefined} data-testid={`link-nav-${k}`}><Icon className="mrw-nav__icon" size={20} aria-hidden="true" /><span>{l}</span></Link>)}
        {user?.identity_kind === 'mr' && user?.mr_id && <Link href="/mr/booster-notifications" aria-current={path === '/mr/booster-notifications' ? 'page' : undefined} data-testid="link-nav-booster-notifications"><CalendarClock className="mrw-nav__icon" size={20} aria-hidden="true" /><span>Booster Notifications</span></Link>}
        {boosterTeamAccess && <Link href="/mr/booster-conversions" aria-current={path === '/mr/booster-conversions' ? 'page' : undefined} data-testid="link-nav-booster-conversions"><Target className="mrw-nav__icon" size={20} aria-hidden="true" /><span>Booster Conversions</span></Link>}
      </nav>
      <div className="mrw-top__actions">
        {user?.identity_kind === 'mr' && user?.mr_id && <NotificationBell key={`${user.id}/mr/${user.mr_id}/${sessionEpoch()}`} portal="mr" />}
        <div className="mrw-profile" ref={menuRef}>
          <button type="button" ref={btnRef} className="mrw-avatar" aria-haspopup="menu" aria-expanded={menu} aria-label={`Profile menu for ${name}. Account ID: ${account}.`} onClick={() => setMenu(!menu)} data-testid="button-profile-menu"><User size={20} aria-hidden="true" /><span className="mrw-profile__identity"><strong>{name}</strong><span>{account}</span></span></button>
          {menu && <div className="mrw-menu" role="menu" aria-label="Profile" onKeyDown={menuKeys}>
            <div className="mrw-menu__id" data-testid="text-mr-account"><strong>{name}</strong><span>{account}</span></div>
            <Link href="/mr/settings" role="menuitem" data-testid="link-settings"><Cog size={16} aria-hidden="true" /> Settings</Link>
            <button type="button" role="menuitem" onClick={signOut} data-testid="button-mr-signout"><LogOut size={16} aria-hidden="true" /> Logout</button>
          </div>}
        </div>
      </div>
    </div></header>
    <main className="mrw-main" ref={mainRef} data-testid="page-mr-home">
      <PortalBreadcrumbs user={user} />
      {flash && <div className="mrw-flash" role="status" data-testid="text-flash">{flash.text}<button type="button" className="admin-button admin-button--secondary" onClick={() => setFlash(null)}>Dismiss</button></div>}
      <Routes />
    </main>
  </div>;
}

function useContextFlash() {
  const ctx = useContext(WsContext);
  return { flash: ctx.flash, setFlash: () => ctx.clearFlash() };
}

export default function MRWorkspace() {
  const { user } = useAdminSession();
  const owner = String(user?.id ?? user?.username ?? user?.email ?? '');
  return <Provider key={`${owner}/${user?.identity_kind}/${user?.mr_id}`} owner={owner}><BreadcrumbRecordProvider><Shell /></BreadcrumbRecordProvider></Provider>;
}
