import { useResourceActions } from '../../../auth/useMasterActions.js';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { Download, FileCheck, Pencil, Printer, RefreshCw } from 'lucide-react';
import AdminLayout from '../../../components/admin/AdminLayout.jsx';
import { getTemplate, getTemplatePdf, recordPdfFailure, uploadTemplatePdf } from '../../../services/stellergoTemplates.js';
import { downloadStoredStellergoPdf, prepareStellergoDocument, printStellergoDocument, printStoredStellergoPdf, renderStellergoPdf } from '../../../services/stellergoDocument.js';
import { BASE } from './shared.jsx';
import PreviewDetails from './PreviewDetails.jsx';

// Prepared, immutable page images from the saved template only.
function PreparedPages({ progress, document: doc, error, retry }) {
  const [page, setPage] = useState(0);
  const view = doc || progress;
  const pages = view?.pages || [];
  const total = view?.pageTotal || pages.length;
  const current = Math.min(page, Math.max(0, pages.length - 1));
  function navigate(event) {
    if (event.target !== event.currentTarget) return;
    const next = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: pages.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setPage(Math.max(0, Math.min(pages.length - 1, next)));
  }
  return (
    <div className="stg-pages stg-single-page" aria-label="Prepared document pages" tabIndex={0} onKeyDown={navigate}>
      <div className="stg-page-stage">
        {pages.length ? <img src={pages[current]} alt={`Page ${current + 1} of ${total}: ${view.template.heading}${current === 0 ? ', blank patient and reporting cover fields' : ', multilingual test table with blank result cells'}`} data-testid={`img-page-${current + 1}`} />
          : <p role="status">{progress?.stage === 'layout' ? 'Laying out saved rows…' : 'Loading required local report fonts…'}</p>}
      </div>
      <nav className="stg-actions stg-page-nav" aria-label="Document pages">
        <button type="button" className="admin-button admin-button--secondary" disabled={!current} onClick={() => setPage(current - 1)}>Previous</button>
        <span role="status">{pages.length ? `Page ${current + 1} of ${total}` : 'Preparing pages'}</span>
        <button type="button" className="admin-button admin-button--secondary" disabled={current + 1 >= pages.length} onClick={() => setPage(current + 1)}>Next</button>
      </nav>
      {error ? <div role="alert" className="stg-prep-status"><strong>Snapshot preparation stopped.</strong> {error.message}
        {!error.renderFault && <button type="button" className="admin-button" onClick={retry} data-testid="button-retry-preview">Retry preparation</button>}
        <span>Printing and PDF generation require complete preparation.</span>
      </div> : !doc ? <div className="stg-prep-status" role="status">
        <progress max={Math.max(1, total + (progress?.photoTotal || 0))} value={pages.length + (progress?.photoDone || 0)} aria-label="Snapshot preparation" />
        <span>{pages.length} of {total || '…'} pages · {progress?.photoDone || 0} of {progress?.photoTotal || '…'} photos prepared. Export stays disabled until complete.</span>
      </div> : <span className="stg-meta">All {pages.length} pages prepared. Use Left/Right, Home/End when this viewer is focused.</span>}
    </div>
  );
}

const PDF_LABEL = { ready: 'Stored PDF ready', failed: 'Generation failed', pending: 'Not generated yet' };

