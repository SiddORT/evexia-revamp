import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'wouter';
import { isStaffIdentity, staffPathAllowed } from './capabilities.js';
import { getSession, subscribeSession, verifySession } from './adminSession.js';
import PortalLoader from '../components/PortalLoader.jsx';
import { useAdminPreferences } from '../components/admin/adminPreferences.js';
import MasterRecordAccess from './MasterRecordAccess.jsx';
import DraftSignIn from './DraftSignIn.jsx';
import SessionRecoveryCard from './SessionRecoveryCard.jsx';
import { AdminShell } from '../components/admin/AdminLayout.jsx';

export function useAdminSession() {
  return useSyncExternalStore(subscribeSession, getSession, getSession);
}

export function useMountedAdminOwner() {
  const { user } = useAdminSession();
  const retained = useRef(user?.id);
  if (user?.id) retained.current = user.id;
  // Identity renewal may briefly remove user. This is UI lifetime only, never
  // authority to read or save; a known different account replaces the owner.
  return retained.current;
}

export default function AdminBoundary({ children }) {
  const [path, navigate] = useLocation();
  const session = useAdminSession();
  const { theme, appearance } = useAdminPreferences();
  const protectedPath = (path === '/admin' || path.startsWith('/admin/')) && path !== '/admin/login';
  const [verifiedPath, setVerifiedPath] = useState(null);
  const staffBlocked = Boolean(isStaffIdentity(session.user) && !staffPathAllowed(path, session.user));
  const mountedAccess = useRef(null);
  if (!protectedPath) {
    mountedAccess.current = null;
  } else if (verifiedPath === path && session.status === 'authenticated' && !staffBlocked) {
    mountedAccess.current = { path, owner: session.user?.id, user: session.user };
  }
  const preservingDraft = mountedAccess.current?.path === path
    && (!session.user || mountedAccess.current?.owner === session.user.id);
  useEffect(() => {
    if (!protectedPath) {
      setVerifiedPath(null);
      return;
    }
    let active = true;
    void verifySession(false, 'admin').then(() => { if (active) setVerifiedPath(path); });
    return () => { active = false; };
  }, [path, protectedPath]);
  useEffect(() => {
    if (protectedPath && verifiedPath === path && session.status === 'anonymous' && !preservingDraft) {
      // Session notices remain in module memory, never in the return URL.
      // Initial signed-out routes have no retained owner or draft.
      navigate(`/admin/login?returnTo=${encodeURIComponent(path)}`, { replace: true });
    }
  }, [path, protectedPath, verifiedPath, session.status, preservingDraft, navigate]);
  if (!protectedPath) return children;
  const authorized = verifiedPath === path && session.status === 'authenticated';
  const keepMounted = verifiedPath === path && (preservingDraft
    || ['authenticated', 'renewing', 'renewal-error'].includes(session.status));
  const mountedUser = session.user || mountedAccess.current?.user;
  const failed = session.status === 'error' || session.status === 'renewal-error';
  const routeTransitioning = !authorized && !preservingDraft && !staffBlocked
    && Boolean(session.user?.id)
    && (session.status === 'authenticated'
      || (session.status === 'renewing' && mountedAccess.current?.owner === session.user.id));
  const shellUser = (((authorized && !staffBlocked) || routeTransitioning) && session.user?.id)
    ? session.user
    : (keepMounted && (!staffBlocked || preservingDraft) && mountedUser?.id ? mountedUser : null);
  const shellLocked = (!authorized && !routeTransitioning) || staffBlocked;
  return (
    <>
      {/* Same-route renewal hides and disables the already-verified subtree
          without discarding drafts. Initial/denied routes never mount it. */}
      <div hidden={shellLocked} inert={shellLocked ? true : undefined} data-testid="admin-session-content">
        {shellUser ? (
          <AdminShell key={shellUser.id} user={shellUser} active={authorized && !staffBlocked}>
            {keepMounted && (!staffBlocked || preservingDraft)
              ? <MasterRecordAccess key={`${path}/${mountedUser?.id}`} path={path} user={mountedUser}>{children}</MasterRecordAccess>
              : routeTransitioning
                ? <div className="portal-loading-page portal-loading-page--inline" data-admin-theme={theme} data-admin-appearance={appearance}><PortalLoader label="Checking Admin access…" /></div>
                : null}
          </AdminShell>
        ) : null}
      </div>
      {authorized && staffBlocked && (
        <main className="entry-theme session-recovery-page" data-admin-theme={theme} data-admin-appearance={appearance}>
          <SessionRecoveryCard title="Access is not available" message="Your current saved role does not allow this page.">
            {preservingDraft && <p className="session-recovery-guidance">Your previous workspace remains hidden and locked in this tab. It can return only after access is restored. Reloading or leaving discards it.</p>}
            <div className="session-recovery-actions">
              <button className="session-recovery-action" onClick={() => void verifySession(false, 'admin')}>Check saved access</button>
              <button className="session-recovery-action session-recovery-action--secondary" onClick={() => navigate('/admin')}>Go to allowed workspace</button>
            </div>
          </SessionRecoveryCard>
        </main>
      )}
      {!authorized && !routeTransitioning && (
        <main className="entry-theme session-recovery-page" data-admin-theme={theme} data-admin-appearance={appearance}>
          {preservingDraft && ['anonymous', 'checking'].includes(session.status) ? <DraftSignIn session={session} /> : failed ? (
            <SessionRecoveryCard title="Unable to verify access" message={session.message || 'Session verification is temporarily unavailable. Please try again.'}>
              {preservingDraft && <p className="session-recovery-guidance">Your workspace remains hidden and locked in this tab while access is unconfirmed. Avoid reloading or leaving if you have unsaved work.</p>}
              <button className="session-recovery-action" onClick={() => void verifySession(false, 'admin')}>Retry session verification</button>
            </SessionRecoveryCard>
          ) : <PortalLoader label={session.status === 'renewing' ? 'Renewing Admin access…' : 'Checking Admin access…'} />}
        </main>
      )}
    </>
  );
}