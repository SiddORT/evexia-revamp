import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { hasCapability } from '../../auth/capabilities.js';
import { REPORT_SLUG_RESOURCES } from '../../auth/reportCapabilities.js';

// View opens a report; its export controls need the report's own Export grant.
export default function ReportExportGate({ slug, children }) {
  const { user } = useAdminSession();
  return hasCapability(user, REPORT_SLUG_RESOURCES[slug], 'export') ? children : null;
}