// Retained PDF lifecycle for one saved immutable version.
function PdfPanel({ template: t, doc, prepError, stored: storedBlob, onTemplate, onPrint, printBusy }) {
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState({ kind: '', text: '' });
  const busyRef = useRef(false);
  const operation = useRef(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; operation.current?.abort(); };
  }, []);
  const can = useResourceActions('stellergo');
  const status = t.pdf?.status || 'pending';

  async function generate() {
    if (busyRef.current || status === 'ready' || !doc) return;
    busyRef.current = true; setBusy('generate'); setMessage({ kind: '', text: '' });
    const controller = new AbortController();
    operation.current = controller;
    let blob;
    try {
      blob = renderStellergoPdf(doc);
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
    const controller = new AbortController();
    operation.current = controller;
    try {
      const blob = storedBlob || await getTemplatePdf(t.id, t.version, controller.signal);
      if (!alive.current) return;
      await (kind === 'print' ? printStoredStellergoPdf(blob) : downloadStoredStellergoPdf(t, blob));
    } catch (e) {
      if (!alive.current || controller.signal.aborted) return;
      setMessage({ kind: 'error', text: e.message || 'The stored PDF could not be retrieved. Retry.' });
    } finally { busyRef.current = false; if (alive.current) setBusy(''); }
  }

  async function reload() {
    if (busyRef.current) return;
    busyRef.current = true; setBusy('reload');
    const controller = new AbortController();
    operation.current = controller;
    try {
      const updated = await getTemplate(t.id, controller.signal, t.version);
      if (!alive.current) return;
      onTemplate(updated); setMessage({ kind: '', text: '' });
    }
    catch (e) { if (alive.current && !controller.signal.aborted) setMessage({ kind: 'unknown', text: e.message || 'Status could not be reloaded.' }); }
    finally { busyRef.current = false; if (alive.current) setBusy(''); }
  }

  return (
    <section className="stg-section" data-testid="panel-pdf">
      <header><h2>Retained PDF</h2><span className={`stg-chip${status === 'failed' ? ' stg-chip--warn' : ''}`} data-testid="status-pdf">{PDF_LABEL[status]}</span></header>
      <div className="stg-section__body stg-pdf">
        {status === 'ready' ? (
          <>
            <span className="stg-meta">Stored for version {t.version}{t.pdf.size ? ` · ${(t.pdf.size / 1024).toFixed(1)} KiB` : ''}. Never rebuilt from the library.</span>
            <div className="stg-actions">
              {can.export && <button type="button" className="admin-button" disabled={!!busy} onClick={() => stored('download')} data-testid="button-download-pdf"><Download size={14} aria-hidden="true" /> {busy === 'download' ? 'Downloading…' : 'Download PDF'}</button>}
              <button type="button" className="admin-button admin-button--secondary" disabled={!!busy} onClick={() => stored('print')} data-testid="button-print"><Printer size={14} aria-hidden="true" /> {busy === 'print' ? 'Opening print…' : 'Print'}</button>
            </div>
          </>
        ) : (
          <>
            <span className="stg-meta">{status === 'failed'
              ? `Last attempt failed${t.pdf?.failure ? ` (${t.pdf.failure})` : ''}. Retrying renders this same saved version again.`
              : 'Generate once from this saved version. The file is stored and reused for every download.'}</span>
            <div className="stg-actions">
              {(can.add || can.edit || can.export) && <button type="button" className="admin-button" disabled={!!busy || !doc || printBusy} onClick={generate} data-testid="button-generate-pdf">
                <FileCheck size={14} aria-hidden="true" /> {busy === 'generate' ? 'Generating…' : status === 'failed' ? 'Retry generation' : 'Generate PDF'}
              </button>}
              <button type="button" className="admin-button admin-button--secondary" disabled={!doc || !!busy || printBusy} onClick={onPrint} data-testid="button-print-preview"><Printer size={14} aria-hidden="true" /> {printBusy ? 'Opening print…' : 'Print preview'}</button>
              <button type="button" className="admin-button admin-button--secondary" disabled={!!busy} onClick={reload} data-testid="button-reload-pdf-status"><RefreshCw size={14} aria-hidden="true" /> {busy === 'reload' ? 'Reloading…' : 'Reload status'}</button>
            </div>
            {!doc && !prepError && <span className="stg-meta" role="status">Waiting for the snapshot preview to finish.</span>}
            {prepError && (prepError.renderFault
              ? <span className="stg-meta">This version cannot be laid out on A4 ({prepError.message}). Fix it in a new version.</span>
              : <span className="stg-meta">Retry snapshot preparation below before generating. No failure was recorded.</span>)}
          </>
        )}
        {message.text && <div className={message.kind === 'ok' ? 'admin-feedback' : 'admin-feedback admin-feedback--error'} role={message.kind === 'ok' ? 'status' : 'alert'} data-testid={`status-pdf-${message.kind}`}>{message.text}</div>}
      </div>
    </section>
  );
}

