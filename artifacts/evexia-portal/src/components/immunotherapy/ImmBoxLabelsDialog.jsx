import { useEffect, useRef, useState } from 'react';
import { immunotherapyBoxLabelRequest, reportingIdentityGuard, serverDownloadGuard } from '../../auth/adminSession.js';
import ImmDialog from './ImmDialog.jsx';

const TITLES = {
  'box-labels': 'Box labels', 'bottle-labels': 'Bottle labels',
  'shipping-address': 'Shipping address', 'abroad-letter': 'Abroad letter',
  instructions: 'Instructions', invoice: 'Invoice',
};
// Produced when opened from the saved order, so there is nothing to generate first.
const ON_DEMAND = ['instructions', 'invoice'];
const DESCRIPTIONS = {
  'box-labels': 'One saved PDF contains one box-label card per saved suborder.',
  'bottle-labels': 'One saved PDF contains exactly three bottle labels per saved suborder, numbered VIAL 1–3, with its saved allergens and summed extract ml.',
  'shipping-address': 'One saved PDF uses this order’s saved recipient and Invoice Details sender.',
  'abroad-letter': 'One unsigned letter uses saved order names, date, SUB doses and allergens, and saved Invoice Details.',
  instructions: 'The approved double dilution (DD) instruction sheet.',
  invoice: 'One unsigned invoice uses this order’s saved details and pricing, and saved Invoice Details.',
};

