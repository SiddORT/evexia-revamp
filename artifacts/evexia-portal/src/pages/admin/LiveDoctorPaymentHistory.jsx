import { Link } from 'wouter';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import useHistoryReference from '../../hooks/useHistoryReference.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { canViewMaster } from '../../auth/capabilities.js';

export default function LiveDoctorPaymentHistory({ id }) {
  const { record: doctor, loading, error, retry } = useHistoryReference('doctors', id);
  const mayOpenMaster = canViewMaster(useAdminSession().user, 'doctor');
  return <AdminLayout title="Payment History" breadcrumb={{ label: !error ? doctor?.name : undefined, loading }}>
    <div className="admin-page-head"><div><h1>Payment History</h1></div>
      {mayOpenMaster && <Link href="/admin/masters/doctors" className="admin-button admin-button--secondary" data-testid="link-back-doctor-master">Back to Doctor Master</Link>}</div>
    <section className="admin-panel" style={{ padding: 24 }}>
      {loading ? <p role="status">Loading doctor…</p> : error ? <><p role="alert">{error}</p><button className="admin-button" type="button" onClick={retry}>Retry</button></> : doctor && <>
        <h2 data-testid="text-payment-doctor-name">{doctor.name}</h2><p>{doctor.registrationNumber} · {doctor.clinicName || 'No clinic specified'}</p>
        <p role="note" data-testid="text-payments-demo-notice">No live payment ledger is connected. Browser-local demonstration payments and opening balances are separate and are never matched to this server Doctor ID.</p>
        <p data-testid="status-doctor-payments-empty">No live payment history is available.</p>
      </>}
    </section>
  </AdminLayout>;
}
