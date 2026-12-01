import { useEffect, useRef, useState } from 'react';
import { immunotherapyBoxLabelRequest, reportingIdentityGuard, serverDownloadGuard } from '../../auth/adminSession.js';
import ImmDialog from './ImmDialog.jsx';

// Older services reported background work without lease/backoff evidence or an
// explicit action. Do not turn that response into a write or a promise of progress.
function legacyBoxPending(value, kind) {
  return kind === 'box-labels' && value?.state === 'pending'
    && value.preparationAction == null
    && value.message === 'Box labels are being prepared in the background.';
}

export default function ImmBoxLabelsDialog({ order, returnFocusRef, onClose, kind = 'box-labels', canPrint = false, canPrepareHistorical = false }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [pdfStorageError, setPdfStorageError] = useState(false);
  const [busy, setBusy] = useState('');
  const [refresh, setRefresh] = useState(0);
  const alive = useRef(true);
  const opening = useRef(null);
  const urls = useRef(new Set());
  const guard = useRef(reportingIdentityGuard());
  const controller = useRef(null);
  const inFlight = useRef(false);
  const readGeneration = useRef(0);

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
      if (inFlight.current) return;
      const generation = readGeneration.current;
      try {
        guard.current();
        const value = await immunotherapyBoxLabelRequest(order.id, '', abort.signal, kind);
        guard.current();
        if (abort.signal.aborted || generation !== readGeneration.current || inFlight.current) return;
        setStatus(value); setError('');
        // Do not suggest that polling itself can execute predecessor jobs.
        // Also bound passive waiting when a shared worker is unavailable.
        if (value.state === 'pending' && !legacyBoxPending(value, kind) && (kind !== 'box-labels' ||
          (value.preparationAction !== 'retry' && ++polls < 20))) {
          timer = setTimeout(read, 3000);
        }
      } catch (cause) {
        if (!abort.signal.aborted && generation === readGeneration.current && !inFlight.current) { setStatus(null); setError(cause.message); }
      }
    }
    void read();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [order.id, refresh, kind]);

  async function retry(operation) {
    if (inFlight.current) return;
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

  return <ImmDialog title={kind === 'bottle-labels' ? 'Bottle labels' : 'Box labels'} eyebrow={`Order ${order.number}`}
    className="imm-dialog--sm imm-document-dialog" returnFocusRef={returnFocusRef} onClose={onClose}
    description={kind === 'bottle-labels'
      ? 'One saved PDF contains exactly three bottle labels per saved suborder, numbered VIAL 1–3, with its saved allergens and summed extract ml. Opening it does not regenerate it.'
      : 'One saved PDF contains one box-label card per saved suborder. Opening it does not regenerate it.'}>
    <p role="status" aria-live="polite">{['prepare', 'retry'].includes(busy)
      ? 'Label preparation was requested. Waiting for the server response…'
      : legacyBoxPending(status, kind)
        ? 'The label service reports pending labels, but has not supplied a generation action or confirmed an active attempt. Choose Refresh status. If this continues, ask an administrator to align this preview’s label service with the current generation version. Refreshing status does not generate labels.'
        : status?.message || (error ? 'Label status is unavailable.' : 'Loading saved label status…')}</p>
    {error && <p className="imm-errors" role="alert">{error}</p>}
    <div className="admin-dialog__actions">
      {status?.state === 'ready' && <button type="button" className="admin-button" disabled={Boolean(busy) || !canPrint} onClick={openPDF}>{busy === 'pdf' ? 'Opening…' : 'Open saved PDF'}</button>}
      {kind === 'box-labels' && ['prepare', 'retry'].includes(status?.preparationAction) && <button type="button" className="admin-button" disabled={Boolean(busy) || !canPrint} onClick={() => retry(status.preparationAction)}>{busy === 'prepare' || busy === 'retry' ? 'Generating…' : ['failed', 'blocked'].includes(status.state) ? 'Retry box-label generation' : 'Generate box labels'}</button>}
      {kind !== 'box-labels' && status?.preparationAction === 'retry' && <button type="button" className="admin-button" disabled={Boolean(busy) || !canPrint} onClick={() => retry('retry')}>{busy === 'retry' ? 'Retrying…' : 'Retry preparation'}</button>}
      {kind !== 'box-labels' && canPrepareHistorical && status?.preparationAction === 'prepare' && <button type="button" className="admin-button" disabled={Boolean(busy) || !canPrint} onClick={() => retry('prepare')}>{busy === 'prepare' ? 'Preparing…' : 'Prepare saved labels'}</button>}
      {(error || ['ready', 'unavailable', 'blocked', 'failed'].includes(status?.state) || (kind === 'box-labels' && status)) && <button type="button" className="admin-button admin-button--secondary" disabled={Boolean(busy) || !canPrint} onClick={() => setRefresh((n) => n + 1)}>Refresh status</button>}
      {status?.state === 'ready' && pdfStorageError && <button type="button" className="admin-button admin-button--secondary" disabled={Boolean(busy) || !canPrint} onClick={() => retry('retry')}>Rebuild saved PDF</button>}
      <button type="button" className="admin-button admin-button--secondary" onClick={onClose}>Close</button>
    </div>
  </ImmDialog>;
}
