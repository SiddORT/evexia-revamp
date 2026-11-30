import { useRef } from 'react';
import { useAdminSession } from './AdminBoundary.jsx';
import { hasMasterPermission, isSuperAdminIdentity, PERMISSION_MODULES, hasCapability, canReadResource } from './capabilities.js';

export function useMasterActions(resource) {
  const { user } = useAdminSession();
  return Object.fromEntries([
    ...['view', 'add', 'edit', 'delete', 'import', 'export'].map((action) =>
      [action, hasMasterPermission(user, resource, action)]),
    ['read', canReadResource(user, resource)], ['protected', isSuperAdminIdentity(user)],
  ]);
}

export function useResourceActions(resource, entryAction = null) {
  const { user } = useAdminSession();
  const retained = useRef(null);
  const read = entryAction ? hasCapability(user, resource, entryAction) : canReadResource(user, resource);
  const scope = `${resource}:${entryAction || 'read'}`;
  const owner = user?.id || retained.current?.owner;
  // A temporarily missing identity is not a new owner. AdminBoundary hides and
  // disables the retained subtree while sign-in is restored; do not destroy
  // its editor before that boundary can preserve it.
  if (retained.current?.owner !== owner || retained.current?.scope !== scope) retained.current = { owner, scope, read };
  else if (read) retained.current.read = true;
  const actions = PERMISSION_MODULES.flatMap((module) => module.resources).find((item) => item.key === resource)?.actions || [];
  return Object.fromEntries([
    ...actions.map((action) => [action, hasCapability(user, resource, action)]),
    // mountedRead only retains an already-mounted editor's local draft. It is
    // never used by transport, fresh operations or direct-route authorization.
    ['read', read], ['mountedRead', retained.current.read], ['protected', isSuperAdminIdentity(user)],
  ]);
}
