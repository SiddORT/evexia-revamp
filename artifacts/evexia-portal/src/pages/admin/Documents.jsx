import { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, FileText, RefreshCw } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import AccessDenied from '../../components/admin/AccessDenied.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { documents } from '../../documents/library.js';
import './documents.css';

function DocumentCard({ doc }) {
  const can = useResourceActions('document');
  const [feedback, setFeedback] = useState({ status: 'idle', action: null, error: '' });
  const mounted = useRef(false);
  const busy = useRef(false);
  const controller = useRef(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, []);

  async function run(action) {
    if (busy.current) return;
    busy.current = true;
    controller.current = new AbortController();
    setFeedback({ status: 'preparing', action, error: '' });
    try {
      await doc.pdf[action]({ signal: controller.current.signal });
      if (mounted.current) setFeedback({ status: 'done', action, error: '' });
    } catch (error) {
      if (mounted.current) setFeedback({ status: 'error', action, error: error?.message || 'The PDF could not be prepared. Please retry.' });
    } finally {
      busy.current = false;
    }
  }

  const preparing = feedback.status === 'preparing';
  const statusId = `document-status-${doc.id}`;
  return (
    <li className="admin-panel admin-docs__doc" data-testid={`card-document-${doc.id}`}>
      <article aria-labelledby={`doc-${doc.id}`}>
        <header className="admin-docs__head">
          <span className="admin-docs__badge" aria-hidden="true"><FileText size={20} /></span>
          <div className="admin-docs__titles">
            <h2 id={`doc-${doc.id}`} data-testid={`text-document-title-${doc.id}`}>{doc.title}</h2>
            {doc.revision && <p className="admin-docs__rev" data-testid={`text-document-revision-${doc.id}`}>Revision {doc.revision}</p>}
          </div>
        </header>
        <p className="admin-docs__description">{doc.description}</p>
        <p className="admin-docs__hint" id={`document-hint-${doc.id}`}>PDF · View opens in a new tab</p>
        <div className="admin-docs__actions" aria-busy={preparing}>
          <button type="button" className="admin-button" onClick={() => run('view')} disabled={preparing || !can.view}
            aria-label={`View ${doc.title} PDF (opens in a new tab)`} aria-describedby={`document-hint-${doc.id} ${statusId}`} data-testid={`button-view-${doc.id}`}>
            {preparing && feedback.action === 'view' ? <RefreshCw size={15} className="admin-docs__spin" aria-hidden="true" /> : <ExternalLink size={15} aria-hidden="true" />}
            View
          </button>
          <button type="button" className="admin-button admin-button--secondary" onClick={() => run('download')} disabled={preparing || !can.download}
            aria-label={`Download PDF: ${doc.title}`} aria-describedby={statusId} data-testid={`button-download-${doc.id}`}>
            {preparing && feedback.action === 'download' ? <RefreshCw size={15} className="admin-docs__spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
            Download PDF
          </button>
        </div>
        <div id={statusId} role="status" aria-live="polite" aria-atomic="true" data-testid={`status-document-${doc.id}`}>
          {preparing && <p className="admin-feedback admin-docs__feedback">Preparing {doc.title} PDF{feedback.action === 'view' ? ' for the new tab.' : '. Your download will start shortly.'}</p>}
          {feedback.status === 'done' && <p className="admin-feedback admin-docs__feedback admin-docs__feedback--ok">{feedback.action === 'view' ? 'PDF opened in its separate tab. If already open, that tab was selected.' : 'PDF prepared. Check your browser downloads.'}</p>}
        </div>
        {feedback.status === 'error' && (
          <div className="admin-feedback admin-feedback--error admin-docs__feedback admin-docs__error" role="alert" data-testid={`status-document-error-${doc.id}`}>
            <span>{feedback.error}</span>
            <button type="button" className="admin-button admin-button--secondary" onClick={() => run(feedback.action)}
              aria-label={`Retry ${feedback.action === 'view' ? 'viewing' : 'downloading'} ${doc.title} PDF`} data-testid={`button-retry-${feedback.action}-${doc.id}`}>Retry {feedback.action === 'view' ? 'View' : 'Download PDF'}</button>
          </div>
        )}
      </article>
    </li>
  );
}

export default function Documents() {
  const can = useResourceActions('document');
  const { user } = useAdminSession();
  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Documents | EVEXIA Portal';
    return () => { document.title = previousTitle; };
  }, []);

  if (!can.mountedRead) return <AccessDenied title="Documents" heading="Documents access is not granted" testId="status-documents-denied" message="A saved Documents permission is required." />;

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
        {documents.map((doc) => <DocumentCard key={doc.id} doc={doc} />)}
      </ol>
    </AdminLayout>
  );
}
