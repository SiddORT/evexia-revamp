import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { Download, FileCheck, Pencil, Printer, RefreshCw } from 'lucide-react';
import AdminLayout from '../../../components/admin/AdminLayout.jsx';
import { getTemplate, getTemplatePdf, recordPdfFailure, uploadTemplatePdf } from '../../../services/stellergoTemplates.js';
import { downloadStoredStellergoPdf, prepareStellergoDocument, printStellergoDocument, printStoredStellergoPdf, renderStellergoPdf } from '../../../services/stellergoDocument.js';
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

const PDF_LABEL = { ready: 'Stored PDF ready', failed: 'Generation failed', pending: 'Not generated yet' };

// Retained PDF lifecycle for one saved immutable version.
function PdfPanel({ template: t, doc, prepError, stored: storedBlob, onTemplate, onPrepared }) {
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState({ kind: '', text: '' });
  const busyRef = useRef(false);
  const operation = useRef(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; operation.current?.abort(); };
  }, []);
  const status = t.pdf?.status || 'pending';

  async function generate() {
    if (busyRef.current || status === 'ready') return;
    busyRef.current = true; setBusy('generate'); setMessage({ kind: '', text: '' });
    const controller = new AbortController();
    operation.current = controller;
    let blob;
    try {
      let prepared = doc;
      if (!prepared) {
        // Explicit attempt: prepare this exact saved version again.
        prepared = await prepareStellergoDocument(t, controller.signal);
        controller.signal.throwIfAborted();
        onPrepared(prepared);
      }
      blob = renderStellergoPdf(prepared);
      if (blob.size > 10 * 1024 * 1024) throw Object.assign(new Error('The rendered PDF exceeds 10 MiB.'), { renderFault: true });
    } catch (e) {
      if (!alive.current || controller.signal.aborted) return;
      if (!e?.renderFault) {
        // Photo/font download, session or connection problems are transient: nothing is recorded.
        setMessage({ kind: 'error', text: `${e?.message || 'The PDF could not be prepared.'} This looks temporary, so no failure was recorded. Check the connection and retry.` });
        busyRef.current = false; setBusy(''); return;
      }
      // Definite renderer failure: record it (server keeps the first ready result if one exists).
      try {
        const updated = await recordPdfFailure(t, controller.signal);
        if (!alive.current) return;
        onTemplate(updated);
        setMessage(updated.pdf?.status === 'ready'
          ? { kind: 'ok', text: 'Another request already stored this PDF. The retained file is ready and was not changed.' }
          : { kind: 'error', text: `${e.message || 'The PDF could not be rendered.'} The failure was recorded; shorten text or use smaller photographs in a new version.` });
      } catch (r) {
        if (!alive.current || controller.signal.aborted) return;
        setMessage({ kind: 'error', text: `${e.message || 'The PDF could not be rendered.'} Recording the failure also did not complete (${r.message || 'unknown outcome'}). Reload status before retrying.` });
      }
      busyRef.current = false; setBusy(''); return;
    }
    try {
      controller.signal.throwIfAborted();
      const updated = await uploadTemplatePdf(t, blob, controller.signal);
      if (!alive.current) return;
      onTemplate(updated);
      setMessage(updated.pdf?.status === 'ready'
        ? { kind: 'ok', text: 'PDF stored. Download and print now use the retained file.' }
        : { kind: 'error', text: updated.pdf?.failure || 'The server did not accept this PDF. Retry generation.' });
    } catch (e) {
      if (!alive.current || controller.signal.aborted) return;
      // An unknown upload outcome is never classified as a render failure.
      setMessage(e?.ambiguous || !e?.status || e.status >= 500
        ? { kind: 'unknown', text: `${e?.message || 'Upload outcome unknown.'} Reload status before retrying; a repeated upload returns the first stored PDF.` }
        : { kind: 'error', text: e.message || 'The PDF upload was rejected. Retry generation.' });
    } finally { busyRef.current = false; if (alive.current) setBusy(''); }
  }

  async function stored(kind) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(kind); setMessage({ kind: '', text: '' });
    try {
      const blob = storedBlob || await getTemplatePdf(t.id, t.version);
      if (!alive.current) return;
      await (kind === 'print' ? printStoredStellergoPdf(blob) : downloadStoredStellergoPdf(t, blob));
    } catch (e) {
      setMessage({ kind: 'error', text: e.message || 'The stored PDF could not be retrieved. Retry.' });
    } finally { busyRef.current = false; setBusy(''); }
  }

  async function reload() {
    if (busyRef.current) return;
    busyRef.current = true; setBusy('reload');
    try {
      const updated = await getTemplate(t.id, undefined, t.version);
      if (!alive.current) return;
      onTemplate(updated); setMessage({ kind: '', text: '' });
    }
    catch (e) { setMessage({ kind: 'unknown', text: e.message || 'Status could not be reloaded.' }); }
    finally { busyRef.current = false; setBusy(''); }
  }

  return (
    <section className="stg-section" data-testid="panel-pdf">
      <header><h2>Retained PDF</h2><span className={`stg-chip${status === 'failed' ? ' stg-chip--warn' : ''}`} data-testid="status-pdf">{PDF_LABEL[status]}</span></header>
      <div className="stg-section__body stg-pdf">
        {status === 'ready' ? (
          <>
            <span className="stg-meta">Stored for version {t.version}{t.pdf.size ? ` · ${(t.pdf.size / 1024).toFixed(1)} KiB` : ''}. Never rebuilt from the library.</span>
            <div className="stg-actions">
              <button type="button" className="admin-button" disabled={!!busy} onClick={() => stored('download')} data-testid="button-download-pdf"><Download size={14} aria-hidden="true" /> {busy === 'download' ? 'Downloading…' : 'Download PDF'}</button>
              <button type="button" className="admin-button admin-button--secondary" disabled={!!busy} onClick={() => stored('print')} data-testid="button-print"><Printer size={14} aria-hidden="true" /> {busy === 'print' ? 'Opening print…' : 'Print'}</button>
            </div>
          </>
        ) : (
          <>
            <span className="stg-meta">{status === 'failed'
              ? `Last attempt failed${t.pdf?.failure ? ` (${t.pdf.failure})` : ''}. Retrying renders this same saved version again.`
              : 'Generate once from this saved version. The file is stored and reused for every download.'}</span>
            <div className="stg-actions">
              <button type="button" className="admin-button" disabled={!!busy || (!doc && !prepError)} onClick={generate} data-testid="button-generate-pdf">
                <FileCheck size={14} aria-hidden="true" /> {busy === 'generate' ? 'Generating…' : status === 'failed' ? 'Retry generation' : 'Generate PDF'}
              </button>
              <button type="button" className="admin-button admin-button--secondary" disabled={!!busy} onClick={reload} data-testid="button-reload-pdf-status"><RefreshCw size={14} aria-hidden="true" /> {busy === 'reload' ? 'Reloading…' : 'Reload status'}</button>
            </div>
            {!doc && !prepError && <span className="stg-meta" role="status">Waiting for the snapshot preview to finish.</span>}
            {prepError && (prepError.renderFault
              ? <span className="stg-meta">This version cannot be laid out on A4 ({prepError.message}). Generating records the failure; fix it in a new version.</span>
              : <span className="stg-meta">The snapshot preview did not load. Generating retries preparation; temporary problems are not recorded as failures.</span>)}
          </>
        )}
        {message.text && <div className={message.kind === 'ok' ? 'admin-feedback' : 'admin-feedback admin-feedback--error'} role={message.kind === 'ok' ? 'status' : 'alert'} data-testid={`status-pdf-${message.kind}`}>{message.text}</div>}
      </div>
    </section>
  );
}

