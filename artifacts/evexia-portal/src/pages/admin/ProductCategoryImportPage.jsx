import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, CheckCircle2, Download, FileSpreadsheet, Upload, XCircle } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import MasterImportTabs from '../../components/admin/MasterImportTabs.jsx';
import { importOutcome, ImportConfirmation, countLabel } from '../../components/admin/ImportOutcome.jsx';
import { getSession, reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import { reviewProductCategories, importProductCategories, sampleProductCategories, downloadProductCategoryFile, listProductCategories } from '../../services/serverProductCategories.js';
import * as balances from '../../services/serverOpeningBalances.js';
import '../../excel-import.css';

export default function ProductCategoryImportPage({ openingBalance = false }) {
  const title = openingBalance ? 'Opening Balance' : 'Allergen Category';
  const singular = openingBalance ? 'opening balance' : 'allergen category';
  const plural = openingBalance ? 'opening balances' : 'allergen categories';
  const listPath = openingBalance ? '/admin/masters/opening-balances' : '/admin/masters/product-categories';
  const kind = openingBalance ? 'opening-balance' : 'product-category';
  const reviewFile = openingBalance ? balances.reviewOpeningBalances : reviewProductCategories;
  const commitFile = openingBalance ? balances.importOpeningBalances : importProductCategories;
  const sampleFile = openingBalance ? balances.sampleOpeningBalances : sampleProductCategories;
  const downloadFile = openingBalance ? balances.downloadOpeningBalanceFile : downloadProductCategoryFile;
  const listRecords = openingBalance ? balances.listOpeningBalances : listProductCategories;
  const [, navigate] = useLocation();
  const [file, setFile] = useState(null);
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const busy = useRef(false);
  const sequence = useRef(0);
  const picker = useRef(null);
  const alive = useRef(true);
  const controller = useRef(null);
  useEffect(() => {
    alive.current = true;
    const owner = getSession().user?.id;
    const unsubscribe = subscribeSession(() => {
      if (getSession().user?.id !== owner) {
        sequence.current++; controller.current?.abort(); busy.current = false; setFile(null); setReview(null);
        setError(''); setMessage(''); setPending(''); setUncertain(false);
        if (picker.current) picker.current.value = '';
      }
    });
    return () => { alive.current = false; sequence.current++; controller.current?.abort(); unsubscribe(); };
  }, []);
  function replaceFile(next) {
    sequence.current++;
    controller.current?.abort();
    busy.current = false;
    setPending('');
    setFile(next);
    setReview(null);
    setError('');
    setMessage('');
    // New bytes never resolve an uncertain commit outcome.
  }
  async function run(operation, format) {
    if (busy.current || getSession().status !== 'authenticated') return;
    if (['review', 'commit'].includes(operation) && (!file || uncertain || (operation === 'commit' && !review?.valid))) return;
    busy.current = true;
    const current = ++sequence.current;
    const guard = reportingIdentityGuard();
    const active = () => alive.current && current === sequence.current;
    setPending(operation); setError(''); setMessage('');
    controller.current = new AbortController();
    const digest = review?.digest;
    if (operation === 'commit' || operation === 'review') setReview(null);
    try {
      if (operation === 'sample') {
        const blob = await sampleFile(format, controller.current.signal);
        guard();
        if (active()) downloadFile(blob, format, true);
      } else if (operation === 'reconcile') {
        // A successful authenticated read is mandatory before allowing a fresh
        // review after a lost commit response; never replay the original commit.
        const result = await listRecords({ query: '', status: 'all', limit: 10, offset: 0 }, controller.current.signal);
        guard();
        if (active()) { setUncertain(false); setReview(null); setMessage(`Server has ${result.total} non-deleted ${plural}. Inspect the list and compare it with your file before reviewing again. Duplicates will be rejected.`); }
      } else if (operation === 'review') {
        if (file.size > 2 * 1024 * 1024) throw new Error('File exceeds 2 MiB.');
        const result = await reviewFile(file);
        guard();
        if (active()) setReview({ ...result, filename: file.name });
      } else {
        const result = await commitFile(file, digest);
        guard();
        if (active()) { setMessage(importOutcome(result, `${countLabel(result.imported, singular, plural)} imported.`)); setFile(null); if (picker.current) picker.current.value = ''; }
      }
    } catch (cause) {
      try { guard(); } catch { return; }
      if (active()) { setError(`${cause.message}${operation === 'commit' ? ' Review the file again before confirming another import; inspect shared records first if the save outcome is uncertain.' : ''}`); if (operation === 'commit') { setReview(null); setUncertain(Boolean(cause.ambiguous)); } }
    } finally { if (active()) { busy.current = false; setPending(''); } }
  }
  const valid = review?.rows.filter((row) => !row.errors.length) || [];
  const invalid = review?.rows.filter((row) => row.errors.length) || [];
  function rowValues(row) {
    if (openingBalance) {
      const fields = [
        ['startYear', 'Financial Start Year'],
        ['endYear', 'Financial End Year'],
        ...(row.doctorNumber ? [['doctorNumber', 'Doctor ID']] : []),
        ...(row.doctorName ? [['doctorName', 'Doctor Name']] : []),
        ['registrationNumber', 'Doctor Registration Number'],
        ['amount', 'Opening Balance'],
        ['status', 'Status'],
      ];
      return <dl>{fields.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{row[key] || '—'}</dd></div>)}</dl>;
    }
    return <dl><div><dt>Allergen Category Name</dt><dd>{row.name || '—'}</dd></div><div><dt>Description</dt><dd>{row.description || '—'}</dd></div><div><dt>Tags</dt><dd>{row.tags?.length ? row.tags.join(', ') : '—'}</dd></div><div><dt>Status</dt><dd>{row.status || '—'}</dd></div></dl>;
  }
  return <AdminLayout title={`Import ${title} Master`}>
    <div className={`excel-import excel-import--${kind}`}>
    <button type="button" className="excel-import__back" disabled={pending === 'commit'} onClick={() => navigate(listPath)}><ArrowLeft size={16} aria-hidden="true" /> Back to {title} Master</button>
    <div className="admin-page-head"><div><h1>Import {title} data</h1><p className="admin-page-head__description">Review checks your file without saving. Confirm to import valid new {plural} and skip invalid rows—existing records are never overwritten.</p></div></div>
    <MasterImportTabs kind={kind} />
    <div className="excel-import__steps">
      <section className="excel-import__card" aria-labelledby="excel-sample-title">
        <span className="excel-import__number">01</span>
        <div className="excel-import__icon"><FileSpreadsheet size={23} aria-hidden="true" /></div>
        <h2 id="excel-sample-title">Download sample</h2>
        <p>Keep the sample headers and column order. Use a single worksheet for Excel files.</p>
        {openingBalance ? (
          <details className="excel-import__help"><summary>Column guide, rules &amp; export format</summary>
            <div className="excel-import__help-body">
              <div className="excel-import__columns">
                <div className="excel-import__column-group"><strong>Sample columns (pre-filled with active doctors)</strong><span>Financial Start Year · Financial End Year · Doctor ID · Doctor Name · Doctor Registration Number · Opening Balance · Status</span></div>
                <div className="excel-import__column-group"><strong>Legacy &amp; export files</strong><span>5-column legacy files and 9-column server exports (without Doctor ID and Doctor Name; audit columns are ignored on import) remain supported.</span></div>
              </div>
              <ul className="excel-import__rules">
                <li><strong>Active-doctor sample:</strong> The downloaded sample pre-fills all active, non-deleted doctors (up to 1,000) with the current April–March financial year, 0.00 balance, and active status.</li>
                <li><strong>Financial year:</strong> Start year 1900–9998; end year must be the exact following year.</li>
                <li><strong>Doctor &amp; uniqueness:</strong> Provide Doctor ID, Doctor Registration Number, or both (both must match the same active shared Doctor; Doctor Name is for reference only). Doctor/year pairs must be unique among non-deleted records, including inactive ones.</li>
                <li><strong>Opening Balance:</strong> Signed amounts within ±9999999999999.99 with up to 2 decimals (including 0), never rounded. Keep long amounts as Excel text.</li>
                <li><strong>Blocked content:</strong> No .xls, formulas, macros, external links, or internal UUID/version/deletion columns. Split files above 1,000 rows.</li>
              </ul>
            </div>
          </details>
        ) : (
          <details className="excel-import__help"><summary>Column guide, rules &amp; export format</summary>
            <div className="excel-import__help-body">
              <div className="excel-import__columns">
                <div className="excel-import__column-group"><strong>Import columns</strong><span>Allergen Category Name · Description · Tags (optional) · Status</span></div>
                <div className="excel-import__column-group"><strong>Export &amp; backup files</strong><span>Allergen Category Name · Description · Tags · Status · Created By · Created At · Updated By · Updated At</span></div>
              </div>
              <ul className="excel-import__rules">
                <li><strong>Optional fields &amp; Tags:</strong> Description and Tags are optional. Separate multiple tags with commas (up to 20 tags, 1–80 characters each).</li>
                <li><strong>Uniqueness:</strong> Names must be unique among non-deleted allergen categories, including inactive records.</li>
              </ul>
            </div>
          </details>
        )}
        <p className="excel-import__sample-note">Use the Excel (.xlsx) sample in Microsoft Excel so columns stay separated.</p>
        <div className="excel-import__sample-actions">
          <button type="button" className="admin-button" disabled={Boolean(pending)} onClick={() => run('sample', 'xlsx')}><Download size={16} aria-hidden="true" /> Download Excel sample</button>
          <button type="button" className="admin-button admin-button--secondary" disabled={Boolean(pending)} onClick={() => run('sample', 'csv')}>Download CSV sample</button>
        </div>
      </section>
      <section className="excel-import__card" aria-labelledby="excel-upload-title" aria-busy={Boolean(pending)}>
        <span className="excel-import__number">02</span>
        <div className="excel-import__icon"><Upload size={23} aria-hidden="true" /></div>
        <h2 id="excel-upload-title">Upload &amp; review</h2><p>Upload a UTF-8 CSV or Excel (.xlsx) file (up to 2 MiB and 1,000 rows).</p>
        {openingBalance && <p>This register does not post ledger entries or change legacy browser-local balances.</p>}
        <label className="excel-import__picker"><FileSpreadsheet size={19} aria-hidden="true" /><span>{file?.name || 'Choose CSV or Excel file'}</span><input ref={picker} aria-label={`${title} CSV or Excel file`} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={pending === 'commit'} onChange={(event) => replaceFile(event.target.files?.[0] || null)} data-testid={openingBalance ? 'input-opening-balance-import' : 'input-category-import'} /></label>
        <button type="button" className="admin-button" disabled={!file || Boolean(pending) || uncertain} onClick={() => run('review')}>{pending === 'review' ? 'Reviewing…' : pending === 'commit' ? 'Importing…' : 'Upload & review'}</button>
      </section>
    </div>
    {pending && <p role="status">{pending === 'commit' ? 'Importing…' : 'Processing…'}</p>}
    {error && <div className="admin-feedback admin-feedback--error" role="alert">{error}</div>}
    {message && <div className="admin-feedback" role="status">{message}</div>}
    {uncertain && <div className="admin-feedback admin-feedback--error" role="alert"><p>The import may have saved. Do not retry it until you inspect authoritative records.</p><button className="admin-button" disabled={Boolean(pending)} onClick={() => run('reconcile')}>Refresh authoritative state</button><button className="admin-button admin-button--secondary" onClick={() => navigate(listPath)}>Inspect shared records</button></div>}
    {review && <section className="excel-import__report" aria-labelledby="excel-report-title" aria-live="polite" data-testid={openingBalance ? 'opening-balance-excel-report' : 'category-excel-report'}>
      <div className="excel-import__report-head">
        <div><p className="admin-page-head__eyebrow">Upload summary</p><h2 id="excel-report-title">{review.filename}</h2><p>{review.valid ? 'Confirm to import valid entries and skip invalid entries.' : 'No valid entries remain. Correct the file and review again.'} No rows have been saved by this review. Incoming audit values are never restored.</p></div>
        <div className="excel-import__totals"><span className="excel-import__valid"><CheckCircle2 size={17} aria-hidden="true" /> {valid.length} valid</span><span className="excel-import__invalid"><XCircle size={17} aria-hidden="true" /> {invalid.length} invalid</span></div>
      </div>
      <div className="excel-import__results">
        <div><h3>Valid data <span>{valid.length}</span></h3>{valid.length ? valid.map((row) => <details key={row.row} className="excel-import__row"><summary>Row {row.row} · {openingBalance ? (row.doctorNumber || row.registrationNumber) : row.name} <span>Valid</span></summary>{rowValues(row)}</details>) : <p>No valid rows in this upload.</p>}</div>
        <div><h3>Invalid data <span>{invalid.length}</span></h3>{invalid.length ? invalid.map((row) => <details key={row.row} open className="excel-import__row excel-import__row--invalid"><summary>Row {row.row} · {(openingBalance ? (row.doctorNumber || row.registrationNumber || row.doctorName) : row.name) || '(unnamed)'} <span>{row.errors.length} error{row.errors.length === 1 ? '' : 's'}</span></summary>{rowValues(row)}<ul>{row.errors.map((problem, index) => <li key={index}>{problem}</li>)}</ul></details>) : <p>No errors found. Confirm explicitly to import this batch.</p>}</div>
      </div>
      <button type="button" className="admin-button" disabled={!review.valid || Boolean(pending)} onClick={() => run('commit')}><ImportConfirmation valid={valid.length} invalid={invalid.length} label={plural} /></button>
    </section>}
    </div>
  </AdminLayout>;
}
