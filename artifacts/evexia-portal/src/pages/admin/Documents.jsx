import { useEffect, useRef, useState } from 'react';
import { Download, FileText, RefreshCw } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import AccessDenied from '../../components/admin/AccessDenied.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { isSuperAdminIdentity } from '../../auth/capabilities.js';
import { dashboardCalculations } from '../../documents/dashboardCalculations.js';
import { downloadDashboardCalculations } from '../../services/dashboardCalculationsPdf.js';
import './documents.css';

function GuideSection({ section }) {
  const headingId = `doc-section-${section.id}`;
  return (
    <section className="admin-docs__section" aria-labelledby={headingId} id={`section-${section.id}`} data-testid={`section-${section.id}`}>
      <h3 id={headingId} tabIndex={-1}>{section.title}</h3>
      {(section.paragraphs || []).map((text, i) => <p key={i}>{text}</p>)}
      {section.items?.length > 0 && (
        <dl className="admin-docs__items">
          {section.items.map((item, i) => (
            <div key={i}><dt>{item.title}</dt><dd>{item.text}</dd></div>
          ))}
        </dl>
      )}
      {section.table && (
        <div className="admin-table-scroll admin-docs__table-scroll" tabIndex={0} role="region" aria-label={`${section.title} table`}>
          <table className="admin-docs__table">
            <caption className="admin-docs__sr">{section.title}</caption>
            <thead><tr>{section.table.columns.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr></thead>
            <tbody>
              {section.table.rows.map((row, r) => (
                <tr key={r}>{row.map((cell, c) => c === 0 ? <th key={c} scope="row">{cell}</th> : <td key={c}>{cell}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function Documents() {
  const { user } = useAdminSession();
  const [status, setStatus] = useState('idle'); // idle | preparing | done | error
  const [error, setError] = useState('');
  const mounted = useRef(true);
  const busy = useRef(false);
  const controller = useRef(null);
  useEffect(() => {
    mounted.current = true;
    const previousTitle = document.title;
    document.title = 'Documents | EVEXIA Portal';
    return () => {
      mounted.current = false;
      controller.current?.abort();
      document.title = previousTitle;
    };
  }, []);

  if (!isSuperAdminIdentity(user)) return <AccessDenied title="Documents" heading="Documents are restricted" testId="status-documents-denied" message="Only the Super Admin can read and download workspace documents." />;

  const doc = dashboardCalculations;
  const sections = doc.sections || [];

  async function download() {
    if (busy.current) return;
    busy.current = true;
    controller.current = new AbortController();
    setStatus('preparing'); setError('');
    try {
      await downloadDashboardCalculations({ signal: controller.current.signal });
      if (mounted.current) setStatus('done');
    } catch (err) {
      if (mounted.current) { setStatus('error'); setError(err?.message || 'The PDF could not be prepared.'); }
    } finally {
      busy.current = false;
    }
  }

  const preparing = status === 'preparing';

  return (
    <AdminLayout title="Documents">
      <div className="admin-page-head">
        <div>
          <p className="admin-page-head__eyebrow">Reference library</p>
          <h1>Documents</h1>
          <p className="admin-page-head__description">Written explanations of how saved data becomes the figures you see.</p>
        </div>
      </div>

      <ol className="admin-docs__list" aria-label="Available documents">
        <li className="admin-panel admin-docs__doc">
          <article aria-labelledby="doc-dashboard-calculations">
            <header className="admin-docs__head">
              <span className="admin-docs__badge" aria-hidden="true"><FileText size={20} /></span>
              <div className="admin-docs__titles">
                <h2 id="doc-dashboard-calculations" data-testid="text-document-title"><span className="admin-docs__index">1.</span> {doc.title}</h2>
                {doc.revision && <p className="admin-docs__rev" data-testid="text-document-revision">Revision {doc.revision}</p>}
              </div>
              <button type="button" className="admin-button" onClick={download} disabled={preparing} aria-busy={preparing} data-testid="button-download-dashboard-calculations">
                {preparing ? <RefreshCw size={15} className="admin-docs__spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
                {preparing ? 'Preparing PDF' : 'Download PDF'}
              </button>
            </header>

            <div aria-live="polite" role="status" data-testid="status-document-download">
              {preparing && <p className="admin-feedback admin-docs__feedback">Preparing the PDF. Your download will start shortly.</p>}
              {status === 'done' && <p className="admin-feedback admin-docs__feedback admin-docs__feedback--ok">PDF prepared. Check your browser downloads.</p>}
            </div>
            {status === 'error' && (
              <div className="admin-feedback admin-feedback--error admin-docs__feedback admin-docs__error" role="alert" data-testid="status-document-error">
                <span>{error}</span>
                <button type="button" className="admin-button admin-button--secondary" onClick={download} data-testid="button-retry-download">Retry</button>
              </div>
            )}

            {doc.intro && <p className="admin-docs__intro">{doc.intro}</p>}

            {sections.length > 0 && (
              <nav className="admin-docs__toc" aria-label="Sections in this document">
                <p className="admin-docs__toc-label">Contents</p>
                <ol>
                  {sections.map((s) => (
                    <li key={s.id}><a href={`#section-${s.id}`} onClick={(e) => { e.preventDefault(); const el = document.getElementById(`section-${s.id}`); el?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }); el?.querySelector('h3')?.focus({ preventScroll: true }); }} data-testid={`link-section-${s.id}`}>{s.title}</a></li>
                  ))}
                </ol>
              </nav>
            )}

            <div className="admin-docs__body">
              {sections.map((s) => <GuideSection key={s.id} section={s} />)}
            </div>
          </article>
        </li>
      </ol>
    </AdminLayout>
  );
}