export default function StellergoPreview({ id }) {
  return <SavedPreview key={id} id={id} />;
}
function SavedPreview({ id }) {
  const can = useResourceActions('stellergo');
  const [latest, setLatest] = useState(null);
  const [version, setVersion] = useState(null);
  const [nonce, setNonce] = useState(0);
  const [versionInput, setVersionInput] = useState('');
  const [saved, setSaved] = useState({ loading: true, error: '', template: null });
  const [prep, setPrep] = useState({ key: '', loading: false, error: null, doc: null, progress: null });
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
      setStored({ key: tKey, loading: false, error: '', blob, url });
    }).catch((e) => { if (!c.signal.aborted) setStored({ key: tKey, loading: false, error: e.message || 'The stored PDF could not be loaded.', blob: null, url: '' }); });
    return () => { c.abort(); if (url) URL.revokeObjectURL(url); };
  }, [tKey, ready, storedNonce]);

  // Pending/failed: prepare the frozen snapshot for preview and explicit generation. Never mutates.
  const tRef = useRef(t);
  tRef.current = t;
  useEffect(() => {
    setPrep({ key: tKey, loading: false, error: null, doc: null, progress: null });
    if (!tKey || ready) return undefined;
    const c = new AbortController();
    setPrep({ key: tKey, loading: true, error: null, doc: null, progress: null });
    prepareStellergoDocument(tRef.current, c.signal, (progress) => {
      if (!c.signal.aborted) setPrep({ key: tKey, loading: true, error: null, doc: null, progress });
    })
      .then((doc) => { if (!c.signal.aborted) setPrep({ key: tKey, loading: false, error: null, doc, progress: null }); })
      .catch((e) => { if (!c.signal.aborted) setPrep((previous) => ({ ...previous, loading: false, error: e || new Error('The document could not be prepared.'), doc: null })); });
    return () => c.abort();
  }, [tKey, ready, nonce]);

  async function printPreview() {
    if (action.busy || prep.key !== tKey || !prep.doc) return;
    setAction({ busy: 'print', error: '' });
    try { await printStellergoDocument(prep.doc); setAction({ busy: '', error: '' }); }
    catch (e) { setAction({ busy: '', error: e.message || 'Printing failed.' }); }
  }

  const wanted = Number(versionInput);
  const versionValid = Number.isSafeInteger(wanted) && wanted >= 1 && !!latest && wanted <= latest;
  const busyView = saved.loading;
  function viewVersion(event) {
    event.preventDefault();
    if (!versionValid || busyView) return;
    setVersion(wanted === latest ? null : wanted);
  }
  const summary = t && <PreviewDetails key={tKey} template={t} />;
  const currentPrep = prep.key === tKey ? prep : {};
  const currentStored = stored.key === tKey ? stored : {};
  return (
    <AdminLayout title={t?.name || 'Template Preview'} breadcrumb={{ label: t?.name || '', loading: saved.loading && !t }}>
      <div className="stg stg-preview">
        <div className="stg-head">
          <div>
            <h1>{t?.name || 'Template Preview'}</h1>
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
            {can.edit && <Link href={`${BASE}/${id}/edit`} className="admin-button admin-button--secondary" data-testid="link-edit-template"><Pencil size={14} aria-hidden="true" /> Edit latest</Link>}
          </div>
        </div>
        {action.error && <div className="admin-feedback admin-feedback--error" role="alert">{action.error}</div>}
        {saved.error ? (
          <div className="admin-empty" role="alert" data-testid="status-template-error">
            <strong>Saved template not loaded</strong><p>{saved.error}</p>
            <div className="stg-actions"><button type="button" className="admin-button" onClick={() => setNonce((n) => n + 1)} data-testid="button-retry-template">Retry</button></div>
          </div>
        ) : saved.loading ? (
          <div className="stg-doc" aria-busy="true"><div className="stg-pages"><p role="status">Loading saved template…</p></div></div>
        ) : (
          <>
            <PdfPanel key={tKey} template={t} doc={currentPrep.doc} prepError={currentPrep.error} stored={currentStored.blob} onTemplate={(next) => setSaved((s) => ({ ...s, template: next }))}
              onPrint={printPreview} printBusy={!!action.busy} />
            {ready ? (
              currentStored.error ? (
                <div className="stg-doc">
                  <div className="admin-empty" role="alert" data-testid="status-stored-error">
                    <strong>Stored PDF not loaded</strong><p>{currentStored.error} Nothing was re-rendered.</p>
                    <button type="button" className="admin-button" onClick={() => setStoredNonce((n) => n + 1)} data-testid="button-retry-stored">Retry</button>
                  </div>
                  {summary}
                </div>
              ) : !currentStored.url ? (
                <div className="stg-doc" aria-busy="true"><div className="stg-pages"><p role="status">Retrieving retained PDF. Nothing is being re-rendered…</p></div>{summary}</div>
              ) : (
                <div className="stg-doc">
                  <div className="stg-pages">
                    <object data={`${currentStored.url}#view=Fit&page=1`} type="application/pdf" className="stg-pdf-view" aria-label={`Stored PDF of ${t.name}, version ${t.version}`} data-testid="viewer-stored-pdf">
                      <p className="stg-meta">This browser cannot show PDFs inline. Use Download PDF; the saved template summary lists every printed row.</p>
                    </object>
                  </div>
                  {summary}
                </div>
              )
            ) : (
              <div className="stg-doc"><PreparedPages key={`${tKey}:${nonce}`} document={currentPrep.doc} progress={currentPrep.progress} error={currentPrep.error} retry={() => setNonce((n) => n + 1)} />{summary}</div>
            )}
          </>
        )}
      </div>
    </AdminLayout>
  );
}