export default function StellergoPreview({ id }) {
  const [latest, setLatest] = useState(null);
  const [version, setVersion] = useState(null);
  const [nonce, setNonce] = useState(0);
  const [versionInput, setVersionInput] = useState('');
  const [saved, setSaved] = useState({ loading: true, error: '', template: null });
  const [prep, setPrep] = useState({ loading: false, error: null, doc: null });
  const [stored, setStored] = useState({ loading: false, error: '', blob: null, url: '' });
  const [storedNonce, setStoredNonce] = useState(0);
  const [action, setAction] = useState({ busy: '', error: '' });

  useEffect(() => {
    const c = new AbortController();
    setSaved({ loading: true, error: '', template: null }); setAction({ busy: '', error: '' });
    getTemplate(id, c.signal, version || undefined).then((t) => {
      if (c.signal.aborted) return;
      if (!version) setLatest(t.version);
      setSaved({ loading: false, error: '', template: t });
    }).catch((e) => { if (!c.signal.aborted) setSaved({ loading: false, error: e.message || 'The saved template could not be loaded.', template: null }); });
    return () => c.abort();
  }, [id, version, nonce]);

  const t = saved.template;
  const ready = t?.pdf?.status === 'ready';
  const tKey = t ? `${t.id}:${t.version}` : '';

  // Ready: the retained PDF is the only output. No re-render.
  useEffect(() => {
    setStored({ loading: false, error: '', blob: null, url: '' });
    if (!tKey || !ready) return undefined;
    const c = new AbortController();
    let url = '';
    const [tid, tv] = tKey.split(':');
    setStored({ loading: true, error: '', blob: null, url: '' });
    getTemplatePdf(tid, Number(tv), c.signal).then((blob) => {
      if (c.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setStored({ loading: false, error: '', blob, url });
    }).catch((e) => { if (!c.signal.aborted) setStored({ loading: false, error: e.message || 'The stored PDF could not be loaded.', blob: null, url: '' }); });
    return () => { c.abort(); if (url) URL.revokeObjectURL(url); };
  }, [tKey, ready, storedNonce]);

  // Pending/failed: prepare the frozen snapshot for preview and explicit generation. Never mutates.
  const tRef = useRef(t);
  tRef.current = t;
  useEffect(() => {
    setPrep({ loading: false, error: null, doc: null });
    if (!tKey || ready) return undefined;
    const c = new AbortController();
    setPrep({ loading: true, error: null, doc: null });
    prepareStellergoDocument(tRef.current, c.signal)
      .then((doc) => { if (!c.signal.aborted) setPrep({ loading: false, error: null, doc }); })
      .catch((e) => { if (!c.signal.aborted) setPrep({ loading: false, error: e || new Error('The document could not be prepared.'), doc: null }); });
    return () => c.abort();
  }, [tKey, ready, nonce]);

  async function printPreview() {
    if (action.busy || !prep.doc) return;
    setAction({ busy: 'print', error: '' });
    try { await printStellergoDocument(prep.doc); setAction({ busy: '', error: '' }); }
    catch (e) { setAction({ busy: '', error: e.message || 'Printing failed.' }); }
  }

  const wanted = Number(versionInput);
  const versionValid = Number.isSafeInteger(wanted) && wanted >= 1 && !!latest && wanted <= latest;
  const busyView = saved.loading || prep.loading || stored.loading;
  function viewVersion(event) {
    event.preventDefault();
    if (!versionValid || busyView) return;
    setVersion(wanted === latest ? null : wanted);
  }
  const summary = t && <aside className="stg-aside">
    <section className="stg-section"><header><h2>Saved template</h2></header><div className="stg-section__body"><SavedSummary template={t} full /></div></section>
  </aside>;
  return (
    <AdminLayout title="Stellergo Kit Test" breadcrumb={{ label: t?.name || '', loading: saved.loading && !t }}>
      <div className="stg">
        <div className="stg-head">
          <div>
            <h1>{t?.name || 'Template preview'}</h1>
            <p>{ready ? 'Showing the stored PDF for this saved version. Download and print use exactly this file.' : 'Prepared from the saved version, never from an unsaved draft or the current library.'}</p>
          </div>
          <div className="stg-actions">
            {latest && <form className="stg-version stg-actions" onSubmit={viewVersion} aria-label="Choose saved version">
              <span className="stg-meta">Showing v{t?.version ?? version ?? latest} of {latest}</span>
              <label className="stg-meta">Version{' '}
                <input type="number" inputMode="numeric" min={1} max={latest} step={1} value={versionInput} placeholder={String(latest)} style={{ width: 72 }}
                  onChange={(e) => setVersionInput(e.target.value)} disabled={busyView} aria-invalid={(versionInput !== '' && !versionValid) || undefined} data-testid="input-version" />
              </label>
              <button type="submit" className="admin-button admin-button--secondary" disabled={!versionValid || busyView} data-testid="button-view-version">View</button>
              {version && <button type="button" className="admin-button admin-button--secondary" disabled={busyView} onClick={() => { setVersion(null); setVersionInput(''); }} data-testid="button-view-latest">Latest</button>}
            </form>}
            <Link href={`${BASE}/${id}/edit`} className="admin-button admin-button--secondary" data-testid="link-edit-template"><Pencil size={14} aria-hidden="true" /> Edit latest</Link>
            {t && !ready && <button type="button" className="admin-button admin-button--secondary" disabled={!prep.doc || !!action.busy} onClick={printPreview} data-testid="button-print-preview"><Printer size={14} aria-hidden="true" /> {action.busy === 'print' ? 'Opening print…' : 'Print preview'}</button>}
          </div>
        </div>
        {action.error && <div className="admin-feedback admin-feedback--error" role="alert">{action.error}</div>}
        {saved.error ? (
          <div className="admin-empty" role="alert" data-testid="status-template-error">
            <strong>Saved template not loaded</strong><p>{saved.error}</p>
            <div className="stg-actions"><button type="button" className="admin-button" onClick={() => setNonce((n) => n + 1)} data-testid="button-retry-template">Retry</button></div>
          </div>
        ) : saved.loading ? (
          <div className="stg-doc" aria-busy="true"><div className="stg-pages"><div className="stg-skel" style={{ width: 'min(100%, 720px)', height: 600 }} /></div></div>
        ) : (
          <>
            <PdfPanel key={tKey} template={t} doc={prep.doc} prepError={prep.error} stored={stored.blob} onTemplate={(next) => setSaved((s) => ({ ...s, template: next }))}
              onPrepared={(doc) => setPrep({ loading: false, error: null, doc })} />
            {ready ? (
              stored.error ? (
                <div className="stg-doc">
                  <div className="admin-empty" role="alert" data-testid="status-stored-error">
                    <strong>Stored PDF not loaded</strong><p>{stored.error} Nothing was re-rendered.</p>
                    <button type="button" className="admin-button" onClick={() => setStoredNonce((n) => n + 1)} data-testid="button-retry-stored">Retry</button>
                  </div>
                  {summary}
                </div>
              ) : stored.loading || !stored.url ? (
                <div className="stg-doc" aria-busy="true"><div className="stg-pages"><div className="stg-skel" style={{ width: 'min(100%, 720px)', height: 600 }} /></div>{summary}</div>
              ) : (
                <div className="stg-doc">
                  <div className="stg-pages">
                    <object data={stored.url} type="application/pdf" className="stg-pdf-view" aria-label={`Stored PDF of ${t.name}, version ${t.version}`} data-testid="viewer-stored-pdf">
                      <p className="stg-meta">This browser cannot show PDFs inline. Use Download PDF; the saved template summary lists every printed row.</p>
                    </object>
                  </div>
                  {summary}
                </div>
              )
            ) : prep.error ? (
              <div className="stg-doc">
                <div className="admin-empty" role="alert" data-testid="status-preview-error">
                  <strong>Snapshot preview not prepared</strong>
                  <p>{prep.error.message || 'The document could not be prepared.'}</p>
                  <div className="stg-actions">
                    {!prep.error.renderFault && <button type="button" className="admin-button" onClick={() => setNonce((n) => n + 1)} data-testid="button-retry-preview">Retry</button>}
                    <Link href={`${BASE}/${id}/edit`} className="admin-button admin-button--secondary">Open editor</Link>
                  </div>
                </div>
                {summary}
              </div>
            ) : prep.loading || !prep.doc ? (
              <div className="stg-doc" aria-busy="true"><div className="stg-pages"><div className="stg-skel" style={{ width: 'min(100%, 720px)', height: 600 }} /></div>{summary}</div>
            ) : (
              <div className="stg-doc"><PreparedPages document={prep.doc} />{summary}</div>
            )}
          </>
        )}
      </div>
    </AdminLayout>
  );
}
