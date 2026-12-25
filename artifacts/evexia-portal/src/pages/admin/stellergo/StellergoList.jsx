import { useResourceActions } from '../../../auth/useMasterActions.js';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { BookOpen, ChevronLeft, ChevronRight, Download, Eye, FileText, LoaderCircle, Pencil, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import { VisibilityDialog, visibilityLabel } from './Visibility.jsx';
import { useAdminDateFormatters } from '../../../components/admin/adminPreferences.js';
import AdminLayout from '../../../components/admin/AdminLayout.jsx';
import { getTemplatePdf, listTemplates } from '../../../services/stellergoTemplates.js';
import { downloadStoredStellergoPdf } from '../../../services/stellergoDocument.js';
import { BASE, stamp } from './shared.jsx';

const LIMIT = 10;

export default function StellergoList() {
  const [offset, setOffset] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState({ loading: true, error: '', items: [], total: 0 });
  const [downloads, setDownloads] = useState({});
  const [editing, setEditing] = useState(null);
  const controllers = useRef(new Set());
  const { timestamp } = useAdminDateFormatters();
  const can = useResourceActions('stellergo');

  useEffect(() => {
    const c = new AbortController();
    setState((s) => ({ ...s, loading: true, error: '' }));
    listTemplates({ limit: LIMIT, offset }, c.signal)
      .then((d) => { if (!c.signal.aborted) setState({ loading: false, error: '', items: d.items, total: d.total }); })
      .catch((e) => { if (!c.signal.aborted) setState({ loading: false, error: e.message || 'Templates could not be loaded.', items: [], total: 0 }); });
    return () => c.abort();
  }, [offset, nonce]);
  useEffect(() => () => { controllers.current.forEach((c) => c.abort()); }, []);

  const { loading, error, items, total } = state;
  async function download(t) {
    if (downloads[t.id]?.busy) return;
    const c = new AbortController(); controllers.current.add(c);
    setDownloads((d) => ({ ...d, [t.id]: { busy: true, error: '' } }));
    try {
      // Retained bytes of exactly the listed saved version; never re-rendered here.
      const blob = await getTemplatePdf(t.id, t.version, c.signal);
      if (c.signal.aborted) return;
      await downloadStoredStellergoPdf(t, blob);
      if (!c.signal.aborted) setDownloads((d) => ({ ...d, [t.id]: { busy: false, error: '' } }));
    } catch (e) {
      if (!c.signal.aborted) setDownloads((d) => ({ ...d, [t.id]: { busy: false, error: `${e.message || 'Stored PDF could not be downloaded.'} Retry, or open Preview to check its status.` } }));
    } finally { controllers.current.delete(c); }
  }

  return (
    <AdminLayout title="Stellergo Kit Test">
      <div className="stg">
        <div className="stg-head">
          <div>
            <h1>Stellergo Kit Test</h1>
          </div>
          <div className="stg-actions">
          <button type="button" className="admin-button admin-button--secondary stg-icon-btn" aria-label={loading ? 'Refreshing…' : 'Refresh'} title={loading ? 'Refreshing…' : 'Refresh'} aria-busy={loading || undefined} disabled={loading} onClick={() => setNonce((n) => n + 1)} data-testid="button-refresh-list"><RefreshCw size={17} className={loading ? 'stg-spin' : undefined} aria-hidden="true" /></button>
          <Link href={`${BASE}/allergens`} className="admin-button admin-button--secondary stg-icon-btn" aria-label="Allergen library" title="Allergen library" data-testid="link-allergen-library"><BookOpen size={17} aria-hidden="true" /></Link>
          {can.add && <Link href={`${BASE}/new`} className="admin-button stg-icon-btn" aria-label="Add template" title="Add template" data-testid="link-add-template"><Plus size={18} aria-hidden="true" /></Link>}
          </div>
        </div>
        <section className="admin-panel stg-section">
          {error ? (
            <div className="admin-empty" role="alert" data-testid="status-list-error">
              <strong>Templates could not be loaded</strong><p>{error}</p>
              <button type="button" className="admin-button stg-icon-btn" aria-label="Retry" title="Retry" onClick={() => setNonce((n) => n + 1)} data-testid="button-retry-list"><RotateCcw size={17} aria-hidden="true" /></button>
            </div>
          ) : !loading && !items.length && offset === 0 ? (
            <div className="admin-empty" data-testid="status-list-empty">
              <span className="admin-empty__icon"><FileText size={21} aria-hidden="true" /></span>
              <strong>No templates yet</strong>
              <p>Create the first blank report: choose three languages, then select authored allergens from the library.</p>
              {can.add && <Link href={`${BASE}/new`} className="admin-button stg-icon-btn" aria-label="Add template" title="Add template"><Plus size={18} aria-hidden="true" /></Link>}
            </div>
          ) : (
            <>
              <div className="admin-table-scroll" tabIndex={0} aria-label="Saved templates">
                <table className="admin-table stg-templates-table" aria-busy={loading || undefined}>
                  <thead><tr><th scope="col" data-col="serial">#</th><th scope="col" data-col="template">Template</th><th scope="col" data-col="languages">Languages</th><th scope="col" data-col="items">Items</th><th scope="col" data-col="version">Version</th><th scope="col" data-col="visibility">Visibility</th><th scope="col" data-col="actions"><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {loading ? Array.from({ length: 4 }, (_, n) => <tr key={n}>{Array.from({ length: 7 }, (__, m) => <td key={m}><div className="stg-skel" /></td>)}</tr>)
                      : items.map((t, n) => (
                        <tr key={t.id} data-testid={`row-template-${t.id}`}>
                          <td className="admin-table__serial" data-col="serial">{offset + n + 1}</td>
                          <td data-col="template"><div className="admin-table__name">{t.name}</div><div className="stg-meta">{t.heading}</div>{stamp(t, timestamp) && <div className="stg-meta">{stamp(t, timestamp)}</div>}</td>
                          <td data-col="languages"><div className="stg-langs">{t.languages.map((l, i) => <span key={l.id} className="stg-chip">{i + 1}. {l.name}</span>)}</div></td>
                          <td data-col="items">{t.items.length}</td>
                          <td data-col="version"><span className="stg-chip stg-chip--ver">v{t.version}</span></td>
                          <td data-col="visibility">{can.status ? <button type="button" className="admin-button admin-button--secondary stg-visibility-button" aria-label={`Change visibility of ${t.name}: ${visibilityLabel(t.visibility)}`}
                            title="Change visibility" onClick={() => setEditing(t)} data-testid={`button-visibility-${t.id}`}>{visibilityLabel(t.visibility)}</button> : visibilityLabel(t.visibility)}</td>
                          <td data-col="actions">
                            <div className="stg-row-actions">
                              <Link href={`${BASE}/${t.id}`} className="admin-button admin-button--secondary stg-icon-btn" aria-label="Preview" title="Preview" data-testid={`link-preview-${t.id}`}><Eye size={16} aria-hidden="true" /></Link>
                              {can.edit && <Link href={`${BASE}/${t.id}/edit`} className="admin-button admin-button--secondary stg-icon-btn" aria-label="Edit" title="Edit" data-testid={`link-edit-${t.id}`}><Pencil size={16} aria-hidden="true" /></Link>}
                              {t.pdf?.status === 'ready' ? can.export && (
                                <button type="button" className="admin-button admin-button--secondary stg-icon-btn" aria-label={downloads[t.id]?.busy ? 'Downloading…' : 'Download PDF'} title={downloads[t.id]?.busy ? 'Downloading…' : 'Download PDF'} aria-busy={downloads[t.id]?.busy || undefined} disabled={downloads[t.id]?.busy} onClick={() => download(t)} data-testid={`button-download-${t.id}`}>
                                  {downloads[t.id]?.busy ? <LoaderCircle size={16} className="stg-spin" aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
                                </button>
                              ) : (
                                <span className={`stg-chip${t.pdf?.status === 'failed' ? ' stg-chip--warn' : ''}`} data-testid={`status-pdf-${t.id}`}>{t.pdf?.status === 'failed' ? 'PDF failed' : 'PDF not generated'}</span>
                              )}
                            </div>
                            {downloads[t.id]?.error && <div className="stg-err" role="alert" style={{ textAlign: 'right', marginTop: 4 }}>{downloads[t.id].error}</div>}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <div className="stg-pager">
                <span className="stg-meta" data-testid="text-list-range">{total ? `${Math.min(offset + 1, total)}–${Math.min(offset + LIMIT, total)} of ${total}` : 'No templates on this page'}</span>
                <span className="stg-actions">
                  <button type="button" className="admin-button admin-button--secondary stg-icon-btn" aria-label="Previous" title="Previous" disabled={loading || offset === 0} onClick={() => setOffset((o) => Math.max(0, o - LIMIT))} data-testid="button-prev-page"><ChevronLeft size={18} aria-hidden="true" /></button>
                  <button type="button" className="admin-button admin-button--secondary stg-icon-btn" aria-label="Next" title="Next" disabled={loading || offset + LIMIT >= total} onClick={() => setOffset((o) => o + LIMIT)} data-testid="button-next-page"><ChevronRight size={18} aria-hidden="true" /></button>
                </span>
              </div>
            </>
          )}
        </section>
      </div>
      {editing && <VisibilityDialog template={editing} onClose={() => setEditing(null)} onSaved={(visibility) => {
        setState((s) => ({ ...s, items: s.items.map((t) => (t.id === editing.id ? { ...t, visibility } : t)) }));
        setEditing(null);
      }} />}
    </AdminLayout>
  );
}
