import { useEffect, useRef, useState } from 'react';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { ArrowRight, FileDown, FileSearch, History, Loader2, X } from 'lucide-react';
import { getDocumentHistory, getSavedDocument, downloadSavedDocument } from '../../services/savedProcurementDocuments.js';
import { useAdminDateFormatters } from './adminPreferences.js';
import POInvoicePreview from './POInvoicePreview.jsx';
import PRDocumentPreview from './PRDocumentPreview.jsx';
import '../../poActivityDrawer.css';
import '../../procurementHistory.css';

const LABELS = {
  poNumber: 'Purchase order',
  poDate: 'PO date',
  expectedDate: 'Expected delivery',
  receivedDate: 'Received date',
  vendorName: 'Vendor',
  vendorPhone: 'Vendor phone',
  vendorAddress: 'Vendor address',
  vendorGstNo: 'Vendor GSTIN',
  locationName: 'Storage location',
  receivedBy: 'Recorded receiver (not editor)',
  receiverMode: 'Receiver type',
  status: 'Status',
  subtotal: 'Taxable subtotal',
  gstAmount: 'GST amount',
  total: 'Total',
  productName: 'Product',
  concentration: 'Concentration',
  quantity: 'Quantity',
  unitPrice: 'Unit price',
  actualUnitCost: 'Actual unit cost',
  gst: 'GST',
  orderedQty: 'Ordered quantity',
  receivedQty: 'Received quantity',
  acceptedQty: 'Accepted quantity',
  rejectedQty: 'Rejected quantity',
  balanceAfterQty: 'Historical balance after receipt',
  batchNo: 'Batch',
  expiryDate: 'Expiry',
  placeOfSupplyName: 'Place of supply',
  supplierGstin: 'Supplier GSTIN',
  treatment: 'Tax treatment',
  cgst: 'CGST',
  sgst: 'SGST',
  igst: 'IGST',
  utgst: 'UTGST',
};

const OMIT_FIELDS = new Set([
  'id', 'version', 'createdAt', 'updatedAt', 'recordUpdate', 'deletedAt',
  'activeReceiptCount', 'source', 'fulfillment', 'lineId', 'poId', 'documentRevision',
  'supplierStateCode', 'placeOfSupplyCode', 'supplierStateName', 'componentRates',
  'vendorId', 'locationId', 'productId', 'staffId', 'number', 'costProvenance',
]);

const FLATTENED_OBJECTS = new Set(['taxBasis', 'taxComponents']);
const TAX_COMPONENT_KEYS = new Set(['cgst', 'sgst', 'utgst', 'igst']);
const PAISE_FIELDS = new Set(['subtotal', 'gstAmount', 'total', 'cgst', 'sgst', 'utgst', 'igst']);
const RUPEE_FIELDS = new Set(['unitPrice', 'actualUnitCost']);
const DATE_FIELDS = new Set(['poDate', 'expectedDate', 'receivedDate', 'expiryDate']);

const SUMMARY_FIELD_ORDER = [
  'poNumber', 'poDate', 'expectedDate', 'receivedDate',
  'vendorName', 'locationName', 'receivedBy', 'receiverMode', 'status',
  'supplierGstin', 'vendorGstNo', 'placeOfSupplyName', 'treatment',
  'vendorPhone', 'vendorAddress',
  'subtotal', 'cgst', 'sgst', 'utgst', 'igst', 'gstAmount', 'total',
];

const LINE_FIELD_ORDER = [
  'concentration', 'quantity', 'unitPrice', 'gst', 'subtotal', 'cgst', 'sgst', 'utgst', 'igst', 'gstAmount', 'total',
  'orderedQty', 'receivedQty', 'acceptedQty', 'rejectedQty', 'batchNo', 'expiryDate', 'actualUnitCost', 'balanceAfterQty',
];

const paiseFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatPaiseValue(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Not recorded';
  return paiseFormatter.format(value / 100);
}

