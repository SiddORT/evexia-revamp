import AdminLayout from '../../components/admin/AdminLayout.jsx';
import Patient360 from '../../components/patient360/Patient360.jsx';

export default function Patient360Page({ id }) {
  return <AdminLayout title="Patient 360"><Patient360 key={id.toLowerCase()} id={id.toLowerCase()} role="admin" /></AdminLayout>;
}
