import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, CheckCircle2, Download, FileSpreadsheet, Upload, XCircle } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import AccessDenied from '../../components/admin/AccessDenied.jsx';
import MasterImportTabs from '../../components/admin/MasterImportTabs.jsx';
import { importOutcome, ImportConfirmation, countLabel } from '../../components/admin/ImportOutcome.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { getSession, reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import {
  downloadSymptomFile, importSymptoms, reviewSymptoms, sampleSymptoms,
} from '../../services/serverSymptoms.js';
import '../../excel-import.css';

const COLUMNS = 'Symptom Name · Status';
const EXPORT_COLUMNS = 'Symptom Name · Status · Created By · Created At · Updated By · Updated At';

export default function SymptomImportPage() {
  const { user } = useAdminSession();
  const can = useResourceActions('symptom');
  if (!can.import) {
    return <AccessDenied
      title="Import Symptom Data"
      heading="Symptom import is not permitted"
      testId="status-symptom-import-denied"
      message="Your saved role does not include the Import permission under Masters > Symptom."
    />;
  }
  return <SymptomImportWorkspace key={user.id} />;
}

function SymptomImportWorkspace() {
  const [, navigate] = useLocation();
  const [file, setFile] = useState(null);
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState('');
  const [samplePending, setSamplePending] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const busy = useRef(false);
  const sampleBusy = useRef(false);
  const sequence = useRef(0);
  const picker = useRef(null);
  const alive = useRef(true);
  const controllerRef = useRef(null);

  useEffect(() => {
    alive.current = true;
    const owner = getSession().user?.id;
    const unsubscribe = subscribeSession(() => {
      const session = getSession();
      if (session.user?.id !== owner || !['authenticated', 'renewing', 'renewal-error'].includes(session.status)) {
        sequence.current++;
        controllerRef.current?.abort();
        busy.current = false;
        setPending('');
        setReview(null);
        setFile(null);
        setError('');
        setMessage('');
        setUncertain(false);
        if (picker.current) picker.current.value = '';
      }
    });
    return () => {
      alive.current = false;
      sequence.current++;
      controllerRef.current?.abort();
      unsubscribe();
    };
  }, []);

  function replaceFile(next) {
    if (busy.current === 'commit' || uncertain) return;
    sequence.current++;
    busy.current = false;
    setPending('');
    setFile(next);
    setReview(null);
    setError('');
    setMessage('');
  }

  async function run(commit, reconcile = false) {
    if (!file || busy.current || (uncertain && !reconcile) || getSession().status !== 'authenticated' || (commit && !review?.valid)) return;
    const current = ++sequence.current;
    const owner = getSession().user?.id;
    const guard = reportingIdentityGuard();
    const active = () => alive.current && current === sequence.current && owner && getSession().user?.id === owner;
    const reviewed = review;
    busy.current = commit ? 'commit' : 'review';
    setPending(busy.current);
    setError('');
    setMessage('');
    setReview(null); // each commit attempt consumes the review
    try {
      if (commit) {
        const result = await importSymptoms(file, reviewed.digest, reviewed.validCount);
        guard();
        if (!active()) return;
        setMessage(importOutcome(result, `${countLabel(result.imported, 'symptom')} imported.`));
        setFile(null);
        setUncertain(false);
        if (picker.current) picker.current.value = '';
      } else {
        if (file.size > 2 * 1024 * 1024) throw new Error('File exceeds 2 MiB.');
        const result = await reviewSymptoms(file);
        guard();
        if (active()) {
          setReview({ ...result, filename: file.name });
          setUncertain(false);
          if (reconcile) {
            setMessage(result.rows.every((row) => !row.errors.length)
              ? 'Current server checks found no conflicts. Confirm explicitly only if the earlier batch is not already saved.'
              : 'Current server checks found conflicts. Your earlier batch may already be saved; inspect Symptom Master before retrying.');
          }
        }
      }
    } catch (cause) {
      if (active()) {
        setUncertain(Boolean(commit && cause.ambiguous));
        setError(`${cause.message || 'Symptom import failed.'}${commit && cause.ambiguous ? ' Outcome unknown; inspect Symptom Master before retrying.' : ''}`);
      }
    } finally {
      if (active()) {
        busy.current = false;
        setPending('');
      }
    }
  }

  async function sample(format) {
    if (sampleBusy.current || getSession().status !== 'authenticated') return;
    sampleBusy.current = true;
    const owner = getSession().user?.id;
    const identityGuard = reportingIdentityGuard();
    const controller = new AbortController();
    controllerRef.current = controller;
    setSamplePending(format);
    setError('');
    try {
      const blob = await sampleSymptoms(format, controller.signal);
      identityGuard();
      if (!alive.current || getSession().user?.id !== owner || controller.signal.aborted) return;
      downloadSymptomFile(blob, format, true);
    } catch (cause) {
      if (alive.current && !controller.signal.aborted) {
        setError(`Sample download failed (${format === 'xlsx' ? 'Excel' : 'CSV'}). ${cause.message || 'Retry.'}`);
      }
    } finally {
      sampleBusy.current = false;
      if (alive.current) setSamplePending('');
    }
  }

  const rows = review?.rows || [];
  const valid = rows.filter((row) => !row.errors.length);
  const invalid = rows.filter((row) => row.errors.length);

  return <AdminLayout title="Import Symptom Data">
    <div className="excel-import">
      <button type="button" className="excel-import__back" disabled={pending === 'commit'} onClick={() => navigate('/admin/masters/symptoms')}>
        <ArrowLeft size={16} aria-hidden="true" /> Back to Symptom Master
      </button>
      <div className="admin-page-head">
        <div>
          <h1>Import Symptom Data</h1>
          <p className="admin-page-head__description">Review checks your file without saving. Confirm to import valid new symptoms and skip invalid rows—existing records are never overwritten.</p>
        </div>
      </div>
      <MasterImportTabs kind="symptom" />
      <div className="excel-import__steps">
        <section className="excel-import__card" aria-labelledby="symptom-sample-title" aria-busy={Boolean(samplePending)}>
          <span className="excel-import__number">01</span>
          <div className="excel-import__icon"><FileSpreadsheet size={23} aria-hidden="true" /></div>
          <h2 id="symptom-sample-title">Download sample</h2>
          <p>Keep the sample headers and column order. Use a single worksheet for Excel files.</p>
          <details className="excel-import__help"><summary>Column guide, rules &amp; export format</summary>
            <div className="excel-import__help-body">
              <div className="excel-import__columns">
                <div className="excel-import__column-group"><strong>Import columns</strong><span>{COLUMNS}</span></div>
                <div className="excel-import__column-group"><strong>Export &amp; backup files</strong><span>{EXPORT_COLUMNS}</span></div>
              </div>
              <ul className="excel-import__rules">
                <li><strong>Uniqueness:</strong> Names must be unique across all symptoms, including inactive entries.</li>
                <li><strong>Status:</strong> Must be Active or Inactive.</li>
              </ul>
            </div>
          </details>
          <p className="excel-import__sample-note">Use the Excel (.xlsx) sample in Microsoft Excel so columns stay separated.</p>
          <div className="excel-import__sample-actions">
            <button type="button" className="admin-button" disabled={Boolean(samplePending)} onClick={() => sample('xlsx')} data-testid="button-sample-symptom-xlsx"><Download size={16} aria-hidden="true" /> Download Excel sample</button>
            <button type="button" className="admin-button admin-button--secondary" disabled={Boolean(samplePending)} onClick={() => sample('csv')} data-testid="button-sample-symptom-csv">Download CSV sample</button>
          </div>
          {samplePending && <p role="status">Preparing {samplePending === 'xlsx' ? 'Excel' : 'CSV'} sample…</p>}
        </section>
        <section className="excel-import__card" aria-labelledby="symptom-upload-title" aria-busy={Boolean(pending)}>
          <span className="excel-import__number">02</span>
          <div className="excel-import__icon"><Upload size={23} aria-hidden="true" /></div>
          <h2 id="symptom-upload-title">Upload &amp; review</h2>
          <p>Upload a UTF-8 CSV or Excel (.xlsx) file, up to 2 MiB. Max 5,000 data rows per file.</p>
          <label className="excel-import__picker">
            <FileSpreadsheet size={19} aria-hidden="true" />
            <span>{file ? file.name : 'Choose CSV or Excel file'}</span>
            <input
              ref={picker}
              aria-label="Symptom CSV or Excel file"
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={pending === 'commit' || uncertain}
              onChange={(event) => replaceFile(event.target.files?.[0] || null)}
              data-testid="input-symptom-import"
            />
          </label>
          <button type="button" className="admin-button" disabled={Boolean(pending) || !file || uncertain} onClick={() => run(false)} data-testid="button-review-symptom-import">
            {pending === 'review' ? 'Reviewing…' : pending === 'commit' ? 'Importing…' : 'Upload & review'}
          </button>
        </section>
      </div>
      {error && <div className="admin-feedback admin-feedback--error" role="alert">{error}</div>}
      {uncertain && <button type="button" className="admin-button admin-button--secondary" disabled={Boolean(pending)} onClick={() => run(false, true)}>Check current server conflicts (no writes)</button>}
      {message && <div className="admin-feedback" role="status" data-testid="status-symptom-import">{message}</div>}
      {review && <section className="excel-import__report" aria-labelledby="symptom-report-title" aria-live="polite" data-testid="symptom-excel-report">
        <div className="excel-import__report-head">
          <div>
            <p className="admin-page-head__eyebrow">Upload summary</p>
            <h2 id="symptom-report-title">{review.filename}</h2>
            <p>{review.valid ? 'Confirm to create valid symptoms; invalid entries will be skipped.' : 'No valid symptoms remain. Correct the file and review again.'} No rows have been saved by this review.</p>
          </div>
          <div className="excel-import__totals">
            <span className="excel-import__valid"><CheckCircle2 size={17} aria-hidden="true" /> {valid.length} valid</span>
            <span className="excel-import__invalid"><XCircle size={17} aria-hidden="true" /> {invalid.length} invalid</span>
          </div>
        </div>
        <div className="excel-import__results">
          <div>
            <h3>Valid data <span>{valid.length}</span></h3>
            {valid.length ? valid.map((row) => (
              <details key={row.row} open className="excel-import__row">
                <summary>Row {row.row} · {row.values.name} <span>Valid</span></summary>
                <dl>
                  <div><dt>Symptom Name</dt><dd>{row.values.name}</dd></div>
                  <div><dt>Status</dt><dd>{row.values.status}</dd></div>
                </dl>
              </details>
            )) : <p>No valid rows in this upload.</p>}
          </div>
          <div>
            <h3>Invalid data <span>{invalid.length}</span></h3>
            {invalid.length ? invalid.map((row) => (
              <details key={row.row} open className="excel-import__row excel-import__row--invalid">
                <summary>Row {row.row} · {row.values.name || '(unnamed)'} <span>{row.errors.length} error{row.errors.length === 1 ? '' : 's'}</span></summary>
                <dl>
                  <div><dt>Symptom Name</dt><dd>{row.values.name || '—'}</dd></div>
                  <div><dt>Status</dt><dd>{row.values.status || '—'}</dd></div>
                </dl>
                <ul>{row.errors.map((text, index) => <li key={index}>{text}</li>)}</ul>
              </details>
            )) : <p>No errors found. Confirm explicitly to import this batch.</p>}
          </div>
        </div>
        <button type="button" className="admin-button" disabled={Boolean(pending) || !review.valid || uncertain} onClick={() => run(true)} data-testid="button-confirm-symptom-import">
          <ImportConfirmation valid={valid.length} invalid={invalid.length} label="symptoms" />
        </button>
      </section>}
    </div>
  </AdminLayout>;
}