function formatRupeeValue(value) {
  const text = String(value ?? '').trim();
  if (!text) return 'Not recorded';
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return text;
  const num = Number(text);
  if (!Number.isFinite(num)) return text;
  const frac = text.includes('.') ? text.split('.')[1].replace(/0+$/, '') : '';
  const decimals = Math.min(6, Math.max(2, frac.length));
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

function formatPercent(value) {
  const text = String(value ?? '').trim();
  if (!text) return 'Not recorded';
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return text.endsWith('%') ? text : `${text}%`;
  const [whole, frac = ''] = text.split('.');
  const cleanFrac = frac.replace(/0+$/, '');
  return `${cleanFrac ? `${whole}.${cleanFrac}` : whole}%`;
}

function formatTreatment(value) {
  if (value === 'igst') return 'IGST';
  if (value === 'cgst_sgst') return 'CGST + SGST';
  if (value === 'cgst_utgst') return 'CGST + UTGST';
  return value ? String(value).replaceAll('_', ' + ').toUpperCase() : 'Not recorded';
}

function formatEnum(key, value) {
  const raw = String(value);
  if (key === 'treatment') return formatTreatment(raw);
  if (key === 'receiverMode') {
    if (raw === 'staff') return 'Staff';
    if (raw === 'other') return 'Others';
  }
  return raw.replaceAll('_', ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function formatSummaryText(summary) {
  if (!summary) return '';
  return String(summary)
    .replace(/\bINR\s+(\d+(?:\.\d+)?)\s*→\s*(?:INR\s+)?(\d+(?:\.\d+)?)\b/g, (_, a, b) => `${formatRupeeValue(a)} → ${formatRupeeValue(b)}`)
    .replace(/\bINR\s+(\d+(?:\.\d+)?)\b/g, (_, a) => formatRupeeValue(a));
}

function fieldLabel(key, prefix = '') {
  const base = LABELS[key] || key.replace(/([A-Z])/g, ' $1').replace(/^\w/, (c) => c.toUpperCase());
  return prefix ? `${prefix}${base}` : base;
}

function flattenSnapshot(obj, prefix = '', keyPrefix = '') {
  const entries = [];
  if (!obj || typeof obj !== 'object') return entries;
  for (const key of Object.keys(obj)) {
    if (OMIT_FIELDS.has(key) || key === 'lines') continue;
    const value = obj[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const nextPrefix = FLATTENED_OBJECTS.has(key) ? prefix : `${fieldLabel(key, prefix)} / `;
      entries.push(...flattenSnapshot(value, nextPrefix, `${keyPrefix}${key}/`));
    } else {
      entries.push({ key, id: `${keyPrefix}${key}`, label: fieldLabel(key, prefix), value });
    }
  }
  return entries;
}

function sortEntries(entries, order) {
  const rank = new Map(order.map((k, i) => [k, i]));
  return [...entries].sort((a, b) => (rank.get(a.key) ?? 999) - (rank.get(b.key) ?? 999));
}

function collectDiffs(oldObj, nextObj, prefix = '', keyPrefix = '') {
  const diffs = [];
  const keys = new Set([...Object.keys(oldObj || {}), ...Object.keys(nextObj || {})]);
  for (const key of keys) {
    if (OMIT_FIELDS.has(key) || key === 'lines') continue;
    const a = oldObj?.[key];
    const b = nextObj?.[key];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    if ((a && typeof a === 'object' && !Array.isArray(a)) || (b && typeof b === 'object' && !Array.isArray(b))) {
      const nextPrefix = FLATTENED_OBJECTS.has(key) ? prefix : `${fieldLabel(key, prefix)} / `;
      diffs.push(...collectDiffs(a || {}, b || {}, nextPrefix, `${keyPrefix}${key}/`));
    } else if (!(TAX_COMPONENT_KEYS.has(key) && a == null && Number(b) === 0)) {
      diffs.push({ key, id: `${keyPrefix}${key}`, label: fieldLabel(key, prefix), before: a, after: b });
    }
  }
  return diffs;
}

function filterSummaryEntries(entries, { isLine = false } = {}) {
  return entries.filter(({ key, value }) => {
    if (isLine && key === 'productName') return false;
    if (TAX_COMPONENT_KEYS.has(key) && Number(value) === 0) return false;
    if (key === 'balanceAfterQty') return true;
    if (value == null || value === '') return false;
    return true;
  });
}

function formatActionLabel(action) {
  if (!action) return 'Event';
  return String(action).replaceAll('_', ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function actionTone(action) {
  const normalized = String(action || '').toLowerCase();
  if (normalized === 'created') return 'created';
  if (normalized === 'updated') return 'updated';
  if (normalized === 'deleted') return 'deleted';
  return 'neutral';
}

function DiffRow({ label, before, after }) {
  return <li className="procurement-history__diff-row">
    <span className="procurement-history__diff-label">{label}</span>
    <span className="procurement-history__diff-values">
      <span className="procurement-history__diff-before">{before}</span>
      <ArrowRight size={13} className="procurement-history__diff-arrow" aria-hidden="true" />
      <span className="procurement-history__diff-after">{after}</span>
    </span>
  </li>;
}

function SnapshotSummary({ snapshot, formatValue }) {
  const headerEntries = sortEntries(
    filterSummaryEntries(flattenSnapshot(snapshot)),
    SUMMARY_FIELD_ORDER,
  );
  const lines = Array.isArray(snapshot.lines) ? snapshot.lines : [];
  return <div className="procurement-history__snapshot">
    {headerEntries.length > 0 && <dl className="procurement-history__grid">
      {headerEntries.map((entry) => <div key={entry.id} className="procurement-history__kv">
        <dt>{entry.label}</dt>
        <dd>{formatValue(entry.key, entry.value)}</dd>
      </div>)}
    </dl>}
    {lines.length > 0 && <div className="procurement-history__items">
      <p className="procurement-history__items-title">Items ({lines.length})</p>
      <ul className="procurement-history__item-list">
        {lines.map((line, index) => {
          const lineEntries = sortEntries(
            filterSummaryEntries(flattenSnapshot(line), { isLine: true }),
            LINE_FIELD_ORDER,
          );
          return <li key={line.lineId || line.id || index} className="procurement-history__item">
            <div className="procurement-history__item-head">
              <strong>{line.productName || `Item ${index + 1}`}</strong>
            </div>
            {lineEntries.length > 0 && <dl className="procurement-history__item-meta">
              {lineEntries.map((entry) => <div key={entry.id}>
                <dt>{entry.label}</dt>
                <dd>{formatValue(entry.key, entry.value)}</dd>
              </div>)}
            </dl>}
          </li>;
        })}
      </ul>
    </div>}
  </div>;
}

function Changes({ before, after, action }) {
  const { date } = useAdminDateFormatters();
  if (!after) return <p className="procurement-history__empty">Previous and current values are unavailable for this legacy event.</p>;

  const formatValue = (key, value) => {
    if (value == null || value === '') return 'Not recorded';
    if (DATE_FIELDS.has(key)) return date(value);
    if (PAISE_FIELDS.has(key) && typeof value === 'number') return formatPaiseValue(value);
    if (RUPEE_FIELDS.has(key)) return formatRupeeValue(value);
    if (key === 'gst') return formatPercent(value);
    if (key === 'status' || key === 'treatment' || key === 'receiverMode') return formatEnum(key, value);
    return String(value);
  };

  if (!before || action === 'created') {
    return <>
      {!before && action !== 'created' && <p className="procurement-history__legacy-note">Prior values were not reliably saved. The following are known current values, not proof of every historical change.</p>}
      <SnapshotSummary snapshot={after} formatValue={formatValue} />
    </>;
  }

  const headerDiffs = sortEntries(collectDiffs(before, after), SUMMARY_FIELD_ORDER);
  const oldLines = before.lines || [];
  const nextLines = after.lines || [];
  const identity = (line) => line.lineId || line.id;
  const lineGroups = [];

  for (const line of oldLines) {
    const lineKey = identity(line);
    const next = nextLines.find((item) => identity(item) === lineKey);
    if (!next) {
      const removedFields = sortEntries(
        filterSummaryEntries(flattenSnapshot(line), { isLine: true }),
        LINE_FIELD_ORDER,
      );
      lineGroups.push({ type: 'removed', key: `removed-${lineKey}`, name: line.productName, fields: removedFields });
    } else {
      const diffs = sortEntries(collectDiffs(line, next), LINE_FIELD_ORDER);
      const oldPosition = oldLines.indexOf(line) + 1;
      const newPosition = nextLines.indexOf(next) + 1;
      if (oldPosition !== newPosition) {
        diffs.push({ key: 'position', id: 'position', label: 'Line position', before: oldPosition, after: newPosition });
      }
      if (diffs.length) {
        lineGroups.push({ type: 'edited', key: `edited-${lineKey}`, name: next.productName || line.productName, diffs });
      }
    }
  }

  for (const line of nextLines) {
    const lineKey = identity(line);
    if (!oldLines.some((item) => identity(item) === lineKey)) {
      const addedFields = sortEntries(
        filterSummaryEntries(flattenSnapshot(line), { isLine: true }),
        LINE_FIELD_ORDER,
      );
      lineGroups.push({ type: 'added', key: `added-${lineKey}`, name: line.productName, fields: addedFields });
    }
  }

  if (!headerDiffs.length && !lineGroups.length) {
    return <p className="procurement-history__empty">No business-field differences recorded.</p>;
  }

  return <div className="procurement-history__diff-container">
    {headerDiffs.length > 0 && <ul className="procurement-history__diff-list">
      {headerDiffs.map((diff) => <DiffRow
        key={diff.id}
        label={diff.label}
        before={formatValue(diff.key, diff.before)}
        after={formatValue(diff.key, diff.after)}
      />)}
    </ul>}
    {lineGroups.length > 0 && <div className="procurement-history__line-groups">
      {lineGroups.map((group) => <div
        key={group.key}
        className={`procurement-history__line-group procurement-history__line-group--${group.type}`}
      >
        <div className="procurement-history__line-group-head">
          <span className={`procurement-history__line-tag procurement-history__line-tag--${group.type}`}>
            {group.type === 'added' ? '+ Added' : group.type === 'removed' ? '− Removed' : 'Updated'}
          </span>
          <strong>{group.name}</strong>
        </div>
        {group.type === 'edited'
          ? <ul className="procurement-history__diff-list procurement-history__diff-list--nested">
              {group.diffs.map((diff) => <DiffRow
                key={diff.id}
                label={diff.label}
                before={formatValue(diff.key, diff.before)}
                after={formatValue(diff.key, diff.after)}
              />)}
            </ul>
          : group.fields.length > 0 && <dl className="procurement-history__item-meta">
              {group.fields.map((entry) => <div key={entry.id}>
                <dt>{entry.label}</dt>
                <dd>{formatValue(entry.key, entry.value)}</dd>
              </div>)}
            </dl>}
      </div>)}
    </div>}
  </div>;
}

function ChangesDrawer({ kind, record, onClose, openDocument, actionError, actionBusy }) {
  const can = useResourceActions(kind === 'po' ? 'purchase_order' : 'purchase_received');
  const { timestamp } = useAdminDateFormatters();
  const dialog = useRef(null);
  const [history, setHistory] = useState(null);
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    const element = dialog.current, opener = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    element.showModal();
    return () => { element.close(); document.body.style.overflow = overflow; if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setHistory(null); setError('');
    getDocumentHistory(kind, record.id, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setHistory(result); })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [kind, record.id, nonce]);

  const caption = kind === 'pr'
    ? 'Showing newest changes at the top. The recorded receiver is separate from the staff member who saved the change. Older saved documents may be unavailable.'
    : 'Showing newest changes at the top. Older saved documents may be unavailable.';

  return <dialog ref={dialog} className="po-activity-drawer procurement-history" aria-labelledby="saved-changes-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="po-activity-drawer__header">
      <div>
        <p className="po-activity-drawer__number">{record.number}</p>
        <h2 id="saved-changes-title">Changes history</h2>
      </div>
      <button
        type="button"
        className="admin-button admin-button--secondary procurement-history__close"
        onClick={onClose}
        autoFocus
        aria-label="Close changes history"
        data-testid="button-close-procurement-history"
      >
        <X size={15} aria-hidden="true" />
        <span>Close</span>
      </button>
    </header>
    <div className="po-activity-drawer__body">
      <div className="procurement-history__intro">
        <div className="procurement-history__intro-bar">
          <span className="procurement-history__order">Latest first</span>
          {history && (
            <span className="procurement-history__count" data-testid="text-procurement-history-count">
              {history.total} {history.total === 1 ? 'event' : 'events'}
            </span>
          )}
        </div>
        <p className="procurement-history__caption">{caption}</p>
      </div>
      {actionBusy && <p className="procurement-history__status" role="status">Loading saved document…</p>}
      {actionError && <p className="procurement-history__alert" role="alert">{actionError} Use the same document button to retry.</p>}
      {error ? <p className="procurement-history__alert" role="alert">{error} <button type="button" className="admin-button admin-button--secondary" data-testid="button-retry-procurement-history" onClick={() => setNonce((n) => n + 1)}>Retry history</button></p>
        : !history ? <p className="procurement-history__status" role="status">Loading changes…</p>
          : history.items.length ? <ol className="procurement-history__timeline" aria-label="Changes timeline">
            {history.items.map((event) => {
              const tone = actionTone(event.action);
              const isCreated = tone === 'created';
              const formattedSummary = formatSummaryText(event.summary);
              return <li
                key={event.id}
                className={`procurement-history__timeline-item procurement-history__timeline-item--${tone}`}
              >
                <span className={`procurement-history__node procurement-history__node--${tone}`} aria-hidden="true" />
                <article className="procurement-history__event" data-testid={`card-procurement-history-${event.id}`}>
                  <header className="procurement-history__event-header">
                    <div className="procurement-history__event-title">
                      <h3>
                        <span className={`procurement-history__action procurement-history__action--${tone}`}>
                          {formatActionLabel(event.action)}
                        </span>
                        <span className="procurement-history__revision">
                          {event.revision ? `Revision ${event.revision}` : 'Legacy event'}
                        </span>
                      </h3>
                    </div>
                    <p className="procurement-history__metadata">
                      <span>By <strong>{event.actor || 'Unavailable'}</strong></span>
                      <span className="procurement-history__dot" aria-hidden="true">·</span>
                      <time dateTime={event.at}>{timestamp(event.at, true)}</time>
                    </p>
                  </header>
                  {formattedSummary && <p className="procurement-history__summary">{formattedSummary}</p>}
                  <section className="procurement-history__details" aria-label={isCreated ? 'Recorded details' : 'Recorded field changes'}>
                    <Changes before={event.before} after={event.after} action={event.action} />
                  </section>
                  <footer className="procurement-history__documents">
                    <div className="procurement-history__doc-actions" role="group" aria-label="Saved document actions">
                      {event.revision ? <>
                        <button
                          type="button"
                          disabled={!can.print}
                          className="procurement-history__doc-btn"
                          data-testid={`button-view-saved-${event.id}`}
                          onClick={(e) => openDocument(event.revision, false, e.currentTarget)}
                        >
                          <FileSearch size={13} aria-hidden="true" />
                          <span>View document</span>
                        </button>
                        <button
                          type="button"
                          disabled={!can.print}
                          className="procurement-history__doc-btn"
                          data-testid={`button-download-saved-${event.id}`}
                          onClick={(e) => openDocument(event.revision, true, e.currentTarget)}
                        >
                          <FileDown size={13} aria-hidden="true" />
                          <span>Download PDF</span>
                        </button>
                      </> : <span className="procurement-history__doc-unavailable">Document unavailable — no historical layout was saved</span>}
                      {event.previousRevision ? <>
                        <button
                          type="button"
                          disabled={!can.print}
                          className="procurement-history__doc-btn procurement-history__doc-btn--subtle"
                          data-testid={`button-view-previous-${event.id}`}
                          onClick={(e) => openDocument(event.previousRevision, false, e.currentTarget)}
                        >
                          <FileSearch size={13} aria-hidden="true" />
                          <span>Previous document</span>
                        </button>
                        <button
                          type="button"
                          disabled={!can.print}
                          className="procurement-history__doc-btn procurement-history__doc-btn--subtle"
                          data-testid={`button-download-previous-${event.id}`}
                          onClick={(e) => openDocument(event.previousRevision, true, e.currentTarget)}
                        >
                          <FileDown size={13} aria-hidden="true" />
                          <span>Previous PDF</span>
                        </button>
                      </> : !isCreated && <span className="procurement-history__doc-unavailable">Previous document unavailable</span>}
                    </div>
                  </footer>
                </article>
              </li>;
            })}
          </ol>
          : <p className="procurement-history__empty">No changes recorded.</p>}
    </div>
  </dialog>;
}

/** Shared entry points used in listing Actions and saved record detail pages. */
export default function ProcurementDocumentActions({ kind, record, iconOnly = false, renderActions }) {
  const can = useResourceActions(kind === 'po' ? 'purchase_order' : 'purchase_received');
  const [history, setHistory] = useState(false);
  const [document, setDocument] = useState(null);
  const [busy, setBusy] = useState(false);
  const [busyKind, setBusyKind] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(null);
  const sequence = useRef(0);
  const documentOpener = useRef(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; sequence.current++; };
  }, [record.id]);
  async function open(revision, download = false, focusElement) {
    if (!can.print || (revision !== undefined && !can.history)) {
      setError('Print / Download PDF permission is required. Archived revisions also require View History.');
      return;
    }
    if (busy) return;
    if (focusElement) documentOpener.current = focusElement;
    const seq = ++sequence.current;
    setBusy(true); setBusyKind(download ? 'pdf' : 'document'); setError(''); setRetry({ revision, download });
    try {
      const saved = await getSavedDocument(kind, record.id, revision);
      if (!active.current || sequence.current !== seq) return;
      if (download) await downloadSavedDocument(saved);
      else setDocument(saved);
    } catch (cause) {
      if (active.current && sequence.current === seq) setError(`${cause.message} The business record remains saved. Retry reading/rendering; do not save another edit.`);
    } finally { if (active.current && sequence.current === seq) { setBusy(false); setBusyKind(null); } }
  }
  const Preview = kind === 'po' ? POInvoicePreview : PRDocumentPreview;
  const actionClass = iconOnly ? 'po-icon-action' : 'po-link';
  const actions = [
    { key: 'document', icon: iconOnly && busy && busyKind === 'document' ? Loader2 : FileSearch, label: `View document for ${record.number}`, menuLabel: 'View document', inlineText: !iconOnly && 'View document', className: actionClass,
      disabled: busy || !can.print, onSelect: (e) => open(undefined, false, e.currentTarget) },
    { key: 'pdf', icon: iconOnly && busy && busyKind === 'pdf' ? Loader2 : FileDown, label: `Download PDF for ${record.number}`, menuLabel: 'Download PDF', inlineText: !iconOnly && 'Download PDF', className: actionClass,
      disabled: busy || !can.print, onSelect: (e) => open(undefined, true, e.currentTarget) },
    { key: 'history', icon: History, label: `Changes history for ${record.number}`, menuLabel: 'Changes history', inlineText: !iconOnly && 'Changes history', className: actionClass,
      disabled: !can.history, onSelect: () => setHistory(true) },
  ];
  return <span className={`po-document-actions${iconOnly ? ' po-document-actions--icons' : ''}`}>
    {renderActions ? renderActions(actions) : <span className="po-actions" role="group" aria-label={`${record.number} document actions`}>
      <button type="button" className={actionClass} aria-label={`View document for ${record.number}`} title={iconOnly ? `View document for ${record.number}` : undefined} aria-busy={busy && busyKind === 'document' ? true : undefined} disabled={busy || !can.print} onClick={(e) => open(undefined, false, e.currentTarget)}>{iconOnly ? (busy && busyKind === 'document' ? <Loader2 size={17} className="po-icon-action__spinner" aria-hidden="true" /> : <FileSearch size={17} aria-hidden="true" />) : 'View document'}</button>
      <button type="button" className={actionClass} aria-label={`Download PDF for ${record.number}`} title={iconOnly ? `Download PDF for ${record.number}` : undefined} aria-busy={busy && busyKind === 'pdf' ? true : undefined} disabled={busy || !can.print} onClick={(e) => open(undefined, true, e.currentTarget)}>{iconOnly ? (busy && busyKind === 'pdf' ? <Loader2 size={17} className="po-icon-action__spinner" aria-hidden="true" /> : <FileDown size={17} aria-hidden="true" />) : 'Download PDF'}</button>
      <button type="button" className={actionClass} aria-label={`Changes history for ${record.number}`} title={iconOnly ? `Changes history for ${record.number}` : undefined} disabled={!can.history} onClick={() => setHistory(true)}>{iconOnly ? <History size={17} aria-hidden="true" /> : 'Changes history'}</button>
    </span>}
    {busy && <span role="status" className={iconOnly ? 'po-document-actions__sr-status' : undefined}>Loading saved document…</span>}
    {error && <span role="alert">{error} <button type="button" className="po-link" disabled={busy} onClick={(e) => open(retry?.revision, retry?.download, e.currentTarget)}>Retry document</button></span>}
    {history && can.history && <ChangesDrawer kind={kind} record={record} onClose={() => { sequence.current++; setBusy(false); setBusyKind(null); setHistory(false); }} openDocument={open} actionError={error} actionBusy={busy} />}
    {document && can.print && <Preview document={document} returnFocusElement={documentOpener.current} onClose={() => setDocument(null)} />}
  </span>;
}
