import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, Download, FileSpreadsheet, Upload } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import MasterImportTabs from '../../components/admin/MasterImportTabs.jsx';
import { importOutcome, ImportConfirmation, countLabel } from '../../components/admin/ImportOutcome.jsx';
import AccessDenied from '../../components/admin/AccessDenied.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { getSession, reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import useConfirmedNavigation from '../../auth/useConfirmedNavigation.js';
import { pricingTransferSample, downloadPricingTransfer,
  reviewPricingTransfer, commitPricingTransfer, recoverPricingTransfer } from '../../services/serverPricingTransfer.js';
import '../../excel-import.css';

export default function PricingRulesImportPage() {
  const { user } = useAdminSession();
  const can = useResourceActions('pricing_rule');
  return can.mountedRead ? <PricingImport key={user.id} /> : <AccessDenied
    title="Import Pricing Rules" heading="Pricing Rules import is not permitted"
    message="Your saved role does not grant Pricing Rules imports." />;
}

function PricingImport() {
  const [, navigate] = useLocation();
  const [file, setFile] = useState(null);
  const [review, setReview] = useState(null);
  const [pending, setPending] = useState('');
  const [attempt, setAttempt] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const operation = useRef({ busy: false, attempt: null });
  const picker = useRef(null);
  const alive = useRef(true);
  const sequence = useRef(0);
  const controller = useRef(null);
  useConfirmedNavigation(() => ({ busy: operation.current.busy, blocked: Boolean(operation.current.attempt) }),
    'Resolve this import outcome before leaving.');
  useEffect(() => {
    alive.current = true;
    let guard = reportingIdentityGuard();
    const clear = () => {
      sequence.current++; controller.current?.abort();
      operation.current = { busy: false, attempt: null };
      setFile(null); setReview(null); setAttempt(null); setPending(''); setError(''); setMessage('');
      if (picker.current) picker.current.value = '';
    };
    const unsubscribe = subscribeSession(() => {
      // Renewal preserves an in-flight attempt. Actual identity/generation
      // changes discard all sensitive file/review state, even same-user login.
      if (['renewing', 'renewal-error'].includes(getSession().status)) return;
      try { guard(); } catch {
        clear();
        if (getSession().status === 'authenticated') guard = reportingIdentityGuard();
      }
    });
    const unload = (event) => {
      if (operation.current.busy || operation.current.attempt) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', unload);
    return () => {
      alive.current = false; sequence.current++; controller.current?.abort(); unsubscribe();
      window.removeEventListener('beforeunload', unload);
    };
  }, []);
  function replaceFile(next) {
    if (operation.current.busy || operation.current.attempt) return;
    sequence.current++; controller.current?.abort();
    setFile(next); setReview(null); setError(''); setMessage('');
  }
  async function run(kind, format) {
    if (operation.current.busy || getSession().status !== 'authenticated') return;
    if (operation.current.attempt && kind !== 'recover') return;
    if (kind === 'review' && !file) return;
    if (kind === 'commit' && (!file || !review?.valid)) return;
    const guard = reportingIdentityGuard();
    const current = ++sequence.current;
    const active = () => alive.current && current === sequence.current;
    const ctl = new AbortController(); controller.current = ctl;
    operation.current.busy = true;
    setPending(kind); setError(''); setMessage('');
    let frozen = operation.current.attempt;
    if (kind === 'commit') {
      frozen = Object.freeze({ file, digest: review.digest, count: review.rows.filter((row) => !row.errors.length).length, key: crypto.randomUUID() });
      operation.current.attempt = frozen; setAttempt(frozen); setReview(null);
    }
    try {
      if (kind === 'sample') {
        const blob = await pricingTransferSample(format, ctl.signal); guard();
        if (active()) downloadPricingTransfer(blob, format, true);
      } else if (kind === 'review') {
        setReview(null);
        if (file.size > 2 * 1024 * 1024) throw new Error('File exceeds 2 MiB. Split the file before review.');
        const value = await reviewPricingTransfer(file, ctl.signal); guard();
        if (active()) setReview(value);
      } else {
        const value = kind === 'recover' ? await recoverPricingTransfer(frozen.key, ctl.signal)
          : await commitPricingTransfer(frozen, ctl.signal);
        guard();
        if (!active()) return;
        operation.current.attempt = null; setAttempt(null); setReview(null);
        if (value.outcome === 'imported') {
          setMessage(importOutcome(value, `${countLabel(value.imported, 'pricing rule')} imported. Existing orders are unchanged.`));
          setFile(null); if (picker.current) picker.current.value = '';
        } else setError(value.message);
      }
    } catch (cause) {
      try { guard(); } catch { return; }
      if (!active()) return;
      setReview(null);
      // Any failure after dispatch, including malformed successful replies, is
      // uncertain until the actor-bound recovery operation closes this key.
      setError(operation.current.attempt
        ? 'Import outcome is unconfirmed. Do not upload or confirm another batch. Recover this import outcome below; this never blindly resends the file.'
        : cause.message);
    } finally {
      if (active()) { operation.current.busy = false; setPending(''); }
    }
  }
  const locked = Boolean(pending) || Boolean(attempt);
  const valid = review?.rows.filter((row) => !row.errors.length) || [];
  const invalid = review?.rows.filter((row) => row.errors.length) || [];
  const displayFields = [
    ['Allergen Category', 1], ['Dosage', 2], ['Allergen 1', 4], ['Allergen 2', 6],
    ['Allergen 3', 8], ['Total MRP', 9], ['Effective From', 10], ['Status', 11],
  ];
  const values = (row) => <dl>{displayFields.map(([name, i]) => <div key={name}><dt>{name}</dt><dd>{row.values[i] || '—'}</dd></div>)}</dl>;
  return <AdminLayout title="Import Pricing Rules"><div className="excel-import">
    <button type="button" className="excel-import__back" disabled={locked} onClick={() => navigate('/admin/pricing-rules')}><ArrowLeft size={16} aria-hidden="true" /> Back to Pricing Rules</button>
    <div className="admin-page-head"><div>
      <h1>Import Pricing Rules data</h1><p className="admin-page-head__description">Review checks your file without saving. Confirm to import valid new exact rules and skip invalid rows—existing exact keys are never overwritten, even when inactive or dated differently.</p>
    </div></div>
    <MasterImportTabs kind="pricing-rules" />
    <div className="excel-import__steps">
      <section className="excel-import__card" aria-labelledby="pricing-sample-title">
        <span className="excel-import__number">01</span><div className="excel-import__icon"><FileSpreadsheet size={23} aria-hidden="true" /></div>
        <h2 id="pricing-sample-title">Download sample</h2>
        <p>Keep the sample headers and column order. Use a single worksheet for Excel files.</p>
        <details className="excel-import__help"><summary>Column guide, rules &amp; older backups</summary>
          <div className="excel-import__help-body">
            <div className="excel-import__columns">
              <div className="excel-import__column-group"><strong>Sample &amp; export columns</strong><span>{displayFields.map(([name]) => name).join(' · ')}</span></div>
              <div className="excel-import__column-group"><strong>Older backups</strong><span>Earlier samples and exports with Category/Allergen IDs and revision columns remain accepted.</span></div>
            </div>
            <ul className="excel-import__rules">
              <li><strong>Catalogue names:</strong> Allergen Category and Allergen 1–3 must match unambiguous active catalogue names.</li>
              <li><strong>Dosage &amp; allergens:</strong> Dosage accepts PD, DD, or B1–B8. Supply 1–3 distinct eligible allergens in the exact active category; pairs and triples must all be Mix. Dilution categories and the bound Dilution material are excluded, with no automatic expansion.</li>
              <li><strong>Total MRP:</strong> Required, non-negative, up to 999999999999.99 with at most 2 decimals (never rounded; blank is not zero). Enter total combination MRP, not a per-allergen rate, and keep long amounts as Excel text.</li>
              <li><strong>Effective date &amp; Status:</strong> Effective From requires ISO YYYY-MM-DD; Status requires active or inactive.</li>
              <li><strong>File limits &amp; blocked content:</strong> Names up to 200 characters; up to 10,000 cells; workbooks up to 100 archive entries, 8 MiB expanded, and 4 MiB per entry. No .xls, formulas, macros, links, embedded objects, or extra columns.</li>
              <li><strong>Export snapshots:</strong> Latest-recorded exports may include future-effective revisions and formula-escaped text (imports decode only that convention). Exports are readable on import, but existing rules conflict—this is not an update, audit restoration, or history backup.</li>
            </ul>
          </div>
        </details>
        <p className="excel-import__sample-note">Use the Excel (.xlsx) sample in Microsoft Excel so columns stay separated.</p>
        <div className="excel-import__sample-actions">
          <button type="button" className="admin-button" disabled={locked} onClick={() => run('sample', 'xlsx')}><Download size={16} aria-hidden="true" /> Download Excel sample</button>
          <button type="button" className="admin-button admin-button--secondary" disabled={locked} onClick={() => run('sample', 'csv')}>Download CSV sample</button>
        </div>
      </section>
      <section className="excel-import__card" aria-labelledby="pricing-upload-title" aria-busy={Boolean(pending)}>
        <span className="excel-import__number">02</span><div className="excel-import__icon"><Upload size={23} aria-hidden="true" /></div>
        <h2 id="pricing-upload-title">Upload &amp; review</h2>
        <p>Upload a UTF-8 CSV (with or without BOM) or Excel (.xlsx) file (up to 2 MiB, 1,000 rows, and 500 distinct allergens).</p>
        <label className="excel-import__picker"><FileSpreadsheet size={19} aria-hidden="true" /><span>{file?.name || 'Choose CSV or Excel file'}</span>
          <input ref={picker} type="file" aria-label="Pricing Rules CSV or Excel file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={locked} onChange={(event) => replaceFile(event.target.files?.[0] || null)} /></label>
        <button type="button" className="admin-button" disabled={!file || locked} onClick={() => run('review')}>Upload &amp; review</button>
      </section>
    </div>
    {pending && <p role="status">{pending === 'commit' ? 'Importing the reviewed valid entries…' : pending === 'recover' ? 'Recovering the original outcome…' : 'Processing…'}</p>}
    {error && <div className="admin-feedback admin-feedback--error" role="alert">{error}</div>}
    {message && <div className="admin-feedback" role="status">{message}</div>}
    {attempt && !pending && <section className="admin-feedback" aria-label="Import outcome recovery">
      <p>The import may have saved. Recovery returns the original outcome or durably closes an uncommitted request, including a delayed original submission. It does not create a new import.</p>
      <button type="button" className="admin-button" onClick={() => run('recover')}>Recover import outcome</button>
    </section>}
    {review && <section className="excel-import__report" aria-labelledby="pricing-report-title" aria-live="polite">
      <div className="excel-import__report-head"><div><p className="admin-page-head__eyebrow">Upload summary</p><h2 id="pricing-report-title">{file?.name}</h2>
        <p>{review.valid ? 'Confirm to import valid rules and skip invalid entries.' : 'No valid rules remain. Correct the file and review again.'} No rows were saved by this review. A catalogue, session or exact-rule conflict requires a fresh review.</p></div>
        <div className="excel-import__totals"><span className="excel-import__valid">{valid.length} valid</span><span className="excel-import__invalid">{invalid.length} invalid</span></div></div>
      <div className="excel-import__results">
        <div><h3>Valid data <span>{valid.length}</span></h3>{valid.map((row) => <details key={row.row} className="excel-import__row"><summary>Row {row.row} · {row.values[1]} · {row.values[2]} <span>Valid</span></summary>{values(row)}</details>)}{!valid.length && <p>No valid rows.</p>}</div>
        <div><h3>Invalid data <span>{invalid.length}</span></h3>{invalid.map((row) => <details key={row.row} open className="excel-import__row excel-import__row--invalid"><summary>Row {row.row} · {row.values[1] || '(unresolved category)'} <span>{row.errors.length} errors</span></summary>{values(row)}<ul>{row.errors.map((problem, i) => <li key={i}>{problem}</li>)}</ul></details>)}{!invalid.length && <p>No errors found.</p>}</div>
      </div>
      <button type="button" className="admin-button" disabled={!review.valid || locked} onClick={() => run('commit')}><ImportConfirmation valid={valid.length} invalid={invalid.length} label="Pricing Rules" /></button>
    </section>}
    <p className="admin-page-head__description">New history is attributed to your signed-in account and server time. Saved orders, financial amounts, and order pricing behavior are unchanged.</p>
  </div></AdminLayout>;
}
