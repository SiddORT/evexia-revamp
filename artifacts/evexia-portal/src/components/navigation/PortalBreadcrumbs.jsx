import { createContext, useContext, useLayoutEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { isStaffIdentity, staffPathAllowed, canReadResource } from '../../auth/capabilities.js';
import { breadcrumbTrail } from './breadcrumbRoutes.js';
import './portalBreadcrumbs.css';

const RecordContext = createContext(null);

// The MR shell owns its trail even when shared order pages omit Admin chrome.
// Publication carries its route so a departed record cannot label the next one.
export function BreadcrumbRecordProvider({ children }) {
  const [record, setRecord] = useState(null);
  return <RecordContext.Provider value={{ record, setRecord }}>{children}</RecordContext.Provider>;
}

export function BreadcrumbRecord({ label, loading = false, editing = false }) {
  const [path] = useLocation();
  const { setRecord } = useContext(RecordContext);
  useLayoutEffect(() => {
    const record = { path, label, loading, editing };
    setRecord(record);
    return () => setRecord((current) => current === record ? null : current);
  }, [path, label, loading, editing, setRecord]);
  return null;
}

export default function PortalBreadcrumbs({ user, data, onNavigate }) {
  const [path] = useLocation();
  const context = useContext(RecordContext);
  const record = data || (context?.record?.path === path ? context.record : {});
  const trail = breadcrumbTrail(path, record);
  const workspace = path.startsWith('/mr/') ? '/mr/' : path.startsWith('/doctor/') ? '/doctor/' : '/admin';
  function permitted(href) {
    const sameRoute = href === path.replace(/\/+$/, '');
    // Settings has real, query-selected subsections. Its root ancestor clears
    // the selection through the same guarded link path as other navigation.
    if (!href || (sameRoute && !(href === '/admin/settings' && data?.section)) || !href.startsWith(workspace)) return false;
    if (workspace !== '/admin' || !isStaffIdentity(user)) return true;
    if (href === '/admin' && !canReadResource(user, 'dashboard')) return false;
    return staffPathAllowed(href, user);
  }
  return <nav className="portal-breadcrumbs" aria-label="Breadcrumb">
    <ol role="list">{trail.map(({ label, href }, index) => {
      const current = index === trail.length - 1;
      return <li key={`${index}-${href || ''}`}>
        {index > 0 && <span className="portal-breadcrumbs__separator" aria-hidden="true">›</span>}
        {!current && permitted(href) ? <Link href={href} onClick={onNavigate ? (event) => {
          if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onNavigate(href);
        } : undefined}>{label}</Link>
          : <span aria-current={current ? 'page' : undefined}>{label}</span>}
      </li>;
    })}</ol>
  </nav>;
}
