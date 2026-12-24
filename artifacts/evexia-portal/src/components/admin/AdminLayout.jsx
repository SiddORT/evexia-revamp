import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Activity, Boxes, BookOpen, BriefcaseBusiness, Building2, ChevronDown, ClipboardList, FlaskConical, Hash, HeartPulse, History, Layers, Landmark, Languages, LayoutDashboard, LayoutGrid, LogOut, Mail, MapPinned, FileDown, FileMinus, ScrollText, Menu, BadgeIndianRupee, PackageCheck, PanelLeftClose, PanelLeftOpen, PanelsTopLeft, Search, Settings, ShieldCheck, SlidersHorizontal, Stethoscope, Waypoints, Target, Truck, Wallet, Archive, UsersRound, Warehouse, X } from 'lucide-react';
import BrandMark from '../BrandMark.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { MASTER_CATALOGUE, isStaffIdentity, isSuperAdminIdentity, canReadResource, hasCapability, staffPathAllowed } from '../../auth/capabilities.js';
import { interceptNavigation } from '../../auth/navigationGuard.js';
import { logoutAdmin, sessionEpoch } from '../../auth/adminSession.js';
import { useAdminPreferences } from './adminPreferences.js';
import '../../admin.css';
import { recordPageVisit, flushActivityBeforeExit } from '../../activity/activityTracker.js';
import NotificationBell from '../notifications/NotificationBell.jsx';
import ActivityRecordingStatus from '../../activity/ActivityRecordingStatus.jsx';
import { ORDER_DESTINATIONS } from '../../config/orders.js';
import PortalBreadcrumbs from '../navigation/PortalBreadcrumbs.jsx';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import { registerEligibilityConfirmation } from '../../services/orderFreshness.js';
import { INVENTORY_REPORTS } from '../../services/inventoryReports.js';

const SIDEBAR_PREFERENCE_KEY = 'evexia.admin.sidebar.collapsed';
const isDesignationPath = (path) => path === '/admin/masters/designations' || path.startsWith('/admin/masters/designations/') || path === '/admin/masters/import/designation';
const isUserManagementPath = (path) => path.startsWith('/admin/staff') || path === '/admin/roles-permissions';
const isMastersPath = (path) => path.startsWith('/admin/masters') || path === '/admin/languages';
const isOrdersPath = (path) => path === '/admin/orders' || path.startsWith('/admin/orders/');
const MASTER_GROUPS = [
  { label: 'Geography & Logistics', links: [
    { label: 'Zone Master', href: '/admin/masters/zones', testId: 'link-admin-zones', Icon: MapPinned },
    { label: 'Language Master', href: '/admin/languages', testId: 'link-admin-languages', Icon: Languages },
    { label: 'Courier Partner Master', href: '/admin/masters/courier-partners', testId: 'link-admin-courier-partners', Icon: Truck },
    { label: 'Storage Location Master', href: '/admin/masters/storage-locations', testId: 'link-admin-storage-locations', Icon: Warehouse, nested: true },
    { label: 'Headquarter Master', href: '/admin/masters/headquarters', testId: 'link-admin-headquarters', Icon: Building2, nested: true },
  ] },
  { label: 'People & Organization', links: [
    { label: 'Designation Master', href: '/admin/masters/designations', testId: 'link-admin-designations', Icon: BriefcaseBusiness },
    { label: 'MR Master', href: '/admin/masters/mrs', testId: 'link-admin-mrs', Icon: UsersRound },
    { label: 'Doctor Master', href: '/admin/masters/doctors', testId: 'link-admin-doctors', Icon: Stethoscope, nested: true },
    { label: 'Doctor MR Mapping', href: '/admin/masters/doctor-mr-mapping', testId: 'link-admin-doctor-mr-mapping', Icon: Waypoints },
    { label: 'Patient Master', href: '/admin/masters/patients', testId: 'link-admin-patients', Icon: HeartPulse, nested: true },
    { label: 'Doctor Patient Mapping', href: '/admin/masters/doctor-patient-mapping', testId: 'link-admin-doctor-patient-mapping', Icon: Waypoints },
  ] },
  { label: 'Products & Supply', links: [
    { label: 'Allergen Category Master', href: '/admin/masters/product-categories', testId: 'link-admin-product-categories', Icon: Boxes, nested: true },
    { label: 'HSN Master', href: '/admin/masters/hsn', testId: 'link-admin-hsn', Icon: Hash },
    { label: 'Symptom Master', href: '/admin/masters/symptoms', testId: 'link-admin-symptoms', Icon: Activity },
    { label: 'Allergen Master', href: '/admin/masters/allergens', testId: 'link-admin-allergens', Icon: FlaskConical, nested: true },
    { label: 'Product Master', href: '/admin/masters/products', testId: 'link-admin-products', Icon: Layers, nested: true },
    { label: 'Opening Stock', href: '/admin/masters/opening-stock', testId: 'link-admin-opening-stock', Icon: Layers, nested: true },
    { label: 'Vendor Master', href: '/admin/masters/vendors', testId: 'link-admin-vendors', Icon: BriefcaseBusiness },
  ] },
  { label: 'Finance & Performance', links: [
    { label: 'Sales Target Master', href: '/admin/masters/sales-targets', testId: 'link-admin-sales-targets', Icon: Target },
    { label: 'Opening Balance Master', href: '/admin/masters/opening-balances', testId: 'link-admin-opening-balances', Icon: Landmark, nested: true },
  ] },
];

const AdminPageMetaContext = createContext(null);

export function useIsInsideAdminShell() {
  return useContext(AdminPageMetaContext) !== null;
}

function sameBreadcrumb(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => Object.prototype.hasOwnProperty.call(b, key) && Object.is(a[key], b[key]));
}

