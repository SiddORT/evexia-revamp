import { useLocation } from 'wouter';
import './masterImportTabs.css';
import { EXCEL_TEMPLATES } from '../../services/mockExcelImport.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { MASTER_CATALOGUE, hasMasterPermission, isStaffIdentity, isSuperAdminIdentity } from '../../auth/capabilities.js';

// Headquarter uses authenticated server templates, not a mock import template.
const masters = [...Object.entries(EXCEL_TEMPLATES), ['product', { title: 'Product' }], ['language', { title: 'Language' }], ['symptom', { title: 'Symptom' }], ['headquarter', { title: 'Headquarter' }], ['patient', { title: 'Patient' }], ['vendor', { title: 'Vendor' }], ['sales-target', { title: 'Sales Target' }], ['opening-balance', { title: 'Opening Balance' }]];

export default function MasterImportTabs({ kind }) {
  const [, navigate] = useLocation();
  const { user } = useAdminSession();
  const allowed = (key) => !isStaffIdentity(user) || MASTER_CATALOGUE.some((master) =>
    master.import === key && hasMasterPermission(user, master.key, 'import'));
  return <nav className="excel-import__tabs" aria-label="Select a master for import">
    {isSuperAdminIdentity(user) && <button type="button" className={kind === 'pricing-rules' ? 'excel-import__tab excel-import__tab--active' : 'excel-import__tab'} aria-current={kind === 'pricing-rules' ? 'page' : undefined} onClick={() => navigate('/admin/masters/import/pricing-rules')}>Pricing Rules</button>}
    {allowed('product-category') && <button type="button" className={kind === 'product-category' ? 'excel-import__tab excel-import__tab--active' : 'excel-import__tab'} aria-current={kind === 'product-category' ? 'page' : undefined} onClick={() => navigate('/admin/masters/import/product-category')}>Allergen Category Master</button>}
    {allowed('allergen') && <button type="button" className={kind === 'allergen' ? 'excel-import__tab excel-import__tab--active' : 'excel-import__tab'} aria-current={kind === 'allergen' ? 'page' : undefined} onClick={() => navigate('/admin/masters/import/allergen')}>Allergen Master</button>}
    {allowed('hsn') && <button type="button" className={kind === 'hsn' ? 'excel-import__tab excel-import__tab--active' : 'excel-import__tab'} aria-current={kind === 'hsn' ? 'page' : undefined} data-testid="tab-import-hsn" onClick={() => navigate('/admin/masters/import/hsn')}>HSN Master</button>}
    {user?.identity_kind === 'super_admin' && <button type="button" className={kind === 'opening-stock' ? 'excel-import__tab excel-import__tab--active' : 'excel-import__tab'} aria-current={kind === 'opening-stock' ? 'page' : undefined} data-testid="tab-import-opening-stock" onClick={() => navigate('/admin/masters/opening-stock/import')}>Opening Stock</button>}
    {masters.filter(([key]) => allowed(key)).map(([key, item]) =>
      <button type="button" key={key} className={kind === key ? 'excel-import__tab excel-import__tab--active' : 'excel-import__tab'}
        aria-current={kind === key ? 'page' : undefined} onClick={() => navigate(`/admin/masters/import/${key}`)}>{item.title} Master</button>)}
  </nav>;
}
