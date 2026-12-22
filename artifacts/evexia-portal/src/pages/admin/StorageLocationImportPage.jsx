import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, CheckCircle2, Download, FileSpreadsheet, Upload, XCircle } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import MasterImportTabs from '../../components/admin/MasterImportTabs.jsx';
import { importOutcome, ImportConfirmation, countLabel } from '../../components/admin/ImportOutcome.jsx';
import { getSession, reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import { reviewLocations, importLocations } from '../../services/serverLocations.js';
import { downloadBlob } from '../../services/downloads.js';
import { EXCEL_TEMPLATES, sampleExcel } from '../../services/mockExcelImport.js';
import '../../excel-import.css';

export default function StorageLocationImportPage() {
  const [, navigate] = useLocation();
  const [file, setFile] = useState(null);
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState('');
  const [samplePending, setSamplePending] = useState('');
  const busy = useRef(false);
  const sampleBusy = useRef(false);
  const sequence = useRef(0);
  const picker = useRef(null);
  const alive = useRef(true);
  const sampleController = useRef(null);
  useEffect(() => {
    alive.current = true;
    const owner = getSession().user?.id;
    const unsubscribe = subscribeSession(() => {
      const session = getSession();
      if (session.user?.id !== owner || !['authenticated', 'renewing', 'renewal-error'].includes(session.status)) {
        sequence.current++;
        sampleController.current?.abort();
        busy.current = false;
        setPending('');
        setReview(null);
        setFile(null);
        setError('');
        setMessage('');
        if (picker.current) picker.current.value = '';
      }
    });
    return () => { alive.current = false; sequence.current++; sampleController.current?.abort(); unsubscribe(); };
  }, []);

  function replaceFile(next) {
    if (busy.current === 'commit') return;
    sequence.current++;
    sampleController.current?.abort();
    busy.current = false;
    setPending('');
    setFile(next);
    setReview(null);
    setError('');
    setMessage('');
  }

  async function run(commit) {
    if (!file || busy.current || getSession().status !== 'authenticated' || (commit && !review?.valid)) return;
    const current = ++sequence.current;
    const owner = getSession().user?.id;
    const guard = reportingIdentityGuard();
    const active = () => alive.current && current === sequence.current && owner && getSession().user?.id === owner;
    busy.current = commit ? 'commit' : 'review';
    setPending(commit ? 'commit' : 'review');
    setError('');
    setMessage('');
    const digest = review?.digest;
    setReview(null); // Every commit attempt consumes the review, including conflicts and lost responses.
    try {
      if (commit) {
        const result = await importLocations(file, digest);
        guard();
        if (!active()) return;
        setMessage(importOutcome(result, `${countLabel(result.imported, 'storage location')} imported.`));
        setFile(null);
        if (picker.current) picker.current.value = '';
      } else {
        if (file.size > 2 * 1024 * 1024) throw new Error('File exceeds 2 MiB.');
        const result = await reviewLocations(file);
        guard();
        if (active()) setReview({ ...result, filename: file.name });
      }
    } catch (cause) {
      if (active()) setError(`${cause.message || 'Storage Location import failed.'}${commit ? ' Review the file again before confirming another import; inspect shared records first if the save outcome is uncertain.' : ''}`);
    } finally {
      if (active()) { busy.current = false; setPending(''); }
    }
  }

  async function sample(format) {
    if (sampleBusy.current || getSession().status !== 'authenticated') return;
    sampleBusy.current = true;
    const current = sequence.current;
    const owner = getSession().user?.id;
    const identityGuard = reportingIdentityGuard();
    const active = () => alive.current && current === sequence.current && owner && getSession().user?.id === owner;
    const guard = () => {
      identityGuard();
      if (!active()) throw new Error('Sample download cancelled. Retry from the current screen.');
    };
    const controller = new AbortController();
    sampleController.current = controller;
    setSamplePending(format);
    setError('');
    try {
      const template = EXCEL_TEMPLATES['storage-location'];
      const csv = [template.columns, ...template.sample].map((row) =>
        row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')).join('\r\n');
      const blob = format === 'csv'
        ? new Blob([`\uFEFF${csv}\r\n`], { type: 'text/csv;charset=utf-8' })
        : sampleExcel('storage-location');
      await downloadBlob(blob, `evexia-storage-locations.${format}`,
        { source: 'storage_location', kind: 'template', format: format.toUpperCase() },
        { guard, signal: controller.signal });
    } catch (cause) {
      if (active()) setError(`Sample download failed (${format === 'xlsx' ? 'Excel' : 'CSV'}). ${cause.message || 'Retry this download.'}`);
    } finally {
      sampleBusy.current = false;
      if (alive.current) setSamplePending('');
    }
  }

  const valid = review?.rows.filter((row) => !row.errors.length) || [];
  const invalid = review?.rows.filter((row) => row.errors.length) || [];
  const rowValues = (row) => <dl><div><dt>Storage Location</dt><dd>{row.name || '—'}</dd></div><div><dt>PIN Code</dt><dd>{row.pincode || 'Not captured'}</dd></div><div><dt>Country Code</dt><dd>{row.countryCode || 'Not captured'}</dd></div><div><dt>State/UT</dt><dd>{row.state || 'Not captured'}</dd></div><div><dt>City</dt><dd>{row.city || 'Not captured'}</dd></div><div><dt>Address</dt><dd>{row.address || '—'}</dd></div><div><dt>Status</dt><dd>{row.status || '—'}</dd></div></dl>;
  return <AdminLayout title="Import Storage Location Data">
    <div className="excel-import excel-import--storage-location">
      <button type="button" className="excel-import__back" disabled={pending === 'commit'} onClick={() => navigate('/admin/masters/storage-locations')}><ArrowLeft size={16} aria-hidden="true" /> Back to Storage Location Master</button>
      <div className="admin-page-head">
        <div><h1>Import Storage Location Data</h1>
          <p className="admin-page-head__description">Review checks your file without saving. Confirm to import valid new storage locations and skip invalid rows—existing records are never overwritten.</p>
        </div>
      </div>
      <MasterImportTabs kind="storage-location" />
      <div className="excel-import__steps">
        <section className="excel-import__card" aria-labelledby="excel-sample-title" aria-busy={Boolean(samplePending)}>
          <span className="excel-import__number">01</span>
          <div className="excel-import__icon"><FileSpreadsheet size={23} aria-hidden="true" /></div>
          <h2 id="excel-sample-title">Download sample</h2>
          <p>Keep the sample headers and column order. Use a single worksheet for Excel files.</p>
          <details className="excel-import__help"><summary>Column guide, rules &amp; export format</summary>
            <div className="excel-import__help-body">
              <div className="excel-import__columns">
                <div className="excel-import__column-group"><strong>Import columns</strong><span>Storage Location · Address · Status · PIN Code · Country Code · State/UT · City</span></div>
                <div className="excel-import__column-group"><strong>Export &amp; backup files</strong><span>Storage Location · Address · Status · PIN Code · Country Code · State/UT · City · Created By · Created At · Updated By · Updated At</span></div>
              </div>
              <ul className="excel-import__rules">
                <li><strong>Geography:</strong> PIN Code, Country Code, State/UT, and City are optional.</li>
                <li><strong>Uniqueness:</strong> Names must be unique among non-deleted locations, including inactive records.</li>
              </ul>
            </div>
          </details>
          <p className="excel-import__sample-note">Use the Excel (.xlsx) sample in Microsoft Excel so columns stay separated.</p>
          <div className="excel-import__sample-actions">
            <button type="button" className="admin-button" disabled={Boolean(samplePending)} onClick={() => sample('xlsx')}><Download size={16} aria-hidden="true" /> Download Excel sample</button>
            <button type="button" className="admin-button admin-button--secondary" disabled={Boolean(samplePending)} onClick={() => sample('csv')}>Download CSV sample</button>
          </div>
          {samplePending && <p role="status">Preparing {samplePending === 'xlsx' ? 'Excel' : 'CSV'} sample…</p>}
        </section>
        <section className="excel-import__card" aria-labelledby="excel-upload-title" aria-busy={Boolean(pending)}>
          <span className="excel-import__number">02</span>
          <div className="excel-import__icon"><Upload size={23} aria-hidden="true" /></div>
          <h2 id="excel-upload-title">Upload &amp; review</h2>
          <p>Upload a UTF-8 CSV or Excel (.xlsx) file, up to 2 MiB. Max 5,000 data rows per file.</p>
          <label className="excel-import__picker">
            <FileSpreadsheet size={19} aria-hidden="true" /><span>{file ? file.name : 'Choose CSV or Excel file'}</span>
            <input ref={picker} aria-label="Storage Location CSV or Excel file" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={pending === 'commit'} onChange={(event) => replaceFile(event.target.files?.[0] || null)} data-testid="input-storage-import" />
          </label>
          <button type="button" className="admin-button" disabled={Boolean(pending) || !file} onClick={() => run(false)}>{pending === 'review' ? 'Reviewing…' : pending === 'commit' ? 'Importing…' : 'Upload & review'}</button>
        </section>
      </div>
      {error && <div className="admin-feedback admin-feedback--error" role="alert">{error}</div>}
      {message && <div className="admin-feedback" role="status">{message}</div>}
      {review && <section className="excel-import__report" aria-labelledby="excel-report-title" aria-live="polite" data-testid="storage-location-excel-report">
        <div className="excel-import__report-head">
          <div><p className="admin-page-head__eyebrow">Upload summary</p><h2 id="excel-report-title">{review.filename}</h2>
            <p>{review.valid ? 'Confirm to import the valid entries and skip the invalid rows below.' : 'No valid entries remain. Correct the file and review again.'} No rows have been saved by this review.</p>
          </div>
          <div className="excel-import__totals"><span className="excel-import__valid"><CheckCircle2 size={17} aria-hidden="true" /> {valid.length} valid</span><span className="excel-import__invalid"><XCircle size={17} aria-hidden="true" /> {invalid.length} invalid</span></div>
        </div>
        <div className="excel-import__results">
          <div><h3>Valid data <span>{valid.length}</span></h3>{valid.length ? valid.map((row) => <details key={row.row} className="excel-import__row"><summary>Row {row.row} · {row.name} <span>Valid</span></summary>{rowValues(row)}</details>) : <p>No valid rows in this upload.</p>}</div>
          <div><h3>Invalid data <span>{invalid.length}</span></h3>{invalid.length ? invalid.map((row) => <details key={row.row} open className="excel-import__row excel-import__row--invalid"><summary>Row {row.row} · {row.name || '(unnamed)'} <span>{row.errors.length} error{row.errors.length === 1 ? '' : 's'}</span></summary>{rowValues(row)}<ul>{row.errors.map((text, index) => <li key={index}>{text}</li>)}</ul></details>) : <p>No errors found. Confirm explicitly to import this batch.</p>}</div>
        </div>
        <button type="button" className="admin-button" disabled={Boolean(pending) || !review.valid} onClick={() => run(true)} data-testid="button-confirm-storage-import"><ImportConfirmation valid={valid.length} invalid={invalid.length} label="locations" /></button>
      </section>}
    </div>
  </AdminLayout>;
}
