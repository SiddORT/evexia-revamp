import { BadgeIndianRupee } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import SavedPricingRules from '../../components/admin/SavedPricingRules.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import '../../pricingRules.css';

export default function PricingRules() {
  const session = useAdminSession();
  const can = useResourceActions('pricing_rule');
  if (!can.mountedRead) {
    return <AdminLayout title="Pricing Rules"><div className="admin-empty" role="alert" data-testid="status-pricing-rules-denied">
      <BadgeIndianRupee size={21} aria-hidden="true" /><strong>Access is not available</strong>
      <p>Your saved role does not grant Pricing Rules access.</p>
    </div></AdminLayout>;
  }
  return <AdminLayout title="Pricing Rules"><div className="pricing-rules-page">
    <SavedPricingRules key={session.user?.id || 'signed-out'} />
  </div></AdminLayout>;
}
