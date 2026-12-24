import { Link } from 'wouter';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { isSuperAdminIdentity } from '../../auth/capabilities.js';
import { REPORT_CATEGORIES } from '../../services/reportCatalogue.js';
import '../../components/admin/ReportLayout.css';
import './Reports.css';

export default function Reports() {
  const session = useAdminSession();
  const allowed = session.status === 'authenticated' && isSuperAdminIdentity(session.user);
  return <AdminLayout title="Reports">{allowed
    ? <div className="report-page reports-landing">
      <div className="admin-page-head"><div><h1>Reports</h1></div></div>
      {REPORT_CATEGORIES.map((category) => <section className="reports-landing__category" aria-labelledby={`reports-${category.id}`} key={category.id}>
        <h2 id={`reports-${category.id}`}>{category.label}</h2>
        <ul role="list">{category.reports.map(({ slug, name, href, Icon }) => <li key={slug}>
          <Link href={href} className="admin-panel reports-landing__card" data-testid={`card-report-${slug.replace('/', '-')}`}>
            <span className="reports-landing__icon"><Icon size={20} aria-hidden="true" /></span>
            <strong>{name}</strong>
          </Link>
        </li>)}</ul>
      </section>)}
    </div>
    : <section className="admin-panel report-state" role="alert">Access denied</section>}</AdminLayout>;
}
