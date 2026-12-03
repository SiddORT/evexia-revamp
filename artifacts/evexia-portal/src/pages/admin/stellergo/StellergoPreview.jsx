import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { Download, Pencil, Printer } from 'lucide-react';
import AdminLayout from '../../../components/admin/AdminLayout.jsx';
import { getTemplate } from '../../../services/stellergoTemplates.js';
import { downloadStellergoDocument, prepareStellergoDocument, printStellergoDocument } from '../../../services/stellergoDocument.js';
import { BASE, SavedSummary } from './shared.jsx';

// Prepared, immutable page images from the saved template only.
function PreparedPages({ document: doc }) {
  return (
    <div className="stg-pages" aria-label="Prepared document pages">
      {doc.pages.map((src, n) => (
        <figure key={n}>
          <img src={src} alt={`Page ${n + 1} of ${doc.pages.length}: ${doc.template.heading}${n === 0 ? ', blank patient and reporting cover fields' : ', multilingual test table with blank result cells'}`} data-testid={`img-page-${n + 1}`} />
          <figcaption>Page {n + 1} of {doc.pages.length}</figcaption>
        </figure>
      ))}
    </div>
  );
}

export default function StellergoPreview({ id }) {
  const [latest, setLatest] = useState(null);
  const [version, setVersion] = useState(null);
  const [nonce, setNonce] = useState(0);
  const [versionInput, setVersionInput] = useState('');
  const [state, setState] = useState({ loading: true, error: '', doc: null });
  const [action, setAction] = useState({ busy: '', error: '' });

  useEffect(() => {
    const c = new AbortController();
    setState({ loading: true, error: '', doc: null }); setAction({ busy: '', error: '' });
    (async () => {
      const saved = await getTemplate(id, c.signal, version || undefined);
      if (c.signal.aborted) return;
      if (!version) setLatest(saved.version);
      const doc = await prepareStellergoDocument(saved, c.signal);
      if (!c.signal.aborted) setState({ loading: false, error: '', doc });
    })().catch((e) => { if (!c.signal.aborted) setState({ loading: false, error: e.message || 'The document could not be prepared.', doc: null }); });
    return () => c.abort();
  }, [id, version, nonce]);

  async function run(kind) {
    if (action.busy || !state.doc) return;
    setAction({ busy: kind, error: '' });
    try { await (kind === 'print' ? printStellergoDocument(state.doc) : downloadStellergoDocument(state.doc)); setAction({ busy: '', error: '' }); }
    catch (e) { setAction({ busy: '', error: e.message || `${kind === 'print' ? 'Printing' : 'Download'} failed.` }); }
  }

  const t = state.doc?.template;
  const wanted = Number(versionInput);
  const versionValid = Number.isSafeInteger(wanted) && wanted >= 1 && !!latest && wanted <= latest;
  function viewVersion(event) {
    event.preventDefault();
    if (!versionValid || state.loading) return;
    setVersion(wanted === latest ? null : wanted);
  }
  return (
    <AdminLayout title="Stellergo Kit Test" breadcrumb={{ label: t?.name || '', loading: state.loading && !t }}>
      <div className="stg">
        <div className="stg-head">
          <div>
            <h1>{t?.name || 'Template preview'}</h1>
            <p>Exactly what prints and downloads. Prepared from the saved version, never from an unsaved draft.</p>
          </div>
          <div className="stg-actions">
            {latest && <form className="stg-version stg-actions" onSubmit={viewVersion} aria-label="Choose saved version">
              <span className="stg-meta">Showing v{t?.version ?? version ?? latest} of {latest}</span>
              <label className="stg-meta">Version{' '}
                <input type="number" inputMode="numeric" min={1} max={latest} step={1} value={versionInput} placeholder={String(latest)} style={{ width: 72 }}
                  onChange={(e) => setVersionInput(e.target.value)} disabled={state.loading} aria-invalid={(versionInput !== '' && !versionValid) || undefined} data-testid="input-version" />
              </label>
              <button type="submit" className="admin-button admin-button--secondary" disabled={!versionValid || state.loading} data-testid="button-view-version">View</button>
              {version && <button type="button" className="admin-button admin-button--secondary" disabled={state.loading} onClick={() => { setVersion(null); setVersionInput(''); }} data-testid="button-view-latest">Latest</button>}
            </form>}
            <Link href={`${BASE}/${id}/edit`} className="admin-button admin-button--secondary" data-testid="link-edit-template"><Pencil size={14} aria-hidden="true" /> Edit latest</Link>
            <button type="button" className="admin-button admin-button--secondary" disabled={!state.doc || !!action.busy} onClick={() => run('print')} data-testid="button-print"><Printer size={14} aria-hidden="true" /> {action.busy === 'print' ? 'Opening print…' : 'Print'}</button>
            <button type="button" className="admin-button" disabled={!state.doc || !!action.busy} onClick={() => run('download')} data-testid="button-download-pdf"><Download size={14} aria-hidden="true" /> {action.busy === 'download' ? 'Preparing PDF…' : 'Download PDF'}</button>
          </div>
        </div>
        {action.error && <div className="admin-feedback admin-feedback--error" role="alert">{action.error}</div>}
        {state.error ? (
          <div className="admin-empty" role="alert" data-testid="status-preview-error">
            <strong>Document not prepared</strong>
            <p>{state.error} If a photograph or font is missing, re-upload the photograph in the editor or check the connection, then retry.</p>
            <div className="stg-actions">
              <button type="button" className="admin-button" onClick={() => setNonce((n) => n + 1)} data-testid="button-retry-preview">Retry</button>
              <Link href={`${BASE}/${id}/edit`} className="admin-button admin-button--secondary">Open editor</Link>
            </div>
          </div>
        ) : state.loading ? (
          <div className="stg-doc" aria-busy="true"><div className="stg-pages"><div className="stg-skel" style={{ width: 'min(100%, 720px)', height: 600 }} /></div><div className="stg-section stg-section__body"><div className="stg-skel" /><div className="stg-skel" /><div className="stg-skel" /></div></div>
        ) : (
          <div className="stg-doc">
            <PreparedPages document={state.doc} />
            <aside className="stg-aside">
              <section className="stg-section"><header><h2>Saved template</h2></header><div className="stg-section__body"><SavedSummary template={t} /></div></section>
            </aside>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
