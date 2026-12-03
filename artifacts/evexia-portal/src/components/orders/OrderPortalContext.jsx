import { createContext, useContext, useEffect, useState } from 'react';
import { Link } from 'wouter';
import AdminLayout from '../admin/AdminLayout.jsx';
import { contactReadScope, getSession } from '../../auth/adminSession.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { request } from '../../services/serverImmunotherapy.js';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { canEditSavedOrder, canManageKitsParking } from '../../auth/capabilities.js';
import './orderActions.css';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import { registerEligibilityConfirmation } from '../../services/orderFreshness.js';
import { BreadcrumbRecord } from '../navigation/PortalBreadcrumbs.jsx';

const Context = createContext({ portal: 'admin', mr: null });
export const useOrderPortal = () => useContext(Context);
export const useOrderBase = (kind) => `/${useOrderPortal().portal}/orders/${kind}`;
export function useOrderActions(kind) {
  const { portal } = useOrderPortal();
  const capabilities = useResourceActions(kind);
  const { user } = useAdminSession();
  if (portal !== 'mr') return { ...capabilities, cancel: capabilities.cancel && capabilities.read, documents: capabilities.protected,
    canEditRecord: order => canEditSavedOrder(user, kind, order),
    canManageParking: order => canManageKitsParking(user, order) };
  // MR routes retain their existing ownership-scoped service authorization.
  // They never inherit staff or protected-administration authority.
  return { ...Object.fromEntries(Object.keys(capabilities).map((action) => [action, !['protected', 'cancel'].includes(action)])), documents: true,
    canEditRecord: order => Boolean(order?.mrEditable), canManageParking: () => false };
}

// MRWorkspace owns the shell and account-keyed lifetime; do not nest Admin chrome.
export default function OrderPortalLayout(props) {
  const { portal } = useOrderPortal();
  return portal === 'mr' ? <><BreadcrumbRecord {...props.breadcrumb} />{props.children}</> : <AdminLayout {...props} />;
}

export function MROrderBoundary({ children }) {
  const { user } = useAdminSession();
  const confirm = usePlatformConfirm();
  useEffect(() => registerEligibilityConfirmation(confirm), [confirm]);
  const scope = contactReadScope(user);
  const [mr, setMr] = useState(null), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const expected = getSession().user?.mr_id;
    setMr(null); setError('');
    request('/references/mrs', { params: { selected: expected }, signal: controller.signal })
      .then((data) => {
        const identity = data.items.find((item) => item.id === expected);
        if (!identity || data.items.some((item) => item.id !== expected)) throw new Error('Your saved MR identity is unavailable. Ask an administrator to review your MR assignment.');
        setMr(identity);
      }).catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [revision, scope]);
  if (!mr) return <><BreadcrumbRecord loading={!error} /><section className="mrw-card"><h1>{error ? 'MR orders unavailable' : 'Loading your MR identity…'}</h1>
    {error ? <><p role="alert">{error}</p><button type="button" className="admin-button" onClick={() => setRevision((n) => n + 1)}>Retry</button></> : <p role="status">Checking your saved MR assignment.</p>}
    <Link href="/mr/home">Back to dashboard</Link></section></>;
  return <Context.Provider value={{ portal: 'mr', mr }}>{children}</Context.Provider>;
}