function AdminLayoutBridge({ setPageMeta, title, breadcrumb, children }) {
  const [location] = useLocation();
  const entryRef = useRef(null);
  useLayoutEffect(() => {
    const next = { path: location, title, breadcrumb };
    setPageMeta((current) => {
      if (
        current
        && current.path === next.path
        && current.title === next.title
        && sameBreadcrumb(current.breadcrumb, next.breadcrumb)
      ) {
        entryRef.current = current;
        return current;
      }
      entryRef.current = next;
      return next;
    });
  }, [setPageMeta, location, title, breadcrumb]);
  useLayoutEffect(() => () => {
    setPageMeta((current) => (current === entryRef.current ? null : current));
  }, [setPageMeta]);
  return children;
}

export default function AdminLayout({ title, children, breadcrumb }) {
  const setPageMeta = useContext(AdminPageMetaContext);
  if (setPageMeta) {
    return <AdminLayoutBridge setPageMeta={setPageMeta} title={title} breadcrumb={breadcrumb}>{children}</AdminLayoutBridge>;
  }
  return <AdminShell title={title} breadcrumb={breadcrumb}>{children}</AdminShell>;
}

export function AdminShell({ title: fallbackTitle, breadcrumb: fallbackBreadcrumb, user: shellUser, active = true, children }) {
  const [location, navigate] = useLocation();
  const { user: sessionUser } = useAdminSession();
  const user = sessionUser || shellUser;
  const [pageMeta, setPageMeta] = useState(null);
  const currentMeta = pageMeta?.path === location ? pageMeta : null;
  const title = currentMeta ? currentMeta.title : fallbackTitle;
  const breadcrumb = currentMeta ? currentMeta.breadcrumb : fallbackBreadcrumb;
  const staff = isStaffIdentity(user);
  const confirm = usePlatformConfirm();
  useEffect(() => (active ? registerEligibilityConfirmation(confirm) : undefined), [active, confirm, user?.id]);
  useEffect(() => {
    if (active) recordPageVisit(location);
  }, [active, location, user?.id]);
  const profileName = staff ? user?.staff_name || 'Staff name not available' : user?.display_name || 'Super Admin';
  const profileAccount = user?.username || 'Account ID not available';
  const profileDesignation = user?.staff_designation || 'Designation not available';
  const profileRole = user?.staff_role || 'No assigned role';
  const go = (href) => { if (!interceptNavigation({ kind: 'href', href })) navigate(href); };
  function signOut() {
    if (interceptNavigation({ kind: 'run', run: signOutNow })) return Promise.resolve();
    return signOutNow();
  }
  async function signOutNow() {
    const result = logoutAdmin({ beforeRevoke: flushActivityBeforeExit() });
    navigate('/admin/login', { replace: true });
    await result;
  }
  const [mastersOpen, setMastersOpen] = useState(isMastersPath(location));
  const [inventoryOpen, setInventoryOpen] = useState(location.startsWith('/admin/inventory'));
  const [ordersOpen, setOrdersOpen] = useState(isOrdersPath(location));
  const [accountsOpen, setAccountsOpen] = useState(location.startsWith('/admin/accounts/'));
  const [userManagementOpen, setUserManagementOpen] = useState(isUserManagementPath(location));
  const [reportsOpen, setReportsOpen] = useState(location.startsWith('/admin/reports/'));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [compact, setCompact] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return window.localStorage.getItem(SIDEBAR_PREFERENCE_KEY) === 'true'; }
    catch { return false; }
  });
  const [search, setSearch] = useState('');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const { theme, appearance } = useAdminPreferences();
  const menuRef = useRef(null);
  const sidebarRef = useRef(null);
  const navRef = useRef(null);
  const searchRef = useRef(null);
  const searchButtonRef = useRef(null);
  const restoreMenuFocusRef = useRef(false);
  const pendingScrollRef = useRef(true);
  const isCollapsed = sidebarCollapsed && !compact && !searchExpanded;
  const query = search.trim().toLocaleLowerCase();
  const searching = query.length > 0;
  const showDashboard = canReadResource(user, 'dashboard') && (!searching || 'dashboard'.includes(query));
  const showStaff = canReadResource(user, 'staff') && (!searching || 'user management'.includes(query) || 'staff management'.includes(query));
  const showRoles = (canReadResource(user, 'role') || hasCapability(user, 'permissions', 'view'))
    && (!searching || 'user management'.includes(query) || 'roles & permissions roles and permissions'.includes(query));
  const showAccess = hasCapability(user, 'staff_access', 'view') && (!searching || 'user management staff access login'.includes(query));
  const showUserManagement = showStaff || showRoles || showAccess;
  const showAllMasters = MASTER_CATALOGUE.some(master => canReadResource(user, master.key)) && (!searching || 'all masters'.includes(query));
  const showPO = canReadResource(user, 'purchase_order') && (!searching || 'inventory purchase orders po'.includes(query));
  const showPR = canReadResource(user, 'purchase_received') && (!searching || 'inventory purchase received pr receipts'.includes(query));
  const showMoveStocks = canReadResource(user, 'stock_movement') && (!searching || 'inventory move stocks transfer'.includes(query));
  const showStockStatus = canReadResource(user, 'stock_status') && (!searching || 'inventory stock status allergens'.includes(query));
  const showConsumption = (hasCapability(user, 'stock_status', 'consumption') || hasCapability(user, 'stock_status', 'consumption_edit')) && (!searching || 'inventory consumption order consumption allergens'.includes(query));
  const showManualAdjustments = (isSuperAdminIdentity(user) || hasCapability(user, 'stock_status', 'adjustment_edit')) && (!searching || 'inventory manual adjustment manual adjustments stock adjustment'.includes(query));
  const showLowStock = canReadResource(user, 'low_stock') && (!searching || 'inventory low stock alerts'.includes(query));
  const showInHouse = canReadResource(user, 'in_house_stock') && (!searching || 'inventory in-house stock reserve allergens'.includes(query));
  const showFinished = canReadResource(user, 'finished_floor') && (!searching || 'inventory finished floor returned bottles'.includes(query));
  const showDisposal = canReadResource(user, 'disposal') && (!searching || 'inventory disposal expired flush'.includes(query));
  const showInventory = showPO || showPR || showMoveStocks || showStockStatus || showConsumption || showManualAdjustments || showLowStock || showInHouse || showFinished || showDisposal;
  const visibleOrders = ORDER_DESTINATIONS.filter((destination) =>
    (!staff || canReadResource(user, ({ 'kits-consumables': 'kits', immunotherapy: 'immunotherapy', spt: 'spt', lupin: 'lupin' })[destination.slug]))
    && (!searching || 'orders'.includes(query) || `${destination.label} ${destination.keywords || ''}`.toLocaleLowerCase().includes(query)));
  const showOrders = visibleOrders.length > 0;
  const showAccounts = (canReadResource(user, 'settlement') || canReadResource(user, 'credit_note')) && (!searching || 'accounts settlements payments transactions credit notes'.includes(query));
  const showPricingRules = canReadResource(user, 'pricing_rule') && (!searching || 'pricing rules rates cutoff selling price'.includes(query));
  const showShipments = canReadResource(user, 'shipment') && (!searching || 'shipments courier tracking delivery'.includes(query));
  const showBestPractices = hasCapability(user, 'best_practices', 'manage') && (!searching || 'best practices clinical learning library'.includes(query));
  const showOrderDetails = !searching || 'reports order details'.includes(query);
  const showDosageReport = !searching || 'reports upcoming dosage notifications'.includes(query);
  const showMRReport = !searching || 'reports mr report'.includes(query);
  const showMRDiscountReport = !searching || 'reports mr discount report'.includes(query);
  const showMRMiniDashboard = !searching || 'reports mr mini dashboard'.includes(query);
  const showSalesTargetReport = !searching || 'reports sales target report'.includes(query);
  const showTransactionReport = !searching || 'reports transaction report payments credit notes'.includes(query);
  const showDoctorsReport = !searching || 'reports doctors report'.includes(query);
  const showDoctorLedger = !searching || 'reports doctor ledger report debit credit due balance outstanding'.includes(query);
  const showMRLedger = !searching || 'reports mr ledger report debit credit due balance outstanding'.includes(query);
  const showOutstandingPayments = !searching || 'reports outstanding payments due unpaid unverified'.includes(query);
  const showProfitLoss = !searching || 'reports profit & loss report profit and loss'.includes(query);
  const showGstReport = !searching || 'reports gst report sales purchase tax'.includes(query);
  const showKitReport = !searching || 'reports kit report'.includes(query);
  const showBoosterConversions = !searching || 'reports booster conversions'.includes(query);
  const inventoryReportLinks = INVENTORY_REPORTS.filter(([, label]) => !searching || `reports inventory ${label}`.toLocaleLowerCase().includes(query));
  const showReports = !staff && isSuperAdminIdentity(user)
    && (showOrderDetails || showDosageReport || showMRReport || showMRDiscountReport || showMRMiniDashboard || showSalesTargetReport || showTransactionReport || showDoctorsReport || showProfitLoss || showOutstandingPayments || showGstReport || showKitReport || showBoosterConversions || showDoctorLedger || showMRLedger || inventoryReportLinks.length > 0);
  const visibleGroups = MASTER_GROUPS.map((group) => ({
    ...group,
    links: group.links.filter((link) => !staff || staffPathAllowed(link.href, user))
      .filter((link) => !searching || link.label.toLocaleLowerCase().includes(query)),
  })).filter((group) => group.links.length > 0);
  const showMasters = staff ? visibleGroups.length > 0 : (!searching || showAllMasters || visibleGroups.length > 0);
  const showSubnav = showMasters && !isCollapsed && (searching || mastersOpen);
  const showUserSubnav = showUserManagement && !isCollapsed && (searching || userManagementOpen);
  const showInventorySubnav = showInventory && !isCollapsed && (searching || inventoryOpen);
  const showOrdersSubnav = showOrders && !isCollapsed && (searching || ordersOpen);
  const showAccountsSubnav = showAccounts && !isCollapsed && (searching || accountsOpen);
  const showReportsSubnav = showReports && !isCollapsed && (searching || reportsOpen);

  function clearSearch() {
    setSearch('');
    if (searchExpanded) {
      setSearchExpanded(false);
      requestAnimationFrame(() => searchButtonRef.current?.focus());
    } else {
      searchRef.current?.focus();
    }
  }

  function changeSearch(value) {
    setSearch(value);
    if (searchExpanded && search && !value.trim()) {
      setSearchExpanded(false);
      requestAnimationFrame(() => searchButtonRef.current?.focus());
    }
  }

  function toggleSidebar() {
    const next = !isCollapsed;
    setSearch('');
    setSearchExpanded(false);
    setSidebarCollapsed(next);
    try { window.localStorage.setItem(SIDEBAR_PREFERENCE_KEY, String(next)); }
    catch { /* The toggle still works if browser storage is unavailable. */ }
  }

  function closeDrawer(restoreFocus = true) {
    restoreMenuFocusRef.current = restoreFocus;
    setDrawerOpen(false);
  }

  useEffect(() => {
    const media = window.matchMedia('(max-width: 900px)');
    const onChange = () => {
      setCompact(media.matches);
      if (!media.matches) {
        restoreMenuFocusRef.current = false;
        setDrawerOpen(false);
      }
    };
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    restoreMenuFocusRef.current = false;
    pendingScrollRef.current = true;
    setDrawerOpen(false);
    setSearch('');
    setSearchExpanded(false);
    if (isMastersPath(location)) setMastersOpen(true);
    if (location.startsWith('/admin/inventory')) setInventoryOpen(true);
    if (isOrdersPath(location)) setOrdersOpen(true);
    if (location.startsWith('/admin/accounts/')) setAccountsOpen(true);
    if (isUserManagementPath(location)) setUserManagementOpen(true);
    if (location.startsWith('/admin/reports/')) setReportsOpen(true);
  }, [location]);

  useEffect(() => {
    if (compact && drawerOpen) pendingScrollRef.current = true;
  }, [compact, drawerOpen]);

  useEffect(() => {
    if (!pendingScrollRef.current || searching || (compact && !drawerOpen)) return;
    const nav = navRef.current;
    const activeLink = nav?.querySelector('a.admin-nav__item--active');
    if (!nav || !activeLink || activeLink.getClientRects().length === 0) return;
    pendingScrollRef.current = false;
    const navRect = nav.getBoundingClientRect();
    const itemRect = activeLink.getBoundingClientRect();
    if (itemRect.top < navRect.top || itemRect.bottom > navRect.bottom) {
      const itemTopInNav = itemRect.top - navRect.top + nav.scrollTop;
      const targetTop = itemTopInNav - (nav.clientHeight - itemRect.height) / 2;
      nav.scrollTop = Math.max(0, Math.min(targetTop, nav.scrollHeight - nav.clientHeight));
    }
  }, [location, compact, drawerOpen, isCollapsed, searching, showSubnav, showInventorySubnav, showOrdersSubnav, showAccountsSubnav, showReportsSubnav, showUserSubnav]);

  useEffect(() => {
    if (searchExpanded) searchRef.current?.focus();
  }, [searchExpanded]);

  useEffect(() => {
    if (compact && drawerOpen) {
      searchRef.current?.focus();
    } else if (restoreMenuFocusRef.current) {
      restoreMenuFocusRef.current = false;
      if (compact) menuRef.current?.focus();
    }
  }, [compact, drawerOpen]);

  useEffect(() => {
    if (!compact || !drawerOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function handleKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDrawer();
      } else if (event.key === 'Tab') {
        const controls = [...sidebarRef.current.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])')]
          .filter((element) => element.getClientRects().length > 0);
        if (!controls.length) return;
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && (document.activeElement === first || !sidebarRef.current.contains(document.activeElement))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !sidebarRef.current.contains(document.activeElement))) {
          event.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKey);
    };
  }, [compact, drawerOpen]);

  return (
    <div className={`admin-shell${isCollapsed ? ' admin-shell--collapsed' : ''}`} data-admin-page={title} data-admin-theme={theme} data-admin-appearance={appearance}>
      {drawerOpen && compact && <button type="button" className="admin-backdrop" aria-label="Close navigation" tabIndex={-1} onClick={() => closeDrawer()} data-testid="button-close-navigation-backdrop" />}
      <aside ref={sidebarRef} id="admin-navigation" className={`admin-sidebar${drawerOpen ? ' admin-sidebar--open' : ''}`} aria-label="Admin navigation" aria-hidden={compact && !drawerOpen} inert={compact && !drawerOpen ? true : undefined} role={compact && drawerOpen ? 'dialog' : undefined} aria-modal={compact && drawerOpen ? true : undefined}>
        <div className="admin-sidebar__brand">
          <Link href="/admin" aria-label="EVEXIA Admin Dashboard" title={isCollapsed ? 'EVEXIA Dashboard' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-brand"><BrandMark /><span className="admin-sidebar__mark" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}favicon.png`} alt="" width="32" height="32" /></span></Link>
          <button type="button" className="admin-sidebar__collapse" aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!isCollapsed} aria-controls="admin-navigation" title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={toggleSidebar} data-testid="button-toggle-sidebar">{isCollapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}</button>
          <button type="button" className="admin-sidebar__close" aria-label="Close menu" onClick={() => closeDrawer()} data-testid="button-close-navigation"><X size={19} /></button>
        </div>
        <div className="admin-sidebar__caption">Workspace</div>
        <div className="admin-sidebar__search">
          {isCollapsed ? (
            <button ref={searchButtonRef} type="button" className="admin-sidebar__search-trigger" aria-label="Search navigation" title="Search navigation" onClick={() => setSearchExpanded(true)} data-testid="button-search-navigation"><Search size={18} aria-hidden="true" /></button>
          ) : (
            <div className="admin-sidebar__search-field">
              <Search size={16} aria-hidden="true" />
              <input ref={searchRef} type="search" aria-label="Search navigation" placeholder="Search navigation" value={search} onChange={(event) => changeSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape' && (search || searchExpanded)) { event.stopPropagation(); clearSearch(); } }} data-testid="input-search-navigation" />
              {(search || searchExpanded) && <button type="button" aria-label={search ? 'Clear navigation search' : 'Close navigation search'} title={search ? 'Clear navigation search' : 'Close navigation search'} onClick={clearSearch} data-testid="button-clear-navigation-search"><X size={15} aria-hidden="true" /></button>}
            </div>
          )}
        </div>
        <nav ref={navRef} className="admin-nav" aria-label="Primary">
          {showDashboard && <Link href="/admin" className={`admin-nav__item${location === '/admin' ? ' admin-nav__item--active' : ''}`} aria-label="Dashboard" title={isCollapsed ? 'Dashboard' : undefined} aria-current={location === '/admin' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-dashboard">
            <LayoutDashboard size={17} aria-hidden="true" /><span className="admin-nav__label">Dashboard</span>
          </Link>}
          {showBestPractices && <Link href="/admin/best-practices" className={`admin-nav__item${location === '/admin/best-practices' ? ' admin-nav__item--active' : ''}`} aria-label="Best Practices" title={isCollapsed ? 'Best Practices' : undefined} aria-current={location === '/admin/best-practices' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-best-practices">
            <BookOpen size={17} aria-hidden="true" /><span className="admin-nav__label">Best Practices</span>
          </Link>}
          {showMasters && <button type="button" disabled={searching} className={`admin-nav__item${isMastersPath(location) ? ' admin-nav__item--active' : ''}`} aria-label="Masters" title={isCollapsed ? 'Expand Masters' : undefined} aria-expanded={showSubnav} aria-controls="admin-masters-subnav" onClick={() => { if (isCollapsed) { toggleSidebar(); setMastersOpen(true); } else setMastersOpen((open) => !open); }} data-testid="button-toggle-masters">
            <PanelsTopLeft size={17} aria-hidden="true" /><span className="admin-nav__label">Masters</span><ChevronDown size={15} className={`admin-nav__chevron${showSubnav ? ' admin-nav__chevron--open' : ''}`} aria-hidden="true" />
          </button>}
          {showSubnav && (
            <div id="admin-masters-subnav" className="admin-nav__sub">
              {showAllMasters && <Link href="/admin/masters" className={`admin-nav__item${location === '/admin/masters' ? ' admin-nav__item--active' : ''}`} aria-label="All Masters" title={isCollapsed ? 'All Masters' : undefined} aria-current={location === '/admin/masters' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-masters"><LayoutGrid size={16} aria-hidden="true" /><span className="admin-nav__label">All Masters</span></Link>}
              {visibleGroups.map((group) => (
                <section className="admin-nav__group" aria-label={group.label} key={group.label}>
                  <h2 className="admin-nav__group-heading">{group.label}</h2>
                  {group.links.map(({ label, href, testId, Icon, nested }) => {
                    const active = href === '/admin/masters/designations' ? isDesignationPath(location) : nested ? location.startsWith(href) : location === href;
                    return <Link key={href} href={href} className={`admin-nav__item${active ? ' admin-nav__item--active' : ''}`} aria-label={label} title={isCollapsed ? label : undefined} aria-current={location === href ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid={testId}><Icon size={16} aria-hidden="true" /><span className="admin-nav__label">{label}</span></Link>;
                  })}
                </section>
              ))}
            </div>
          )}
          {showInventory && <button type="button" disabled={searching} className={`admin-nav__item${location.startsWith('/admin/inventory') ? ' admin-nav__item--active' : ''}`} aria-label="Inventory" title={isCollapsed ? 'Expand Inventory' : undefined} aria-expanded={showInventorySubnav} aria-controls="admin-inventory-subnav" onClick={() => { if (isCollapsed) { toggleSidebar(); setInventoryOpen(true); } else setInventoryOpen((open) => !open); }} data-testid="button-toggle-inventory">
            <Boxes size={17} aria-hidden="true" /><span className="admin-nav__label">Inventory</span><ChevronDown size={15} className={`admin-nav__chevron${showInventorySubnav ? ' admin-nav__chevron--open' : ''}`} aria-hidden="true" />
          </button>}
          <div id="admin-inventory-subnav" className="admin-nav__sub" hidden={!showInventorySubnav}>
            {showFinished && <Link href="/admin/inventory/finished-floor" className={`admin-nav__item${location === '/admin/inventory/finished-floor' ? ' admin-nav__item--active' : ''}`} onClick={() => closeDrawer(false)}><PackageCheck size={16} aria-hidden="true" /><span className="admin-nav__label">Finished Floor</span></Link>}
            {showDisposal && <Link href="/admin/inventory/disposal" className={`admin-nav__item${location === '/admin/inventory/disposal' || location === '/admin/inventory/expired' ? ' admin-nav__item--active' : ''}`} onClick={() => closeDrawer(false)}><Archive size={16} aria-hidden="true" /><span className="admin-nav__label">Disposal</span></Link>}
            {showLowStock && <Link href="/admin/inventory/low-stock-alerts" className={`admin-nav__item${location === '/admin/inventory/low-stock-alerts' ? ' admin-nav__item--active' : ''}`} aria-label="Low Stock Alerts" aria-current={location === '/admin/inventory/low-stock-alerts' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-low-stock-alerts"><Boxes size={16} aria-hidden="true" /><span className="admin-nav__label">Low Stock Alerts</span></Link>}
            {showPO && <Link href="/admin/inventory/purchase-orders" className={`admin-nav__item${location.startsWith('/admin/inventory/purchase-orders') ? ' admin-nav__item--active' : ''}`} aria-label="Purchase Orders" aria-current={location === '/admin/inventory/purchase-orders' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-purchase-orders"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">Purchase Orders</span></Link>}
            {showPR && <Link href="/admin/inventory/purchase-received" className={`admin-nav__item${location.startsWith('/admin/inventory/purchase-received') ? ' admin-nav__item--active' : ''}`} aria-label="Purchase Received" aria-current={location === '/admin/inventory/purchase-received' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-purchase-received"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">Purchase Received</span></Link>}
            {showMoveStocks && <Link href="/admin/inventory/move-stocks" className={`admin-nav__item${location.startsWith('/admin/inventory/move-stocks') ? ' admin-nav__item--active' : ''}`} aria-label="Move Stocks" aria-current={location.startsWith('/admin/inventory/move-stocks') ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-move-stocks"><Boxes size={16} aria-hidden="true" /><span className="admin-nav__label">Move Stocks</span></Link>}
            {showStockStatus && <Link href="/admin/inventory/stock-status" className={`admin-nav__item${location === '/admin/inventory/stock-status' || (location.startsWith('/admin/inventory/stock-status/') && location !== '/admin/inventory/stock-status/consumption') ? ' admin-nav__item--active' : ''}`} aria-label="Stock Status" aria-current={location === '/admin/inventory/stock-status' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-stock-status"><Boxes size={16} aria-hidden="true" /><span className="admin-nav__label">Stock Status</span></Link>}
            {showConsumption && <Link href="/admin/inventory/consumption" className={`admin-nav__item${location === '/admin/inventory/consumption' || location === '/admin/inventory/stock-status/consumption' ? ' admin-nav__item--active' : ''}`} aria-label="Consumption" aria-current={location === '/admin/inventory/consumption' || location === '/admin/inventory/stock-status/consumption' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-consumption"><History size={16} aria-hidden="true" /><span className="admin-nav__label">Consumption</span></Link>}
            {showManualAdjustments && <Link href="/admin/inventory/manual-adjustments" className={`admin-nav__item${location.startsWith('/admin/inventory/manual-adjustments') ? ' admin-nav__item--active' : ''}`} aria-label="Manual Adjustment" aria-current={location === '/admin/inventory/manual-adjustments' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-manual-adjustments"><SlidersHorizontal size={16} aria-hidden="true" /><span className="admin-nav__label">Manual Adjustment</span></Link>}
            {showInHouse && <Link href="/admin/inventory/in-house-stock" className={`admin-nav__item${location.startsWith('/admin/inventory/in-house-stock') ? ' admin-nav__item--active' : ''}`} aria-label="In-House Stock" aria-current={location.startsWith('/admin/inventory/in-house-stock') ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-in-house-stock"><Archive size={16} aria-hidden="true" /><span className="admin-nav__label">In-House Stock</span></Link>}
          </div>
          {showOrders && <button type="button" disabled={searching} className={`admin-nav__item${isOrdersPath(location) ? ' admin-nav__item--active' : ''}`} aria-label="Orders" title={isCollapsed ? 'Expand Orders' : undefined} aria-expanded={showOrdersSubnav} aria-controls="admin-orders-subnav" onClick={() => { if (isCollapsed) { toggleSidebar(); setOrdersOpen(true); } else setOrdersOpen((open) => !open); }} data-testid="button-toggle-orders">
            <ClipboardList size={17} aria-hidden="true" /><span className="admin-nav__label">Orders</span><ChevronDown size={15} className={`admin-nav__chevron${showOrdersSubnav ? ' admin-nav__chevron--open' : ''}`} aria-hidden="true" />
          </button>}
          <div id="admin-orders-subnav" className="admin-nav__sub admin-nav__sub--orders" hidden={!showOrdersSubnav}>
            {visibleOrders.map(({ slug, label }) => {
              const href = `/admin/orders/${slug}`;
              const active = slug === 'spt' || slug === 'immunotherapy' || slug === 'lupin' ? (location === href || location.startsWith(`${href}/`)) : location === href;
              return <Link key={slug} href={href} className={`admin-nav__item${active ? ' admin-nav__item--active' : ''}`} aria-label={label} aria-current={active ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid={`link-admin-orders-${slug}`}><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">{label}</span></Link>;
            })}
          </div>
          {showPricingRules && <Link href="/admin/pricing-rules" className={`admin-nav__item${location === '/admin/pricing-rules' ? ' admin-nav__item--active' : ''}`} aria-label="Pricing Rules" title={isCollapsed ? 'Pricing Rules' : undefined} aria-current={location === '/admin/pricing-rules' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-pricing-rules"><BadgeIndianRupee size={17} aria-hidden="true" /><span className="admin-nav__label">Pricing Rules</span></Link>}
          {showShipments && <Link href="/admin/shipments" className={`admin-nav__item${location === '/admin/shipments' ? ' admin-nav__item--active' : ''}`} aria-label="Shipments" title={isCollapsed ? 'Shipments' : undefined} aria-current={location === '/admin/shipments' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-shipments"><Truck size={17} aria-hidden="true" /><span className="admin-nav__label">Shipments</span></Link>}
          {showAccounts && <button type="button" disabled={searching} className={`admin-nav__item${location.startsWith('/admin/accounts/') ? ' admin-nav__item--active' : ''}`} aria-label="Accounts" title={isCollapsed ? 'Expand Accounts' : undefined} aria-expanded={showAccountsSubnav} aria-controls="admin-accounts-subnav" onClick={() => { if (isCollapsed) { toggleSidebar(); setAccountsOpen(true); } else setAccountsOpen((open) => !open); }} data-testid="button-toggle-accounts">
            <Wallet size={17} aria-hidden="true" /><span className="admin-nav__label">Accounts</span><ChevronDown size={15} className={`admin-nav__chevron${showAccountsSubnav ? ' admin-nav__chevron--open' : ''}`} aria-hidden="true" />
          </button>}
          <div id="admin-accounts-subnav" className="admin-nav__sub" hidden={!showAccountsSubnav}>
            {showAccounts && canReadResource(user, 'settlement') && <Link href="/admin/accounts/settlements" className={`admin-nav__item${location === '/admin/accounts/settlements' ? ' admin-nav__item--active' : ''}`} aria-label="Accounts: Settlements" aria-current={location === '/admin/accounts/settlements' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-accounts-settlements"><Wallet size={16} aria-hidden="true" /><span className="admin-nav__label">Settlements</span></Link>}
            {showAccounts && canReadResource(user, 'credit_note') && <Link href="/admin/accounts/credit-notes" className={`admin-nav__item${location === '/admin/accounts/credit-notes' ? ' admin-nav__item--active' : ''}`} aria-label="Accounts: Credit Notes" aria-current={location === '/admin/accounts/credit-notes' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-accounts-credit-notes"><FileMinus size={16} aria-hidden="true" /><span className="admin-nav__label">Credit Notes</span></Link>}
          </div>
          {showReports && <button type="button" disabled={searching} className={`admin-nav__item${location.startsWith('/admin/reports/') ? ' admin-nav__item--active' : ''}`} aria-label="Reports" title={isCollapsed ? 'Expand Reports' : undefined} aria-expanded={showReportsSubnav} aria-controls="admin-reports-subnav" onClick={() => { if (isCollapsed) { toggleSidebar(); setReportsOpen(true); } else setReportsOpen((open) => !open); }} data-testid="button-toggle-reports">
            <FileDown size={17} aria-hidden="true" /><span className="admin-nav__label">Reports</span><ChevronDown size={15} className={`admin-nav__chevron${showReportsSubnav ? ' admin-nav__chevron--open' : ''}`} aria-hidden="true" />
          </button>}
          <div id="admin-reports-subnav" className="admin-nav__sub" hidden={!showReportsSubnav}>
            {showReports && showDosageReport && <Link href="/admin/reports/upcoming-dosage" className={`admin-nav__item${location === '/admin/reports/upcoming-dosage' ? ' admin-nav__item--active' : ''}`} aria-label="Reports: Upcoming Dosage Notifications" aria-current={location === '/admin/reports/upcoming-dosage' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-reports-upcoming-dosage"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">Upcoming Dosage Notifications</span></Link>}
            {showReports && showBoosterConversions && <Link href="/admin/reports/booster-conversions" className={`admin-nav__item${location === '/admin/reports/booster-conversions' ? ' admin-nav__item--active' : ''}`} aria-label="Reports: Booster Conversions" aria-current={location === '/admin/reports/booster-conversions' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-reports-booster-conversions"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">Booster Conversions</span></Link>}
            {showReports && showOrderDetails && <Link href="/admin/reports/order-details" className={`admin-nav__item${location === '/admin/reports/order-details' ? ' admin-nav__item--active' : ''}`} aria-label="Order Details" aria-current={location === '/admin/reports/order-details' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-order-details"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">Order Details</span></Link>}
            {showReports && showMRReport && <Link href="/admin/reports/mr-report" className={`admin-nav__item${location === '/admin/reports/mr-report' ? ' admin-nav__item--active' : ''}`} aria-label="MR Report" aria-current={location === '/admin/reports/mr-report' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-mr-report"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">MR Report</span></Link>}
            {showReports && showMRDiscountReport && <Link href="/admin/reports/mr-discount-report" className={`admin-nav__item${location === '/admin/reports/mr-discount-report' ? ' admin-nav__item--active' : ''}`} aria-label="MR Discount Report" aria-current={location === '/admin/reports/mr-discount-report' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-mr-discount-report"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">MR Discount Report</span></Link>}
            {showReports && showMRMiniDashboard && <Link href="/admin/reports/mr-mini-dashboard" className={`admin-nav__item${location === '/admin/reports/mr-mini-dashboard' ? ' admin-nav__item--active' : ''}`} aria-label="MR Mini Dashboard" aria-current={location === '/admin/reports/mr-mini-dashboard' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-mr-mini-dashboard"><LayoutDashboard size={16} aria-hidden="true" /><span className="admin-nav__label">MR Mini Dashboard</span></Link>}
            {showReports && showSalesTargetReport && <Link href="/admin/reports/sales-target-report" className={`admin-nav__item${location === '/admin/reports/sales-target-report' ? ' admin-nav__item--active' : ''}`} aria-label="Sales Target Report" aria-current={location === '/admin/reports/sales-target-report' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-sales-target-report"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">Sales Target Report</span></Link>}
            {showReports && showTransactionReport && <Link href="/admin/reports/transaction-report" className={`admin-nav__item${location === '/admin/reports/transaction-report' ? ' admin-nav__item--active' : ''}`} aria-label="Transaction Report" aria-current={location === '/admin/reports/transaction-report' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-transaction-report"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">Transaction Report</span></Link>}
            {showReports && showDoctorsReport && <Link href="/admin/reports/doctors-report" className={`admin-nav__item${location === '/admin/reports/doctors-report' ? ' admin-nav__item--active' : ''}`} aria-label="Doctors Report" aria-current={location === '/admin/reports/doctors-report' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-doctors-report"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">Doctors Report</span></Link>}
            {showReports && showDoctorLedger && <Link href="/admin/reports/doctor-ledger" className={`admin-nav__item${location === '/admin/reports/doctor-ledger' ? ' admin-nav__item--active' : ''}`} aria-label="Doctor Ledger Report" aria-current={location === '/admin/reports/doctor-ledger' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-doctor-ledger"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">Doctor Ledger Report</span></Link>}
            {showReports && showMRLedger && <Link href="/admin/reports/mr-ledger" className={`admin-nav__item${location === '/admin/reports/mr-ledger' ? ' admin-nav__item--active' : ''}`} aria-label="MR Ledger Report" aria-current={location === '/admin/reports/mr-ledger' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-mr-ledger"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">MR Ledger Report</span></Link>}
            {showReports && showProfitLoss && <Link href="/admin/reports/profit-loss" className={`admin-nav__item${location === '/admin/reports/profit-loss' ? ' admin-nav__item--active' : ''}`} aria-label="Profit &amp; Loss Report" aria-current={location === '/admin/reports/profit-loss' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-profit-loss-report"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">Profit &amp; Loss Report</span></Link>}
            {showReports && showOutstandingPayments && <Link href="/admin/reports/outstanding-payments" className={`admin-nav__item${location === '/admin/reports/outstanding-payments' ? ' admin-nav__item--active' : ''}`} aria-label="Outstanding Payments" aria-current={location === '/admin/reports/outstanding-payments' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-outstanding-payments"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">Outstanding Payments</span></Link>}
            {showReports && showGstReport && <Link href="/admin/reports/gst" className={`admin-nav__item${location === '/admin/reports/gst' ? ' admin-nav__item--active' : ''}`} aria-label="GST Report" aria-current={location === '/admin/reports/gst' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-gst-report"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">GST Report</span></Link>}
            {showReports && showKitReport && <Link href="/admin/reports/kit-report" className={`admin-nav__item${location === '/admin/reports/kit-report' ? ' admin-nav__item--active' : ''}`} aria-label="KIT Report" aria-current={location === '/admin/reports/kit-report' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-kit-report"><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">KIT Report</span></Link>}
            {showReports && inventoryReportLinks.length > 0 && <section className="admin-nav__group" aria-label="Inventory reports">
              <h2 className="admin-nav__group-heading">Inventory</h2>
              {inventoryReportLinks.map(([slug, label]) => <Link key={slug} href={`/admin/reports/inventory/${slug}`} className={`admin-nav__item${location === `/admin/reports/inventory/${slug}` ? ' admin-nav__item--active' : ''}`} aria-label={`Reports: ${label}`} aria-current={location === `/admin/reports/inventory/${slug}` ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid={`link-admin-reports-inventory-${slug}`}><ClipboardList size={16} aria-hidden="true" /><span className="admin-nav__label">{label}</span></Link>)}
            </section>}
          </div>
          {showUserManagement && <button type="button" disabled={searching} className={`admin-nav__item${isUserManagementPath(location) ? ' admin-nav__item--active' : ''}`} aria-label="User Management" title={isCollapsed ? 'Expand User Management' : undefined} aria-expanded={showUserSubnav} aria-controls="admin-user-management-subnav" onClick={() => { if (isCollapsed) { toggleSidebar(); setUserManagementOpen(true); } else setUserManagementOpen((open) => !open); }} data-testid="button-toggle-user-management">
            <UsersRound size={17} aria-hidden="true" /><span className="admin-nav__label">User Management</span><ChevronDown size={15} className={`admin-nav__chevron${showUserSubnav ? ' admin-nav__chevron--open' : ''}`} aria-hidden="true" />
          </button>}
          <div id="admin-user-management-subnav" className="admin-nav__sub" hidden={!showUserSubnav}>
            {showAccess && <Link href="/admin/staff-access" className={`admin-nav__item${location === '/admin/staff-access' ? ' admin-nav__item--active' : ''}`} aria-current={location === '/admin/staff-access' ? 'page' : undefined} onClick={() => closeDrawer(false)}><ShieldCheck size={16} aria-hidden="true" /><span className="admin-nav__label">Staff Access</span></Link>}
            {showStaff && <Link href="/admin/staff" className={`admin-nav__item${location.startsWith('/admin/staff') ? ' admin-nav__item--active' : ''}`} aria-label="Staff Management" aria-current={location === '/admin/staff' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-staff">
              <UsersRound size={16} aria-hidden="true" /><span className="admin-nav__label">Staff Management</span>
            </Link>}
            {showRoles && <Link href="/admin/roles-permissions" className={`admin-nav__item${location === '/admin/roles-permissions' ? ' admin-nav__item--active' : ''}`} aria-label="Roles & Permissions" aria-current={location === '/admin/roles-permissions' ? 'page' : undefined} onClick={() => closeDrawer(false)} data-testid="link-admin-roles-permissions">
              <ShieldCheck size={16} aria-hidden="true" /><span className="admin-nav__label">Roles & Permissions</span>
            </Link>}
          </div>
          {searching && !showDashboard && !showBestPractices && !showUserManagement && !showMasters && !showInventory && !showOrders && !showPricingRules && !showShipments && !showAccounts && !showReports && !showInHouse && <p className="admin-nav__empty" role="status" data-testid="status-navigation-empty">No navigation results. Try another search.</p>}
        </nav>
        <div className="admin-sidebar__foot">EVEXIA Life Sciences<br />Admin workspace · Preview</div>
      </aside>
      <div className="admin-workspace" inert={compact && drawerOpen ? true : undefined} aria-hidden={compact && drawerOpen}>
        <header className="admin-header admin-header--identity">
          <div className="admin-header__left">
            <button ref={menuRef} type="button" className="admin-header__menu" aria-label="Open navigation" aria-controls="admin-navigation" aria-expanded={drawerOpen} onClick={() => { restoreMenuFocusRef.current = false; setDrawerOpen(true); }} data-testid="button-open-navigation"><Menu size={20} /></button>
            <span className="admin-header__label">Admin Workspace</span>
            <span className="admin-header__divider" aria-hidden="true" />
            <span className="admin-header__page">{title}</span>
          </div>
          <div className="admin-header__actions">
          {!staff && isSuperAdminIdentity(user) && <NotificationBell key={`${user.id}/super_admin/${sessionEpoch()}`} portal="admin" />}
          <DropdownMenu.Root>
            <div className="admin-profile">
              <DropdownMenu.Trigger asChild>
                <button type="button" className="admin-profile__trigger" aria-label={`Profile menu for ${profileName}. Account ID: ${profileAccount}.${staff ? ` Designation: ${profileDesignation}. Role: ${profileRole}.` : ' Authenticated Super Admin.'}`} data-testid="button-admin-profile">
                  <span className="admin-profile__avatar" aria-hidden="true">{staff ? profileName.slice(0, 2).toUpperCase() : 'SA'}</span>
                  <span className="admin-profile__details">
                    <span className="admin-profile__name">{profileName}</span>
                    <span className="admin-profile__secondary">{profileAccount}</span>
                  </span>
                  <ChevronDown size={14} aria-hidden="true" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content className="admin-dropdown__menu admin-profile__menu" data-admin-theme={theme} data-admin-appearance={appearance} align="end" sideOffset={8} collisionPadding={12}>
                  <DropdownMenu.Label className="admin-profile__identity">
                    <strong>{profileName}</strong>
                    <span>{profileAccount}</span>
                    {staff ? <span className="admin-profile__metadata">
                      <span>Designation: {profileDesignation}</span>
                      <span>Role: {profileRole}</span>
                    </span> : <span className="admin-profile__metadata">Authenticated Super Admin</span>}
                  </DropdownMenu.Label>
                  <DropdownMenu.Separator className="admin-dropdown__separator" />
                  {canReadResource(user, 'document') && <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => go('/admin/documents')} data-testid="link-admin-documents">
                    <ScrollText size={15} aria-hidden="true" /> Documents
                  </DropdownMenu.Item>}
                  {!staff && isSuperAdminIdentity(user) && <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => go('/admin/stellergo-kit-test')} data-testid="link-admin-stellergo-kit-test">
                    <FlaskConical size={15} aria-hidden="true" /> Stellergo Kit Test
                  </DropdownMenu.Item>}
                  <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => go('/admin/settings')} data-testid="link-admin-settings">
                    <Settings size={15} aria-hidden="true" /> Settings
                  </DropdownMenu.Item>
                  {canReadResource(user, 'activity_log') && <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => go('/admin/activity-logs')} data-testid="link-admin-activity-logs">
                    <ScrollText size={15} aria-hidden="true" /> Sessions &amp; Activity Logs
                  </DropdownMenu.Item>}
                  {canReadResource(user, 'download_log') && <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => go('/admin/download-logs')} data-testid="link-admin-download-logs">
                    <FileDown size={15} aria-hidden="true" /> Download Logs
                  </DropdownMenu.Item>}
                  {canReadResource(user, 'email_log') && <DropdownMenu.Item className="admin-dropdown__item" onSelect={() => go('/admin/email-logs')} data-testid="link-admin-email-logs">
                    <Mail size={15} aria-hidden="true" /> Email Logs
                  </DropdownMenu.Item>}
                  {!staff && <DropdownMenu.Separator className="admin-dropdown__separator" />}
                  <DropdownMenu.Item className="admin-dropdown__item admin-dropdown__item--danger" onSelect={() => void signOut()} data-testid="link-admin-sign-out">
                    <LogOut size={15} aria-hidden="true" /> Log Out
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </div>
          </DropdownMenu.Root>
          </div>
        </header>
        <main className="admin-content">
          <PortalBreadcrumbs user={user} data={breadcrumb} />
          <ActivityRecordingStatus />
          <AdminPageMetaContext.Provider value={setPageMeta}>
            {children}
          </AdminPageMetaContext.Provider>
        </main>
      </div>
    </div>
  );
}