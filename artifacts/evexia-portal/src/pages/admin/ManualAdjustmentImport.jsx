import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, CheckCircle2, Download, FileSpreadsheet, Upload, XCircle } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { ImportConfirmation } from '../../components/admin/ImportOutcome.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { hasCapability } from '../../auth/capabilities.js';
import { commitAdjustmentImport, downloadAdjustmentSample, reviewAdjustmentImport } from '../../services/serverInventory.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { MANUAL_ADJUSTMENTS_PATH } from '../../services/stockStatusNavigation.js';
import '../../excel-import.css';

const SAMPLE_COLUMNS = [
  'Allergen', 'Direction', 'Quantity', 'Storage Location',
  'Batch Number', 'Expiry date', 'Reason',
];

function rowDetails(row) {
  const fields = [
    ['Allergen', row.allergen || '—'],
    ['Direction', row.direction === 'add' ? 'Add' : row.direction === 'reduce' ? 'Reduce' : (row.direction || '—')],
    ['Quantity', row.quantity ? `${row.quantity} ml` : '—'],
    ['Storage Location', row.location || '—'],
    ['Batch Number', row.batchNo || '—'],
    ['Expiry date', row.expiryDate || '—'],
    ['Reason', row.reason || '—'],
  ];
  if (row.before != null && row.after != null) {
    fields.push(['Lot Balance', `${row.before} → ${row.after} ml (${row.delta})`]);
  }
  return (
    <dl className="excel-import__values">
      {fields.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}

export default function ManualAdjustmentImport() {
  const { user } = useAdminSession();
  if (!hasCapability(user, 'stock_status', 'adjustment_import')) {
    return (
      <AdminLayout title="Import Manual Adjustments">
        <div className="admin-empty" role="alert" data-testid="status-adjustment-import-denied">
          <strong>Access restricted</strong>
          <p>Import manual adjustments permission is required.</p>
        </div>
      </AdminLayout>
    );
  }
  return <ManualAdjustmentImportInner key={user?.id} />;
}

function ManualAdjustmentImportInner() {
  const [, navigate] = useLocation();
  const [file, setFile] = useState(null);
  const [review, setReview] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState('');
  const [samplePending, setSamplePending] = useState(false);
  const busy = useRef(false);
  const sampleBusy = useRef(false);
  const picker = useRef(null);
  const alive = useRef(true);

  useEffect(() => () => { alive.current = false; }, []);

  function replaceFile(next) {
    setFile(next);
    setReview(null);
    setResult(null);
    setError('');
    setMessage('');
  }

  async function handleSample() {
    if (sampleBusy.current) return;
    sampleBusy.current = true;
    setSamplePending(true);
    setError('');
    try {
      const blob = await downloadAdjustmentSample();
      downloadServerBlob(blob, 'evexia-manual-adjustments-sample.xlsx');
    } catch (e) {
      if (alive.current) setError(e.message || 'Sample download failed. Retry.');
    } finally {
      sampleBusy.current = false;
      if (alive.current) setSamplePending(false);
    }
  }

  async function handleReview() {
    if (busy.current || !file) return;
    busy.current = true;
    setPending('review');
    setError('');
    setMessage('');
    setResult(null);
    try {
      const data = await reviewAdjustmentImport(file);
      if (!alive.current) return;
      setReview(data);
    } catch (e) {
      if (alive.current) {
        setReview(null);
        setError(e.message || 'File review failed. Check the Excel template and retry.');
      }
    } finally {
      busy.current = false;
      if (alive.current) setPending('');
    }
  }

  async function handleCommit() {
    if (busy.current || !file || !review || !review.valid) return;
    busy.current = true;
    setPending('commit');
    setError('');
    setMessage('');
    try {
      const data = await commitAdjustmentImport(file, review.digest);
      if (!alive.current) return;
      setResult(data);
      setReview(null);
      setFile(null);
      if (picker.current) picker.current.value = '';
      setMessage(
        `Recorded ${data.imported} manual adjustment${data.imported === 1 ? '' : 's'}`
        + (data.skipped ? ` and skipped ${data.skipped} invalid row${data.skipped === 1 ? '' : 's'}.` : '.'),
      );
    } catch (e) {
      if (alive.current) setError(e.message || 'Import could not be confirmed. Review the file again before retrying.');
    } finally {
      busy.current = false;
      if (alive.current) setPending('');
    }
  }

  const validRows = (review?.rows || []).filter((r) => !r.errors.length);
  const invalidRows = (review?.rows || []).filter((r) => r.errors.length > 0);

  return (
    <AdminLayout title="Import Manual Adjustments">
      <div className="excel-import">
        <button
          type="button"
          className="excel-import__back"
          disabled={pending === 'commit'}
          onClick={() => navigate(MANUAL_ADJUSTMENTS_PATH)}
          data-testid="button-back-adjustments"
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to Manual Adjustment
        </button>
        <div className="admin-page-head">
          <div>
            <h1>Import Manual Adjustments</h1>
            <p className="admin-page-head__description">
              Review checks every row against current stock without saving. Confirm to record valid adjustments as append-only entries and skip invalid rows.
            </p>
          </div>
        </div>
        <div className="excel-import__steps">
          <section className="excel-import__card" aria-labelledby="adj-sample-title" aria-busy={samplePending}>
            <span className="excel-import__number">01</span>
            <div className="excel-import__icon"><FileSpreadsheet size={23} aria-hidden="true" /></div>
            <h2 id="adj-sample-title">Download Excel sample</h2>
            <p>Keep the 7 sample headers in exact order on a single worksheet.</p>
            <details className="excel-import__help">
              <summary>Column guide &amp; rules</summary>
              <div className="excel-import__help-body">
                <div className="excel-import__columns">
                  <div className="excel-import__column-group">
                    <strong>Sample columns (exact order)</strong>
                    <span>{SAMPLE_COLUMNS.join(' · ')}</span>
                  </div>
                </div>
                <ul className="excel-import__rules">
                  <li><strong>Allergen:</strong> Individual allergen name (include concentration if multiple share a name) or Allergen ID. Adding stock requires an active allergen.</li>
                  <li><strong>Direction:</strong> Enter <code>add</code> to create a new adjustment lot or <code>reduce</code> to deduct from an existing usable lot.</li>
                  <li><strong>Quantity:</strong> Positive amount in ml (0.01 to 1,000,000; up to 6 decimals rounded half-up to 2 places).</li>
                  <li><strong>Storage Location:</strong> Active location name (or ID) for additions; location name, ID, or <code>Unallocated</code> for reductions.</li>
                  <li><strong>Batch Number:</strong> Optional for additions. For reductions, enter the batch number or Lot ID when multiple usable lots exist at that location.</li>
                  <li><strong>Expiry date:</strong> Optional <code>YYYY-MM-DD</code> for additions; leave blank for reductions.</li>
                  <li><strong>Reason:</strong> Required plain-text explanation (up to 2,000 characters).</li>
                </ul>
              </div>
            </details>
            <div className="excel-import__sample-actions">
              <button type="button" className="admin-button" disabled={samplePending} onClick={() => void handleSample()} data-testid="button-download-adjustment-sample">
                <Download size={16} aria-hidden="true" /> {samplePending ? 'Preparing sample…' : 'Download Excel sample'}
              </button>
            </div>
          </section>

          <section className="excel-import__card" aria-labelledby="adj-upload-title" aria-busy={Boolean(pending)}>
            <span className="excel-import__number">02</span>
            <div className="excel-import__icon"><Upload size={23} aria-hidden="true" /></div>
            <h2 id="adj-upload-title">Upload &amp; review</h2>
            <p>Upload a genuine single-sheet Excel (.xlsx) file, up to 2 MiB. Max 5,000 data rows per file.</p>
            <label className="excel-import__picker">
              <FileSpreadsheet size={19} aria-hidden="true" />
              <span>{file ? file.name : 'Choose Excel (.xlsx) file'}</span>
              <input
                ref={picker}
                aria-label="Manual adjustments Excel file"
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                disabled={pending === 'commit'}
                onChange={(e) => replaceFile(e.target.files?.[0] || null)}
                data-testid="input-adjustment-import"
              />
            </label>
            <button
              type="button"
              className="admin-button"
              disabled={Boolean(pending) || !file}
              onClick={() => void handleReview()}
              data-testid="button-review-adjustment-import"
            >
              {pending === 'review' ? 'Reviewing…' : pending === 'commit' ? 'Importing…' : 'Upload & review'}
            </button>
          </section>
        </div>

        {error && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="status-adjustment-import-error">{error}</div>}
        {message && <div className="admin-feedback" role="status" data-testid="status-adjustment-import-success">{message}</div>}

        {review && (
          <section className="excel-import__report" aria-labelledby="adj-report-title" aria-live="polite" data-testid="adjustment-import-report">
            <div className="excel-import__report-head">
              <div>
                <p className="admin-page-head__eyebrow">Upload summary</p>
                <h2 id="adj-report-title">{review.filename}</h2>
                <p>
                  {review.valid
                    ? 'Confirm to record valid adjustments as append-only entries and skip invalid rows.'
                    : 'No valid rows remain. Correct the Excel file and review again.'}{' '}
                  No stock has been changed by this review.
                </p>
              </div>
              <div className="excel-import__totals">
                <span className="excel-import__valid"><CheckCircle2 size={17} aria-hidden="true" /> {validRows.length} valid</span>
                <span className="excel-import__invalid"><XCircle size={17} aria-hidden="true" /> {invalidRows.length} invalid</span>
              </div>
            </div>
            <div className="excel-import__results">
              <div>
                <h3>Valid rows <span>{validRows.length}</span></h3>
                {validRows.length ? validRows.map((row) => (
                  <details key={row.row} className="excel-import__row">
                    <summary>Row {row.row} · {row.allergen} · {row.direction === 'add' ? 'Add' : 'Reduce'} {row.quantity} ml <span>Valid</span></summary>
                    {rowDetails(row)}
                  </details>
                )) : <p>No valid rows in this upload.</p>}
              </div>
              <div>
                <h3>Invalid rows <span>{invalidRows.length}</span></h3>
                {invalidRows.length ? invalidRows.map((row) => (
                  <details key={row.row} open className="excel-import__row excel-import__row--invalid">
                    <summary>Row {row.row} · {row.allergen || '(unspecified allergen)'} <span>{row.errors.length} error{row.errors.length === 1 ? '' : 's'}</span></summary>
                    {rowDetails(row)}
                    <ul>{row.errors.map((text, idx) => <li key={idx}>{text}</li>)}</ul>
                  </details>
                )) : <p>No errors found. Confirm explicitly to commit this batch.</p>}
              </div>
            </div>
            <button
              type="button"
              className="admin-button"
              disabled={Boolean(pending) || !review.valid}
              onClick={() => void handleCommit()}
              data-testid="button-confirm-adjustment-import"
            >
              <ImportConfirmation valid={validRows.length} invalid={invalidRows.length} label="manual adjustments" />
            </button>
          </section>
        )}

        {result && result.items?.length > 0 && (
          <section className="excel-import__report" aria-live="polite" data-testid="adjustment-import-result">
            <div className="excel-import__report-head">
              <div>
                <p className="admin-page-head__eyebrow">Committed adjustments</p>
                <h2>{result.imported} recorded{result.skipped ? ` · ${result.skipped} skipped` : ''}</h2>
              </div>
            </div>
            <div className="excel-import__results">
              <div>
                {result.items.map((item) => (
                  <p key={item.id}>
                    Row {item.row} · <strong>{item.allergen}</strong> · {item.direction === 'add' ? 'Added' : 'Reduced'} {item.quantity} {item.unit} at {item.location} (balance now {item.after} {item.unit})
                  </p>
                ))}
              </div>
            </div>
          </section>
        )}
      </div>
    </AdminLayout>
  );
}
