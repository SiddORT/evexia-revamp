import { useEffect, useId, useRef, useState } from 'react';
import { immunotherapyBoxLabelRequest, reportingIdentityGuard, serverDownloadGuard } from '../../auth/adminSession.js';
import ImmDialog from './ImmDialog.jsx';

// Older services reported background work without lease/backoff evidence or an
// explicit action. Do not turn that response into a write or a promise of progress.
function legacyBoxPending(value, kind) {
  return value?.state === 'pending'
    && value.preparationAction == null
    && value.message === `${kind === 'bottle-labels' ? 'Bottle' : 'Box'} labels are being prepared in the background.`;
}

export default function ImmBoxLabelsDialog({ order, returnFocusRef, onClose, kind = 'box-labels', canPrint = false, canPrepareHistorical = false }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [pdfStorageError, setPdfStorageError] = useState(false);
  const [busy, setBusy] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [savedPdf, setSavedPdf] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const alive = useRef(true);
  const opening = useRef(null);
  const urls = useRef(new Set());
  const guard = useRef(reportingIdentityGuard());
  const controller = useRef(null);
  const inFlight = useRef(false);
  const readGeneration = useRef(0);
  const bottleNeedsRefresh = useRef(false);
  const bottleExplanationId = useId();
  const isBottle = kind === 'bottle-labels';
  const isShipping = kind === 'shipping-address';
  const isManaged = isBottle || isShipping;
  const documentLabel = isShipping ? 'shipping address' : 'bottle labels';
  // Only the authenticated status action can permit a write. Missing output,
  // pending state, order numbers and human-readable messages cannot do so.
  const bottleAction = ['prepare', 'retry'].includes(status?.preparationAction)
    ? status.preparationAction : null;
  const canGenerateBottle = canPrint && bottleAction
    && (bottleAction !== 'prepare' || canPrepareHistorical)
    && !bottleNeedsRefresh.current;
  const bottleExplanation = !canPrint
    ? `Immunotherapy Print / PDF permission is required to generate ${documentLabel}.`
    : bottleNeedsRefresh.current
      ? 'The preparation outcome is unknown. Choose Refresh status before another generation attempt. Nothing will be resent automatically.'
      : !status
        ? error
          ? 'Document status is unavailable. Choose Refresh status; generation requires a confirmed server action.'
          : 'Waiting for saved document status before generation can be offered.'
        : bottleAction === 'prepare' && !canPrepareHistorical
          ? 'Historical preparation requires the protected administrator or owning MR permission.'
          : !bottleAction
            ? 'Generation is not currently permitted by the document service. Review the status above for prerequisites, then choose Refresh status. Refreshing never generates documents.'
            : `Generate ${documentLabel} requests the permitted preparation attempt for this order only.`;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      controller.current?.abort();
      if (opening.current && !opening.current.closed) opening.current.close();
      // Successfully opened viewers retain their own identity watcher until
      // the viewer closes; closing this dialog must not abandon that guard.
    };
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    setStatus(null); setError(''); setPdfStorageError(false);
    let timer;
    let polls = 0;
    async function read() {
      if (inFlight.current || (isManaged && bottleNeedsRefresh.current)) return;
      const generation = readGeneration.current;
      try {
        guard.current();
        const value = await immunotherapyBoxLabelRequest(order.id, '', abort.signal, kind);
        guard.current();
        if (abort.signal.aborted || generation !== readGeneration.current || inFlight.current) return;
        setStatus(value); setError('');
        // Do not suggest that polling itself can execute predecessor jobs.
        // Also bound passive waiting when a shared worker is unavailable.
        if (value.state === 'pending' && !legacyBoxPending(value, kind)
          && value.preparationAction !== 'retry' && ++polls < 20) {
          timer = setTimeout(read, 3000);
        }
      } catch (cause) {
        if (!abort.signal.aborted && generation === readGeneration.current && !inFlight.current) { setStatus(null); setError(cause.message); }
      }
    }
    void read();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [order.id, refresh, kind]);

  // Shipping automatically displays only already-ready, protected PDF bytes.
  // This GET cannot enqueue work. URLs and viewers stay bound to this identity.
  useEffect(() => {
    if (!isShipping || status?.state !== 'ready' || !canPrint) {
      setSavedPdf(null); setPreviewError('');
      return;
    }
    const abort = new AbortController();
    let url, watch;
    setSavedPdf(null); setPreviewError('');
    async function display() {
      try {
        guard.current();
        const blob = await immunotherapyBoxLabelRequest(order.id, 'pdf', abort.signal, kind);
        const identity = serverDownloadGuard(blob);
        guard.current(); identity();
        if (abort.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSavedPdf({ url, identity, revision: status.revision });
        watch = setInterval(() => {
          try { identity(); guard.current(); }
          catch {
            clearInterval(watch);
            URL.revokeObjectURL(url);
            setSavedPdf(null);
            setPreviewError('Your session changed. Close this document and sign in again.');
          }
        }, 1000);
      } catch (cause) {
        if (!abort.signal.aborted) {
          setPreviewError(cause.message);
          setPdfStorageError(cause.code === 'imm_label_storage');
        }
      }
    }
    void display();
    return () => {
      abort.abort(); clearInterval(watch);
      if (url) URL.revokeObjectURL(url);
    };
  }, [isShipping, order.id, kind, status?.state, status?.revision, refresh, canPrint]);

  async function downloadShippingPDF() {
    if (inFlight.current || status?.state !== 'ready' || !canPrint) return;
    inFlight.current = true;
    readGeneration.current += 1;
    setBusy('download'); setError(''); setPdfStorageError(false);
    try {
      // Revalidate the retained revision on every download click. A previously
      // displayed blob is not proof that sender/recipient inputs are current.
      guard.current();
      const blob = await immunotherapyBoxLabelRequest(order.id, 'pdf', controller.current?.signal, kind);
      const identity = serverDownloadGuard(blob);
      guard.current(); identity();
      if (!alive.current) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `shipping-address-${order.number}.pdf`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (cause) {
      if (alive.current) {
        setError(cause.message);
        setPdfStorageError(cause.code === 'imm_label_storage');
      }
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy('');
    }
  }

  async function retry(operation) {
    if (inFlight.current) return;
    if (isManaged) {
      // Retain the separate existing rebuild path for a confirmed storage
      // error on ready output; the new missing-output control cannot use it.
      const rebuilding = status?.state === 'ready' && pdfStorageError && operation === 'retry' && canPrint;
      if (bottleNeedsRefresh.current || (!rebuilding
        && (status?.state === 'ready' || !canGenerateBottle || operation !== bottleAction))) return;
    }
    inFlight.current = true;
    readGeneration.current += 1;
    setBusy(operation); setError(''); setPdfStorageError(false);
    try {
      guard.current();
      const value = await immunotherapyBoxLabelRequest(order.id, operation, controller.current?.signal, kind);
      guard.current();
      if (alive.current) { setStatus(value); setRefresh((n) => n + 1); }
    } catch (cause) {
      if (alive.current) {
        if (isManaged) bottleNeedsRefresh.current = true;
        setStatus(null); setError(cause.message);
        // A lost response has an unknown outcome. Only a fresh read may offer
        // another write; never silently repeat the mutation.
      }
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy('');
    }
  }

  async function openPDF() {
    if (inFlight.current) return;
    setError(''); setPdfStorageError(false);
    // A trusted click opens the window before any asynchronous request. No
    // untrusted HTML, permanent URL or patient data is placed in that tab.
    const tab = window.open('about:blank', '_blank');
    if (!tab) { setError('Your browser blocked the PDF window. Allow pop-ups for this app, then choose Open saved PDF again.'); return; }
    tab.opener = null;
    opening.current = tab;
    inFlight.current = true;
    readGeneration.current += 1;
    setBusy('pdf');
    try {
      guard.current();
      const blob = await immunotherapyBoxLabelRequest(order.id, 'pdf', controller.current?.signal, kind);
      const identity = serverDownloadGuard(blob);
      guard.current(); identity();
      if (!alive.current || tab.closed) { tab.close(); return; }
      const url = URL.createObjectURL(blob);
      urls.current.add(url);
      identity(); guard.current();
      tab.location.replace(url);
      // Keep this private viewer tied to the same authenticated identity.
      const watch = setInterval(() => {
        try { identity(); guard.current(); } catch { if (!tab.closed) tab.close(); }
        if (tab.closed) {
          clearInterval(watch); URL.revokeObjectURL(url); urls.current.delete(url);
        }
      }, 1000);
      opening.current = null;
    } catch (cause) {
      if (!tab.closed) tab.close();
      opening.current = null;
      if (alive.current) {
        setError(cause.message);
        // A failed connection is not evidence that a retained PDF needs rebuilding.
        setPdfStorageError(cause.code === 'imm_label_storage');
      }
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy('');
    }
  }

  return <ImmDialog title={isShipping ? 'Shipping address' : isBottle ? 'Bottle labels' : 'Box labels'} eyebrow={`Order ${order.number}`}
    className="imm-dialog--sm imm-document-dialog" returnFocusRef={returnFocusRef} onClose={onClose}
    description={isShipping
      ? 'One saved shipping-address PDF uses this order’s saved recipient and Invoice Details sender. Checking and signature fields remain blank without saved evidence. Displaying or downloading never generates it.'
      : isBottle
      ? 'One saved PDF contains exactly three bottle labels per saved suborder, numbered VIAL 1–3, with its saved allergens and summed extract ml. Opening it does not regenerate it.'
      : 'One saved PDF contains one box-label card per saved suborder. Opening it does not regenerate it.'}>
    <p id={bottleExplanationId} role="status" aria-live="polite">{['prepare', 'retry'].includes(busy)
      ? 'Document preparation was requested. Waiting for the server response…'
      : legacyBoxPending(status, kind)
        ? 'The label service reports pending labels, but has not supplied a generation action or confirmed an active attempt. Choose Refresh status. If this continues, ask an administrator to align this preview’s label service with the current generation version. Refreshing status does not generate labels.'
        : status?.message || (error ? 'Document status is unavailable.' : 'Loading saved document status…')}</p>
    {error && <p className="imm-errors" role="alert">{error}</p>}
    {isShipping && previewError && <p className="imm-errors" role="alert">{previewError}</p>}
    {isShipping && canPrint && status?.state === 'ready' && savedPdf?.revision === status.revision && <iframe
      src={savedPdf.url} title={`Saved shipping address for ${order.number}`}
      referrerPolicy="no-referrer" style={{ width: '100%', height: 430, border: '1px solid var(--admin-border)' }} />}
    {isShipping && canPrint && status?.state === 'ready' && !savedPdf && !previewError && <p role="status">Loading the retained shipping PDF…</p>}
    {isManaged && status?.state !== 'ready' && <p id={`${bottleExplanationId}-generation`} aria-live="polite">{['prepare', 'retry'].includes(busy)
      ? 'Waiting for the generation response. Another request cannot be started.'
      : bottleExplanation}</p>}
    <div className="admin-dialog__actions">
      {status?.state === 'ready' && <button type="button" className="admin-button" disabled={Boolean(busy) || !canPrint} onClick={openPDF}>{busy === 'pdf' ? 'Opening…' : 'Open saved PDF'}</button>}
      {isShipping && status?.state === 'ready' && <button type="button" className="admin-button"
        disabled={Boolean(busy) || !canPrint}
        onClick={downloadShippingPDF}>{busy === 'download' ? 'Downloading…' : 'Download saved PDF'}</button>}
      {kind === 'box-labels' && ['prepare', 'retry'].includes(status?.preparationAction) && <button type="button" className="admin-button" disabled={Boolean(busy) || !canPrint} onClick={() => retry(status.preparationAction)}>{busy === 'prepare' || busy === 'retry' ? 'Generating…' : ['failed', 'blocked'].includes(status.state) ? 'Retry box-label generation' : 'Generate box labels'}</button>}
      {isManaged && status?.state !== 'ready' && <button type="button" className="admin-button"
        aria-describedby={`${bottleExplanationId} ${bottleExplanationId}-generation`}
        disabled={Boolean(busy) || !canGenerateBottle} onClick={() => retry(bottleAction)}>
        {busy === 'prepare' || busy === 'retry' ? 'Generating…' : `Generate ${documentLabel}`}
      </button>}
      {(isManaged || error || status) && <button type="button" className="admin-button admin-button--secondary" disabled={Boolean(busy) || !canPrint} onClick={() => {
        if (inFlight.current) return;
        if (isManaged) {
          bottleNeedsRefresh.current = false;
          readGeneration.current += 1;
          setStatus(null); setError('');
        }
        setRefresh((n) => n + 1);
      }}>Refresh status</button>}
      {status?.state === 'ready' && pdfStorageError && <button type="button" className="admin-button admin-button--secondary" disabled={Boolean(busy) || !canPrint} onClick={() => retry('retry')}>Rebuild saved PDF</button>}
      <button type="button" className="admin-button admin-button--secondary" onClick={onClose}>Close</button>
    </div>
  </ImmDialog>;
}
