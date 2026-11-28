import { useEffect } from 'react';
import { useLocation, useSearch } from 'wouter';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import AccessDenied from '../../components/admin/AccessDenied.jsx';
import DashboardContent from '../../components/admin/dashboard/DashboardContent.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { MASTER_CATALOGUE, canViewMaster, isStaffIdentity, staffPathAllowed } from '../../auth/capabilities.js';
import { outstandingInputs } from '../../services/adminOutstandingReport.js';
import { sessionEpoch } from '../../auth/adminSession.js';

export default function Dashboard() {
  const { user } = useAdminSession();
  const queryString = useSearch();
  const [, navigate] = useLocation();
  const staff = isStaffIdentity(user);
  const firstMaster = MASTER_CATALOGUE.find((master) => canViewMaster(user, master.key));
  const destination = firstMaster ? (firstMaster.key === 'language' ? '/admin/languages' : `/admin/masters/${firstMaster.path}`)
    : ['/admin/inventory/purchase-orders', '/admin/inventory/purchase-received', '/admin/inventory/move-stocks',
      '/admin/inventory/stock-status', '/admin/orders/immunotherapy', '/admin/orders/spt',
      '/admin/orders/kits-consumables', '/admin/orders/lupin', '/admin/staff', '/admin/staff-access',
      '/admin/roles-permissions'].find((path) => staffPathAllowed(path, user));
  useEffect(() => { if (staff && destination) navigate(destination, { replace: true }); }, [staff, destination, navigate]);
  if (staff) return destination ? null : <AccessDenied title="Workspace" heading="No workspace permissions assigned" testId="status-no-workspace-access" message="Your account can sign in, but its saved role has no approved workspace permissions. Ask a Super Admin to update your role." />;
  return (
    <AdminLayout title="Dashboard">
      <DashboardContent key={`${user?.id}/${sessionEpoch()}/${queryString}`} inputs={outstandingInputs(queryString)} />
    </AdminLayout>
  );
}