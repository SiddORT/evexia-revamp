import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, Download, FileSpreadsheet, Upload } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import MasterImportTabs from '../../components/admin/MasterImportTabs.jsx';
import { importOutcome, ImportConfirmation, countLabel } from '../../components/admin/ImportOutcome.jsx';
import ProductPendingBanner from '../../components/admin/ProductPendingBanner.jsx';
import { getSession, reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import { downloadProductFile, importProducts, journaled, newKey, pendingProduct, reviewProducts, sampleProducts } from '../../services/productMaster.js';
import '../../excel-import.css';

export default function ProductImportPage() {
  const [, navigate] = useLocation();
  const [file, setFile] = useState(null);
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState('');
  const [blocked, setBlocked] = useState(true);
  const busy = useRef(false);
  const alive = useRef(true);
  const sequence = useRef(0);
  const controller = useRef(null);
  const picker = useRef(null);
  useEffect(() => {
    alive.current = true;
    const owner = getSession().user?.id;
    const sync = () => {
      try { setBlocked(Boolean(pendingProduct())); } catch (cause) { setBlocked(true); setError(cause.message); }
    };
    sync();
    const unsubscribe = subscribeSession(() => {
      // Transient renewal retains the file; another identity cannot inherit it.
      if (getSession().user?.id && getSession().user.id !== owner) {
        sequence.current++; controller.current?.abort(); busy.current = false;
        setFile(null); setReview(null); setError(''); setMessage(''); setPending(''); setBlocked(true);
        if (picker.current) picker.current.value = '';
      }
    });
    window.addEventListener('storage', sync);
    window.addEventListener('evexia-product-pending', sync);
    return () => { alive.current = false; sequence.current++; controller.current?.abort(); unsubscribe(); window.removeEventListener('storage', sync); window.removeEventListener('evexia-product-pending', sync); };
  }, []);
  function replaceFile(next) {
    sequence.current++; controller.current?.abort(); busy.current = false;
    setFile(next); setReview(null); setError(''); setMessage(''); setPending('');
  }
  async function run(operation, format) {
    if (busy.current || getSession().status !== 'authenticated') return;
    if (operation !== 'sample' && (!file || blocked || (operation === 'commit' && !review?.valid))) return;
    busy.current = true;
    const current = ++sequence.current;
    const guard = reportingIdentityGuard();
    const active = () => alive.current && current === sequence.current;
    const digest = review?.digest;
    setPending(operation); setError(''); setMessage('');
    controller.current = new AbortController();
    try {
      if (operation === 'sample') {
        const blob = await sampleProducts(format, controller.current.signal);
        guard(); if (active()) downloadProductFile(blob, format, true);
      } else if (operation === 'review') {
        setReview(null);
        if (file.size > 2 * 1024 * 1024) throw new Error('File exceeds 2 MiB.');
        const result = await reviewProducts(file, controller.current.signal);
        guard(); if (active()) setReview({ ...result, filename: file.name });
      } else {
        const key = newKey();
        const result = await journaled(key, () => importProducts(file, digest, key));
        guard();
        if (active()) {
          setMessage(importOutcome(result, `${countLabel(result.imported, 'product')} imported (${countLabel(result.memberRows, 'recipe row')}). No stock was created.`));
          setFile(null); setReview(null);
          if (picker.current) picker.current.value = '';
        }
      }
    } catch (cause) {
      try { guard(); } catch { return; }
      if (active()) {
        setError(cause.message);
        if (operation === 'commit') {
          setReview(null);
          try { setBlocked(Boolean(pendingProduct())); } catch { setBlocked(true); }
        }
      }
    } finally { if (active()) { busy.current = false; setPending(''); } }
  }
  function resolved(result) {
    setBlocked(false); setReview(null);
    if (result.state === 'committed' && result.result?.kind === 'product_import') {
      setMessage(importOutcome(result.result, `${countLabel(result.result.imported, 'product')} imported (${countLabel(result.result.memberRows, 'recipe row')}). No stock was created.`));
      setFile(null); if (picker.current) picker.current.value = '';
    } else setMessage('Earlier request checked. Review your retained file again before a new confirmation.');
  }
  return <AdminLayout title="Import Product Master"><div className="excel-import">
    <button type="button" className="excel-import__back" disabled={pending === 'commit'} onClick={() => navigate('/admin/masters/products')}><ArrowLeft size={16} aria-hidden="true" /> Back to Product Master</button>
    <div className="admin-page-head"><div><h1>Import Product data</h1><p className="admin-page-head__description">Review checks your file without saving. Confirm to import valid complete recipes and skip invalid products—existing records are never overwritten.</p></div></div>
    <MasterImportTabs kind="product" />
    <ProductPendingBanner onResolved={resolved} />
    <div className="excel-import__steps">
      <section className="excel-import__card" aria-labelledby="product-sample-title">
        <span className="excel-import__number">01</span><div className="excel-import__icon"><FileSpreadsheet size={23} aria-hidden="true" /></div>
        <h2 id="product-sample-title">Download sample</h2>
        <p>Add one row per recipe member with the sample headers unchanged. Use a single worksheet for Excel files; no stock is created.</p>
        <details className="excel-import__help"><summary>Column guide, rules &amp; older backups</summary>
          <div className="excel-import__help-body">
            <div className="excel-import__columns">
              <div className="excel-import__column-group"><strong>Sample &amp; export columns</strong><span>Product Name · MRP · Selling Price · Status · Allergen Name · Quantity</span></div>
              <div className="excel-import__column-group"><strong>Older backups</strong><span>Previously exported 7- and 8-column files with Allergen ID and Recipe Format remain supported.</span></div>
            </div>
            <ul className="excel-import__rules">
              <li><strong>Grouping:</strong> Repeat Product Name, MRP, Selling Price, and Status on every member row. Names group case- and whitespace-insensitively; inconsistent repeated fields are rejected.</li>
              <li><strong>Members:</strong> Supply 2–100 distinct active Allergen Names per product; duplicate members are rejected.</li>
              <li><strong>Prices:</strong> MRP and Selling Price are independent combo-level prices (not component sums), non-negative, up to 12 integer and 6 decimal digits, rounded half-up to 2 places. Selling Price cannot exceed MRP; use Excel text cells for exact decimals.</li>
              <li><strong>Quantities:</strong> Enter per-combo procurement units (not packs), positive up to 1,000,000 with up to 6 decimals, rounded half-up to 2 places (minimum 0.01).</li>
              <li><strong>Blocked content:</strong> No .xls, formulas, macros, external links, stock, assemblies, lots, or historical activity.</li>
            </ul>
          </div>
        </details>
        <p className="excel-import__sample-note">Use the Excel (.xlsx) sample in Microsoft Excel so columns stay separated.</p>
        <div className="excel-import__sample-actions">
          <button type="button" className="admin-button" disabled={Boolean(pending)} onClick={() => run('sample', 'xlsx')}><Download size={16} aria-hidden="true" /> Download Excel sample</button>
          <button type="button" className="admin-button admin-button--secondary" disabled={Boolean(pending)} onClick={() => run('sample', 'csv')}>Download CSV sample</button>
        </div>
      </section>
      <section className="excel-import__card" aria-labelledby="product-upload-title" aria-busy={Boolean(pending)}>
        <span className="excel-import__number">02</span><div className="excel-import__icon"><Upload size={23} aria-hidden="true" /></div>
        <h2 id="product-upload-title">Upload &amp; review</h2>
        <p>Upload a UTF-8 CSV or Excel (.xlsx) file (up to 2 MiB, 500 products, and 1,000 member rows).</p>
        <label className="excel-import__picker"><FileSpreadsheet size={19} aria-hidden="true" /><span>{file?.name || 'Choose CSV or Excel file'}</span><input ref={picker} aria-label="Product recipe CSV or Excel file" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={pending === 'commit' || blocked} onChange={(e) => replaceFile(e.target.files?.[0] || null)} /></label>
        <button type="button" className="admin-button" disabled={!file || Boolean(pending) || blocked} onClick={() => run('review')}>{pending === 'review' ? 'Reviewing…' : 'Upload & review'}</button>
      </section>
    </div>
    {pending && <p role="status">{pending === 'commit' ? 'Importing recipes…' : 'Processing…'}</p>}
    {error && <div className="admin-feedback admin-feedback--error" role="alert">{error}</div>}
    {message && <div className="admin-feedback" role="status">{message}</div>}
    {review && <section className="excel-import__report" aria-labelledby="product-review-title">
      <div className="excel-import__report-head"><div><h2 id="product-review-title">{review.filename}</h2><p>{review.products} products · {review.memberRows} member rows. {review.valid ? 'Confirm to import valid complete recipes and skip invalid products.' : 'No valid complete recipes remain. Correct the file and review again.'} Nothing has been saved by review.</p></div></div>
      <div className="excel-import__results"><div>
        {review.rows.map((row) => <details key={row.row} className={`excel-import__row${row.errors.length ? ' excel-import__row--invalid' : ''}`}>
          <summary>Row {row.row} · {row.name || '(unnamed)'} · {row.errors.length ? `${row.errors.length} errors` : 'Valid'}</summary>
          <dl>{[['mrp', 'MRP'], ['sellingPrice', 'Selling price'], ['status', 'Status'], ['allergenName', 'Allergen name'], ['quantity', 'Required quantity per combo']].map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{row[key] || '—'}</dd></div>)}</dl>
          {row.errors.length > 0 && <ul>{row.errors.map((problem, index) => <li key={index}>{problem}</li>)}</ul>}
        </details>)}
      </div></div>
      <button type="button" className="admin-button" disabled={!review.valid || Boolean(pending) || blocked} onClick={() => run('commit')}><ImportConfirmation valid={review.eligibleProducts} invalid={review.products - review.eligibleProducts} label="products" invalidLabel={review.products - review.eligibleProducts === 1 ? 'recipe' : 'recipes'} /> ({review.eligibleMemberRows} member rows included)</button>
    </section>}
  </div></AdminLayout>;
}
