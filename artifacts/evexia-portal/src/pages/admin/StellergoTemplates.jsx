import { useRef } from 'react';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { isSuperAdminIdentity } from '../../auth/capabilities.js';
import AccessDenied from '../../components/admin/AccessDenied.jsx';
import StellergoList from './stellergo/StellergoList.jsx';
import StellergoEditor from './stellergo/StellergoEditor.jsx';
import StellergoPreview from './stellergo/StellergoPreview.jsx';
import AllergenLibrary from './stellergo/AllergenLibrary.jsx';
import AllergenEditor from './stellergo/AllergenEditor.jsx';
import LibraryImport from './stellergo/LibraryImport.jsx';
import './stellergo/stellergo.css';

// Super Admin only. While the outer AdminBoundary hides/locks the tree during a
// renewal (user temporarily null) we keep the last verified Super Admin for this
// component's lifetime only, so a dirty draft survives. Transport still checks
// real auth on every request. A different actual user replaces the key (remount,
// aborting in-flight work); a non-Super-Admin is refused and the retained user dropped.
export default function StellergoTemplates({ mode, id }) {
  const { user } = useAdminSession();
  const retained = useRef(null);
  if (user) retained.current = isSuperAdminIdentity(user) ? user : null;
  const active = user || retained.current;
  if (!active || !isSuperAdminIdentity(active)) {
    return <AccessDenied title="Stellergo Kit Test" message="Stellergo Kit Test templates are available to Super Admins only." />;
  }
  const key = `${active.id}:${mode}:${id || ''}`;
  if (mode === 'new') return <StellergoEditor key={key} />;
  if (mode === 'edit') return <StellergoEditor key={key} id={id} />;
  if (mode === 'allergens') return <AllergenLibrary key={key} />;
  if (mode === 'allergen-new') return <AllergenEditor key={key} />;
  if (mode === 'allergen-import') return <LibraryImport key={key} />;
  if (mode === 'allergen-edit') return <AllergenEditor key={key} id={id} />;
  if (mode === 'preview') return <StellergoPreview key={key} id={id} />;
  return <StellergoList key={key} />;
}
