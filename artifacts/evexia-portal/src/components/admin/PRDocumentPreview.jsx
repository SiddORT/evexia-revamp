import { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { downloadPRDocument } from '../../services/prDocuments.js';
import { PR_TEMPLATES } from '../../services/prReceiptTemplates.js';
import useDocumentPresentation from '../../hooks/useDocumentPresentation.js';
import SelectIndicator from './SelectIndicator.jsx';
import { formatCalendarDate } from '../../services/datePresentation.js';
import '../../prDocument.css';
import { downloadSavedDocument } from '../../services/savedProcurementDocuments.js';

const logoUrl = `${import.meta.env.BASE_URL}images/evexia-logo.png`;

export default function PRDocumentPreview({ document: sourceDocument, onClose, returnFocusElement }) {
  const document = useDocumentPresentation(sourceDocument, 'pr');
  const date = (value) => formatCalendarDate(value, document.presentation);
  const dialogRef = useRef(null);
  const openerRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pdfFormat, setPdfFormat] = useState('searchable');

  useEffect(() => {
    const dialog = dialogRef.current;
    openerRef.current = returnFocusElement || window.document.activeElement;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
      const opener = openerRef.current;
      if (opener?.isConnected && typeof opener.focus === 'function') {
        try {
          opener.focus({ preventScroll: true });
        } catch {
          opener.focus();
        }
      }
    };
  }, []);

  function closePreview() {
    if (dialogRef.current?.open) dialogRef.current.close();
    onClose?.();
    const opener = openerRef.current;
    if (opener?.isConnected && typeof opener.focus === 'function') {
      try {
        opener.focus({ preventScroll: true });
      } catch {
        opener.focus();
      }
    }
  }

  async function download() {
    setBusy(true);
    setError('');
    try {
      if (document.archived) await downloadSavedDocument(document, { format: pdfFormat });
      else await downloadPRDocument(document, `${document.number}.pdf`, logoUrl, { format: pdfFormat });
    } catch (cause) {
      setError(cause?.message || 'Could not download this Purchase Received document. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const model = document.model || {};
  const lines = Array.isArray(model.lines) ? model.lines : [];
  const templateName = PR_TEMPLATES.find((template) => template.id === document.templateId)?.name;
  return <dialog
    ref={dialogRef}
    className="pr-document-dialog"
    onCancel={(event) => { event.preventDefault(); closePreview(); }}
    aria-labelledby="pr-document-title"
  >
    <header className="pr-document-dialog__header">
      <div>
        <h2 id="pr-document-title">Purchase Received · {document.number}</h2>
        <p>{templateName ? `${templateName} · ` : ''}{document.pages.length} {document.pages.length === 1 ? 'page' : 'pages'} · {document.model?.source === 'server' ? 'Saved server receipt · generated on-device' : 'Template preview / legacy document'}</p>
      </div>
      <div className="pr-document-dialog__actions">
        <label>
          PDF format{' '}
          <SelectIndicator><select className="admin-select" value={pdfFormat} onChange={(event) => setPdfFormat(event.target.value)} disabled={busy}>
            <option value="searchable">Searchable PDF</option>
            <option value="image">Image-only PDF</option>
          </select></SelectIndicator>
        </label>
        <button
          type="button"
          className="admin-button"
          onClick={download}
          disabled={busy}
          data-testid="button-download-pr-document"
        >
          <Download size={16} aria-hidden="true" />
          {busy ? 'Preparing PDF…' : 'Download PDF'}
        </button>
        <button
          type="button"
          className="admin-button admin-button--secondary"
          onClick={closePreview}
          title="Close Purchase Received preview"
          aria-label="Close Purchase Received preview"
          data-testid="button-close-pr-document"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
    </header>
    <div className="pr-document-dialog__body">
      <p className="pr-document-dialog__note">
        {document.archived && <strong>{document.statusText}. </strong>}
        Purchase Received record from saved receipt details only. This is not a financial invoice and does not post inventory quantities or create a stock-ledger entry.
        {' '}Searchable PDFs let you search and copy receipt text. Image-only PDFs preserve other scripts but do not support text search or copying.
      </p>
      {error && <div className="admin-feedback admin-feedback--error" role="alert">{error}</div>}
      <section className="pr-document-dialog__accessible" aria-label="Purchase Received details">
        <h3>Purchase Received {document.number}</h3>
        <p>Received date: {date(model.receivedDate)}. Received by: {model.receivedBy || 'Not recorded'}.</p>
        <p>Purchase order: {model.poNumber || 'Not recorded'}, dated {date(model.poDate)}. Vendor: {model.vendorName || 'Not recorded'}, phone: {model.vendorPhone || 'Not recorded'}. Destination: {model.locationName || 'Not recorded'}.</p>
        {model.status === 'deleted' && <p>Deleted receipt, for reference only.</p>}
        {model.isSample && <p>Sample document, preview only.</p>}
        <p>Named receiver is separate from the authenticated saving actor. Vendor address: {model.vendorAddress || 'Not recorded'}. GST number: {model.vendorGstNo || 'Not recorded'}.</p>
        {lines.some((line) => line.balanceAfterQty == null) && <p>Historical post-receipt balance was not recorded for this older receipt. It is not inferred from current receipts.</p>}
        <table>
          <caption>Received product and batch details</caption>
          <thead><tr>{['Sr. no.', 'Product', 'Ordered quantity', 'Received quantity', 'Accepted quantity', 'Balance quantity after this receipt', 'Rejected quantity', 'Batch number', 'Expiry date', 'Source line'].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{lines.map((line, index) => <tr key={`${line.lineId}-${index}`}>
            <td>{index + 1}</td>
            <th scope="row">{line.productName}</th>
            <td>{line.orderedQty}</td>
            <td>{line.receivedQty}</td>
            <td>{line.acceptedQty}</td>
            <td>{line.balanceAfterQty ?? 'Not recorded'}</td>
            <td>{line.rejectedQty}</td>
            <td>{line.batchNo}</td>
            <td>{date(line.expiryDate)}</td>
            <td>{line.lineId}</td>
          </tr>)}</tbody>
        </table>
      </section>
      <div className="pr-document-pages">
        {document.pages.map((page, index) => <div
          key={index}
          className="pr-document-pages__page"
          role="img"
          aria-label={`Purchase Received ${document.number || ''}, page ${index + 1}`}
          dangerouslySetInnerHTML={{ __html: page.replaceAll('__EVEXIA_LOGO__', logoUrl) }}
        />)}
      </div>
    </div>
  </dialog>;
}