export default function ImmBoxLabelsDialog({ order, returnFocusRef, onClose, kind = 'box-labels', canPrint = false, canPrepareHistorical = false }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [pdfStorageError, setPdfStorageError] = useState(false);
  const [busy, setBusy] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [pollingStopped, setPollingStopped] = useState(false);
  const alive = useRef(true);
  const opening = useRef(null);
  const urls = useRef(new Set());
  const guard = useRef(reportingIdentityGuard());
  const controller = useRef(null);
  const inFlight = useRef(false);
  const readGeneration = useRef(0);
  // After a lost or failed write, only an explicit Refresh may offer another.
  const needsRefresh = useRef(false);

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
    setError(''); setPdfStorageError(false); setPollingStopped(false);
    let timer;
    let polls = 0;
    async function read() {
      if (needsRefresh.current || ON_DEMAND.includes(kind)) return;
      if (inFlight.current) { timer = setTimeout(read, 3000); return; }
      const generation = readGeneration.current;
      try {
        guard.current();
        const value = await immunotherapyBoxLabelRequest(order.id, '', abort.signal, kind);
        guard.current();
        if (abort.signal.aborted) return;
        if (generation !== readGeneration.current || inFlight.current) { timer = setTimeout(read, 3000); return; }
        setStatus(value); setError('');
        // Reads never generate. Follow background work and automatic retries,
        // quickly for a minute and then slowly for about ten more.
        if (['pending', 'failed'].includes(value.state)) {
          if (++polls < 80) timer = setTimeout(read, polls < 20 ? 3000 : 10000);
          else setPollingStopped(true);
        }
      } catch (cause) {
        if (!abort.signal.aborted && generation === readGeneration.current && !inFlight.current) { setStatus(null); setError(cause.message); }
      }
    }
    void read();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [order.id, refresh, kind]);

  async function generate(operation) {
    if (inFlight.current || needsRefresh.current || !canPrint) return;
    inFlight.current = true;
    readGeneration.current += 1;
    setBusy('generate'); setError(''); setPdfStorageError(false);
    try {
      guard.current();
      const value = await immunotherapyBoxLabelRequest(order.id, operation, controller.current?.signal, kind);
      guard.current();
      if (alive.current) { setStatus(value); setRefresh((n) => n + 1); }
    } catch (cause) {
      if (alive.current) {
        // A lost response has an unknown outcome. Only a fresh read may offer
        // another write; never silently repeat the mutation.
        needsRefresh.current = true;
        setStatus(null); setError(cause.message);
      }
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy('');
    }
  }

  // View and Download read the saved PDF only; neither generates it.
  async function openPDF(download = false) {
    if (inFlight.current) return;
    setError(''); setPdfStorageError(false);
    let tab = null;
    if (!download) {
      // A trusted click opens the window before any asynchronous request. No
      // untrusted HTML, permanent URL or patient data is placed in that tab.
      tab = window.open('about:blank', '_blank');
      if (!tab) { setError('Your browser blocked the PDF window. Allow pop-ups for this app, then choose View again.'); return; }
      tab.opener = null;
      opening.current = tab;
    }
    inFlight.current = true;
    readGeneration.current += 1;
    setBusy(download ? 'download' : 'view');
    try {
      guard.current();
      const blob = await immunotherapyBoxLabelRequest(order.id, 'pdf', controller.current?.signal, kind);
      const identity = serverDownloadGuard(blob);
      guard.current(); identity();
      if (!alive.current || tab?.closed) { tab?.close(); return; }
      const url = URL.createObjectURL(blob);
      identity(); guard.current();
      if (download) {
        const link = document.createElement('a');
        link.href = url;
        link.download = `${kind}-${order.number}.pdf`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        return;
      }
      urls.current.add(url);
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
      if (tab && !tab.closed) tab.close();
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

  const onDemand = ON_DEMAND.includes(kind);
  const ready = onDemand || status?.state === 'ready';
  // Only the authenticated status action can permit a write.
  const action = ['prepare', 'retry'].includes(status?.preparationAction) ? status.preparationAction : null;
  const historicalOnly = action === 'prepare' && kind !== 'box-labels' && !canPrepareHistorical;
  const failed = ['failed', 'blocked'].includes(status?.state);
  const showRefresh = !ready && (Boolean(error) || pollingStopped || (status && !action && status.state !== 'pending'));
  const message = busy === 'generate' ? `Generating ${TITLES[kind].toLowerCase()}…`
    : onDemand ? 'Choose View or Download. To print, use View.'
    : status?.message || (error ? 'Document status is unavailable.' : 'Checking the saved document…');
  const note = !canPrint ? 'Immunotherapy Print / PDF permission is required.'
    : needsRefresh.current && error ? 'The result of the last request is unknown. Nothing was sent again. Choose Refresh before trying again.'
      : historicalOnly ? 'Only a protected administrator or the owning MR can prepare this historical record.'
        : '';

  return <ImmDialog title={TITLES[kind]} eyebrow={`Order ${order.number}`}
    className="imm-dialog--sm imm-document-dialog" returnFocusRef={returnFocusRef} onClose={onClose}
    description={DESCRIPTIONS[kind]}>
    <p role="status" aria-live="polite">{message}</p>
    {error && <p className="imm-errors" role="alert">{error}</p>}
    {note && <p>{note}</p>}
    <div className="admin-dialog__actions">
      {ready && <>
        <button type="button" className="admin-button" disabled={Boolean(busy) || !canPrint} onClick={() => openPDF()}>{busy === 'view' ? 'Opening…' : 'View'}</button>
        <button type="button" className="admin-button" disabled={Boolean(busy) || !canPrint} onClick={() => openPDF(true)}>{busy === 'download' ? 'Downloading…' : 'Download'}</button>
      </>}
      {!ready && (action || busy === 'generate') && <button type="button" className="admin-button" disabled={Boolean(busy) || !canPrint || historicalOnly} onClick={() => generate(action)}>
        {busy === 'generate' ? 'Generating…' : failed ? 'Retry' : 'Generate'}
      </button>}
      {showRefresh && <button type="button" className="admin-button admin-button--secondary" disabled={Boolean(busy) || !canPrint} onClick={() => {
        if (inFlight.current) return;
        needsRefresh.current = false;
        readGeneration.current += 1;
        setStatus(null); setError('');
        setRefresh((n) => n + 1);
      }}>Refresh</button>}
      {!onDemand && kind !== 'abroad-letter' && ready && pdfStorageError && <button type="button" className="admin-button admin-button--secondary" disabled={Boolean(busy) || !canPrint} onClick={() => generate('retry')}>Rebuild saved PDF</button>}
      <button type="button" className="admin-button admin-button--secondary" onClick={onClose}>Close</button>
    </div>
  </ImmDialog>;
}
