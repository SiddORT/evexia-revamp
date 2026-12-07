import { ArrowUpRight, Boxes, BriefcaseBusiness, Building2, FlaskConical, Hash, HeartPulse, Layers, Landmark, Languages, MapPinned, Stethoscope, Target, Truck, Upload, UsersRound, Warehouse } from 'lucide-react';
import { Link as RouterLink, useLocation } from 'wouter';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { isStaffIdentity, staffPathAllowed, hasMasterPermission } from '../../auth/capabilities.js';

function Link(props) {
  const { user } = useAdminSession();
  return isStaffIdentity(user) && !staffPathAllowed(props.href, user) ? null : <RouterLink {...props} />;
}

export default function Masters() {
  const { user } = useAdminSession();
  const [, navigate] = useLocation();
  return (
    <AdminLayout title="Masters">
      <div className="admin-page-head">
        <div><h1>Masters</h1></div>
        {hasMasterPermission(user, 'zone', 'import') && <button type="button" className="admin-button admin-button--secondary" onClick={() => navigate('/admin/masters/import/zone')} data-testid="button-import-masters"><Upload size={16} aria-hidden="true" /> Import data</button>}
      </div>
      <div className="admin-panel">
        <Link href="/admin/masters/symptoms" className="admin-master-link" data-testid="link-master-symptoms">
          <span className="admin-master-link__icon"><HeartPulse size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Symptom Master</strong></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/zones" className="admin-master-link" data-testid="link-master-zones">
          <span className="admin-master-link__icon"><MapPinned size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Zone Master</strong><small>Manage the zones used within EVEXIA.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/languages" className="admin-master-link" data-testid="link-master-languages">
          <span className="admin-master-link__icon"><Languages size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Language Master</strong><small>Manage language names in shared server records.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/courier-partners" className="admin-master-link" data-testid="link-master-courier-partners">
          <span className="admin-master-link__icon"><Truck size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Courier Partner Master</strong><small>Manage shared courier partner records and authenticated audit history.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/designations" className="admin-master-link" data-testid="link-master-designations">
          <span className="admin-master-link__icon"><BriefcaseBusiness size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Designation Master</strong><small>Manage designation names, short names and status in shared server records.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/mrs" className="admin-master-link" data-testid="link-master-mrs">
          <span className="admin-master-link__icon"><UsersRound size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>MR Master</strong><small>Manage MR profiles and zone assignments in this browser.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/sales-targets" className="admin-master-link" data-testid="link-master-sales-targets">
          <span className="admin-master-link__icon"><Target size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Sales Target Master</strong><small>Set quarterly financial-year targets for each MR in this browser.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/doctors" className="admin-master-link" data-testid="link-master-doctors">
          <span className="admin-master-link__icon"><Stethoscope size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Doctor Master</strong><small>Manage doctor profiles and MR assignments in this browser.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/product-categories" className="admin-master-link" data-testid="link-master-product-categories">
          <span className="admin-master-link__icon"><Boxes size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Allergen Category Master</strong><small>Manage category names, descriptions and status.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/storage-locations" className="admin-master-link" data-testid="link-master-storage-locations">
          <span className="admin-master-link__icon"><Warehouse size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Storage Location Master</strong><small>Manage storage locations, addresses and availability in this browser.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/headquarters" className="admin-master-link" data-testid="link-master-headquarters">
          <span className="admin-master-link__icon"><Building2 size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Headquarter Master</strong><small>Manage HQ names, state codes and availability in this browser.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/products" className="admin-master-link" data-testid="link-master-products">
          <span className="admin-master-link__icon"><Layers size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Product Master</strong><small>Versioned allergen combos, independent prices and reviewed stock assembly.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/hsn" className="admin-master-link" data-testid="link-master-hsn">
          <span className="admin-master-link__icon"><Hash size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>HSN Master</strong><small>Map HSN codes to GST rates; one code per rate, shared on the server.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/allergens" className="admin-master-link" data-testid="link-master-allergens">
          <span className="admin-master-link__icon"><FlaskConical size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Allergen Master</strong><small>Manage product details, reference assignments and CSV records in this browser.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/vendors" className="admin-master-link" data-testid="link-master-vendors">
          <span className="admin-master-link__icon"><BriefcaseBusiness size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Vendor Master</strong><small>Manage browser-local vendor contacts and CSV records.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/patients" className="admin-master-link" data-testid="link-master-patients">
          <span className="admin-master-link__icon"><HeartPulse size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Patient Master</strong><small>Manage browser-local preview patients and CSV records.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/opening-stock" className="admin-master-link" data-testid="link-master-opening-stock">
          <span className="admin-master-link__icon"><Landmark size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Opening Stock</strong><small>Record pre-system physical stock with exact quantities and unit rates. Append-only.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
        <Link href="/admin/masters/opening-balances" className="admin-master-link" data-testid="link-master-opening-balances">
          <span className="admin-master-link__icon"><Landmark size={20} aria-hidden="true" /></span>
          <span className="admin-master-link__text"><strong>Opening Balance Master</strong><small>Maintain doctor balances by financial year, with CSV review and export.</small></span>
          <ArrowUpRight className="admin-master-link__arrow" size={19} aria-hidden="true" />
        </Link>
      </div>
    </AdminLayout>
  );
}