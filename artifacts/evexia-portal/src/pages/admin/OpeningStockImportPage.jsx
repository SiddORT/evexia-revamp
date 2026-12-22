import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, CheckCircle2, Download, FileSpreadsheet, Upload, XCircle } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import MasterImportTabs from '../../components/admin/MasterImportTabs.jsx';
import OpeningPendingBanner from '../../components/admin/OpeningPendingBanner.jsx';
import { countLabel } from '../../components/admin/ImportOutcome.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import useProductDraftNavigation from '../../hooks/useProductDraftNavigation.js';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';
import { recordLocalAction } from '../../services/localActivity.js';
import { listReference } from '../../services/serverInventory.js';
import { commitOpening, downloadSample, journaled, listItemReferences, money, newId, pendingOpening, reviewImport, sumMoney, valueMoney } from '../../services/openingStock.js';
import { downloadServerBlob } from '../../services/downloads.js';
import '../../mr.css';
import '../../inventoryServer.css';
import '../../openingStock.css';
import '../../excel-import.css';

const BASE = '/admin/masters/opening-stock';
async function loadAll(fetchPage, kind) {
  const all = []; let filtered = 0;
  do {
    const d = await fetchPage(kind, { offset: all.length, limit: 100 });
    all.push(...d.items); filtered = d.filtered;
    if (!d.items.length) break;
  } while (all.length < filtered);
  return all;
}

const STATE_LABEL = { ready: 'Ready', skipped: 'Skipped (untouched)', already_imported: 'Already imported' };

function commitButtonLabel(review, busy) {
  if (busy === 'commit') return 'Importing…';
  const base = `Import ${countLabel(review.validCount, 'valid entry', 'valid entries')}`;
  const skippedParts = [
    review.invalidCount > 0 ? `${review.invalidCount} invalid` : '',
    review.skippedCount > 0 ? `${review.skippedCount} skipped` : '',
    review.alreadyImportedCount > 0 ? `${review.alreadyImportedCount} already imported` : '',
  ].filter(Boolean);
  return skippedParts.length ? `${base} (skip ${skippedParts.join(', ')})` : base;
}

function summarizeReview(review) {
  const breakdown = review.summary?.breakdown || [];
  const records = review.summary?.records ?? review.validCount ?? 0;
  const uniqueItems = new Set(breakdown.map((b) => `${b.itemKind}:${b.itemId}`)).size;
  const uniqueLocations = new Set(breakdown.map((b) => b.locationId || 'unallocated')).size;
  const totalValue = sumMoney(breakdown.map((b) => b.openingValue));
  const errorRows = (review.rows || []).filter((r) => r.errors?.length);
  return { breakdown, records, uniqueItems, uniqueLocations, totalValue, errorRows };
}

function renderRowItem(row, names) {
  if (!row.values) return '';
  const item = names.items.get(`${row.values.itemKind}:${row.values.itemId}`);
  const kindLabel = row.values.itemKind === 'combo' ? 'Product' : 'Allergen';
  return (
    <>
      {item?.name || `${kindLabel} ${row.values.itemId}`}
      <span className="stock-sub">
        {kindLabel}
        {item?.unit ? ` · ${item.unit}` : ''}
      </span>
    </>
  );
}

export default function OpeningStockImportPage() {
  const [, navigate] = useLocation();
  const { date: displayDate } = useAdminDateFormatters();
  const [file, setFile] = useState(null);
  const [review, setReview] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [tick, setTick] = useState(0);
  const keyRef = useRef(null);
  const lock = useRef(false);
  const input = useRef(null);
  const [names, setNames] = useState({ items: new Map(), locations: new Map(), error: '' });
  const [result, setResult] = useState(null);
  useEffect(() => {
    const read = () => { try { setBlocked(Boolean(pendingOpening())); } catch { setBlocked(true); } };
    read();
    window.addEventListener('storage', read);
    window.addEventListener('evexia-opening-pending', read);
    return () => { window.removeEventListener('storage', read); window.removeEventListener('evexia-opening-pending', read); };
  }, []);
  const dirty = Boolean(file || review) && !result;
  const leaveGuard = useProductDraftNavigation({ dirty, busy: Boolean(busy), uncertain: blocked, message: 'Discard this selected file and review and leave? Nothing has been committed.' });

  async function sample(format) {
    setBusy(`sample-${format}`); setMessage('');
    try { const blob = await downloadSample(format); downloadServerBlob(blob, `opening-stock-sample.${format}`); setMessage(`Sample ${format.toUpperCase()} prepared. Enter active Item type, Item name and optional Storage location name; leave Storage location blank for Unallocated.`); }
    catch (e) { setMessage(e.message || 'The sample could not be prepared.'); }
    finally { setBusy(''); }
  }
  async function doReview() {
    if (!file || lock.current || blocked) return;
    lock.current = true; setBusy('review'); setMessage(''); keyRef.current = null;
    try {
      const r = await reviewImport(file); setReview(r); setResult(null);
      try {
        const [items, locs] = await Promise.all([loadAll(listItemReferences, 'items'),
          loadAll((kind, params, signal) => listReference(kind, { ...params, purpose: 'opening_stock' }, signal), 'locations')]);
        setNames({ items: new Map(items.map((i) => [`${i.itemKind}:${i.id}`, i])), locations: new Map(locs.map((l) => [l.id, l.name])), error: '' });
      } catch (e) { setNames({ items: new Map(), locations: new Map(), error: 'Readable item and location names could not be loaded; identifiers are shown instead.' }); }
    }
    catch (e) { setReview(null); setMessage(`${e.message || 'The file could not be reviewed.'} The selected file is kept.`); }
    finally { lock.current = false; setBusy(''); }
  }
  async function commit() {
    if (!review || !review.command || !review.reviewToken || lock.current || blocked || !review.valid) return;
    lock.current = true; setBusy('commit'); setMessage('');
    const key = keyRef.current || (keyRef.current = newId());
    try {
      const done = await journaled(key, () => commitOpening({ ...review.command, idempotencyKey: key, reviewToken: review.reviewToken }), { intent: 'import' });
      keyRef.current = null; setResult({ posted: done.postedCount, already: done.alreadyImportedCount, records: done.records?.length ?? 0, skippedReview: review });
      if (done.postedCount > 0) recordLocalAction('opening_stock', 'imported');
      setFile(null); setReview(null); if (input.current) input.current.value = '';
    } catch (e) {
      if (e.uncertain) { setBlocked(true); setTick((t) => t + 1); setMessage(`${e.message || 'The import outcome is unknown.'} Check the save outcome before importing again. The file and review are kept.`); }
      else { keyRef.current = null; setMessage(`${e.message || 'Nothing was imported.'} The file and review are kept.`); }
    } finally { lock.current = false; setBusy(''); }
  }
  return (
    <AdminLayout title="Import Opening Stock">
      <div className="excel-import excel-import--opening-stock opening-stock-import">
        <button type="button" className="excel-import__back" disabled={busy === 'commit'} onClick={() => leaveGuard(BASE)}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to Opening Stock
        </button>
        <div className="admin-page-head">
          <div>
            <h1>Import Opening Stock</h1>
            <p className="admin-page-head__description">Review checks your file without saving. Confirm to post valid new opening entries and skip invalid, untouched, or already-imported rows—saved openings are never overwritten.</p>
          </div>
        </div>
        <MasterImportTabs kind="opening-stock" />
        <OpeningPendingBanner
          refreshSignal={tick}
          onResolved={(r) => {
            const own = r.key === keyRef.current || r.intent === 'import';
            keyRef.current = null;
            setBlocked(false);
            if (!own) {
              setReview(null);
              setTick((t) => t + 1);
              return;
            }
            if (r.state === 'committed') {
              recordLocalAction('opening_stock', 'imported');
              setFile(null);
              setReview(null);
              setResult({ posted: r.result?.postedCount ?? 0, already: r.result?.alreadyImportedCount ?? 0, records: r.result?.records?.length ?? 0, skippedReview: review });
              return;
            }
            setMessage('The earlier import was not committed. Your file and review are kept.');
            setTick((t) => t + 1);
          }}
        />
        <div className="excel-import__steps">
          <section className="excel-import__card" aria-labelledby="excel-sample-title" aria-busy={busy.startsWith('sample-')}>
            <span className="excel-import__number">01</span>
            <div className="excel-import__icon"><FileSpreadsheet size={23} aria-hidden="true" /></div>
            <h2 id="excel-sample-title">Download sample Excel</h2>
            <p>Fill concentration (defaults to 1 mg/mL for allergens), quantity, unit rate, optional storage location, optional batch number, and optional expiry date without changing the sample headers.</p>
            <details className="excel-import__help">
              <summary>Column guide &amp; rules</summary>
              <div className="excel-import__help-body">
                <div className="excel-import__columns">
                  <div className="excel-import__column-group"><strong>Sample &amp; export columns</strong><span>Item type · Item name · Concentration · Unit · Quantity · Unit rate · Storage location · Batch number · Recorded date · Expiry date</span></div>
                </div>
                <ul className="excel-import__rules">
                  <li><strong>Required fields:</strong> Fill Item type (allergen or combo), Item name, Quantity, and Unit rate for the rows you need.</li>
                  <li><strong>Concentration:</strong> Allergen rows default to 1 (1 mg/mL) when left blank, and accept standard choices (0.2, 0.5, 1–10, bare or with mg/mL) or the allergen's saved concentration. Leave blank for finished products.</li>
                  <li><strong>Unit default:</strong> Allergens default to ml (leaving Unit blank also defaults to ml; previous procurement quantity units templates remain importable). Finished products use whole combos.</li>
                  <li><strong>Multiple batches per allergen:</strong> Add multiple rows for the same allergen with distinct Batch number, Expiry date, and Quantity values to create separate inventory lots.</li>
                  <li><strong>Storage location:</strong> Enter an exact active Storage location name, or leave blank for Unallocated.</li>
                  <li><strong>Expiry date:</strong> Use YYYY-MM-DD (blank means unknown). Unknown, expiry-today, and expired allergens remain unusable under the Asia/Kolkata boundary.</li>
                </ul>
              </div>
            </details>
            <p className="excel-import__sample-note">Use the Excel (.xlsx) sample in Microsoft Excel so columns stay separated.</p>
            <div className="excel-import__sample-actions">
              <button type="button" className="admin-button" disabled={Boolean(busy)} onClick={() => sample('xlsx')} data-testid="button-sample-xlsx">
                <Download size={16} aria-hidden="true" /> Download Excel sample
              </button>
              <button type="button" className="admin-button admin-button--secondary" disabled={Boolean(busy)} onClick={() => sample('csv')} data-testid="button-sample-csv">
                Download CSV sample
              </button>
            </div>
            {busy.startsWith('sample-') && <p role="status">Preparing {busy === 'sample-xlsx' ? 'Excel' : 'CSV'} sample…</p>}
          </section>
          <section className="excel-import__card" aria-labelledby="excel-upload-title" aria-busy={busy === 'review' || busy === 'commit'}>
            <span className="excel-import__number">02</span>
            <div className="excel-import__icon"><Upload size={23} aria-hidden="true" /></div>
            <h2 id="excel-upload-title">Upload &amp; review</h2>
            <p>Upload a UTF-8 CSV or Excel (.xlsx) file, up to 2 MiB. Max 5,000 data rows per file. Untouched, zero-quantity, and already-imported rows are skipped.</p>
            <label className="excel-import__picker" htmlFor="os-file">
              <FileSpreadsheet size={19} aria-hidden="true" />
              <span>{file ? file.name : 'Choose CSV or Excel file'}</span>
              <input
                id="os-file"
                ref={input}
                aria-label="Filled file (CSV or XLSX)"
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                disabled={Boolean(busy)}
                onChange={(e) => { setFile(e.target.files?.[0] || null); setReview(null); keyRef.current = null; }}
                data-testid="input-opening-file"
              />
            </label>
            <button type="button" className="admin-button" disabled={!file || Boolean(busy) || blocked} onClick={doReview} data-testid="button-review-import">
              {busy === 'review' ? 'Reviewing…' : busy === 'commit' ? 'Importing…' : 'Upload & review'}
            </button>
          </section>
        </div>
        {message && <div className="admin-feedback" role="status" data-testid="text-opening-import-message">{message}</div>}
        {result && (
          <section className="admin-feedback opening-stock-import__result" role="status" data-testid="panel-import-result">
            <div className="opening-stock-import__result-body">
              <p>
                {countLabel(result.posted, 'opening stock record')} imported.
                {result.already > 0 ? ` ${countLabel(result.already, 'row')} already imported (unchanged).` : ''}
              </p>
              {result.skippedReview ? (
                <>
                  {(result.skippedReview.skippedCount > 0 || result.skippedReview.invalidCount > 0) && (
                    <p>
                      {[
                        result.skippedReview.skippedCount > 0 ? `${countLabel(result.skippedReview.skippedCount, 'untouched row')} skipped` : '',
                        result.skippedReview.invalidCount > 0 ? `${countLabel(result.skippedReview.invalidCount, 'invalid row')} skipped` : '',
                      ].filter(Boolean).join('; ')}.
                    </p>
                  )}
                  {result.skippedReview.invalidCount > 0 && (
                    <details className="excel-import__help" open>
                      <summary>Skipped rows</summary>
                      <ul>
                        {result.skippedReview.rows.filter((row) => row.errors.length).map((row) => (
                          <li key={row.row}>Row {row.row}: {row.errors.join(' ')}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              ) : (
                <p>Recovered the saved import result. Skipped-row details from the original file review are no longer available in this tab.</p>
              )}
            </div>
            <div className="opening-stock-import__actions">
              <button type="button" className="admin-button admin-button--secondary" onClick={() => navigate(BASE)}>
                View opening stock
              </button>
            </div>
          </section>
        )}
        {review && (() => {
          const stats = summarizeReview(review);
          return (
            <section className="excel-import__report" aria-labelledby="excel-report-title" aria-live="polite" data-testid="panel-import-review">
              <div className="excel-import__report-head">
                <div>
                  <p className="admin-page-head__eyebrow">Upload summary</p>
                  <h2 id="excel-report-title">{file?.name || 'Review'}</h2>
                  <p>Review complete — nothing has been saved yet.</p>
                </div>
                <div className="excel-import__totals">
                  <span className="excel-import__valid"><CheckCircle2 size={16} aria-hidden="true" /> {review.validCount} ready</span>
                  <span className="excel-import__neutral">{review.skippedCount} skipped</span>
                  {review.alreadyImportedCount > 0 && <span className="excel-import__neutral">{review.alreadyImportedCount} already imported</span>}
                  <span className="excel-import__invalid"><XCircle size={16} aria-hidden="true" /> {review.invalidCount} with errors</span>
                </div>
              </div>
              <dl className="opening-stock-import__kpi-strip" aria-label="Import summary metrics">
                <div className="opening-stock-import__kpi">
                  <dt>Records to create</dt>
                  <dd className="inv-mono">{stats.records}</dd>
                </div>
                <div className="opening-stock-import__kpi">
                  <dt>Unique items</dt>
                  <dd className="inv-mono">{stats.uniqueItems}</dd>
                </div>
                <div className="opening-stock-import__kpi">
                  <dt>Locations</dt>
                  <dd className="inv-mono">{stats.uniqueLocations}</dd>
                </div>
                <div className="opening-stock-import__kpi">
                  <dt>Total opening value</dt>
                  <dd className="inv-mono">{stats.totalValue}</dd>
                </div>
              </dl>
              <div className="opening-stock-import__action-bar">
                <div className="opening-stock-import__actions">
                  <button
                    type="button"
                    className="admin-button"
                    disabled={!review.valid || !review.command || !review.reviewToken || Boolean(busy) || blocked}
                    onClick={commit}
                    data-testid="button-commit-import"
                  >
                    {commitButtonLabel(review, busy)}
                  </button>
                </div>
                {!review.valid && <p className="mr-form__error" role="alert">No valid new entries remain. Correct the marked rows and review again. Nothing has been saved.</p>}
                {!review.command && <p className="mr-form__hint" role="status">Every row is untouched, so there is nothing to commit. Fill quantity and unit rate for the rows you need.</p>}
              </div>
              {review.alreadyImportedCount > 0 && (
                <div className="admin-feedback" role="status" data-testid="text-already-imported">
                  {review.alreadyImportedCount} row{review.alreadyImportedCount === 1 ? ' is' : 's are'} already imported and will not be posted again. Confirmation requires at least one valid new entry.
                </div>
              )}
              {names.error && <p className="mr-form__hint" role="status">{names.error}</p>}
              {stats.errorRows.length > 0 && (
                <div className="opening-stock-import__errors">
                  <div className="opening-stock-import__errors-head">
                    <h3>Rows with errors ({stats.errorRows.length})</h3>
                    <p>Fix these rows in your file and review again, or confirm to import only the valid entries.</p>
                  </div>
                  <div className="inv-scroll opening-stock-import__scroll">
                    <table className="inv-lines">
                      <thead>
                        <tr>
                          <th scope="col">Row</th>
                          <th scope="col">Item</th>
                          <th scope="col">Error</th>
                        </tr>
                      </thead>
                      <tbody>
                        {stats.errorRows.map((r) => (
                          <tr key={r.row}>
                            <td className="inv-mono">{r.row}</td>
                            <td>{r.values ? renderRowItem(r, names) : '—'}</td>
                            <td><span className="mr-form__error" role="alert">{r.errors.join(' ')}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              {stats.breakdown.length > 0 && (
                <details className="excel-import__help opening-stock-import__disclosure">
                  <summary>Item &amp; location breakdown ({stats.breakdown.length})</summary>
                  <div className="opening-stock-import__disclosure-body">
                    <div className="inv-scroll opening-stock-import__scroll">
                      <table className="inv-lines">
                        <caption>Reviewed quantity and opening value by item, unit and original location</caption>
                        <thead>
                          <tr><th scope="col">Item</th><th scope="col">Location</th><th scope="col">Quantity</th><th scope="col">Opening value</th></tr>
                        </thead>
                        <tbody>
                          {stats.breakdown.map((b) => (
                            <tr key={`${b.itemKind}:${b.itemId}:${b.locationId || 'u'}`}>
                              <td>{b.productName}</td>
                              <td>{b.locationName}</td>
                              <td className="inv-mono">{b.quantity} {b.unit}</td>
                              <td className="inv-mono">{valueMoney(b.openingValue)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </details>
              )}
              <details className="excel-import__help opening-stock-import__disclosure">
                <summary>All uploaded rows ({review.rows.length})</summary>
                <div className="opening-stock-import__disclosure-body">
                  <div className="inv-scroll opening-stock-import__scroll">
                    <table className="inv-lines">
                      <thead>
                        <tr>
                          <th scope="col">Row</th>
                          <th scope="col">State</th>
                          <th scope="col">Item</th>
                          <th scope="col">Concentration</th>
                          <th scope="col">Quantity</th>
                          <th scope="col">Unit rate</th>
                          <th scope="col">Location</th>
                          <th scope="col">Batch number</th>
                          <th scope="col">Expiry</th>
                          <th scope="col">Errors</th>
                        </tr>
                      </thead>
                      <tbody>
                        {review.rows.map((r) => (
                          <tr key={r.row}>
                            <td className="inv-mono">{r.row}</td>
                            <td>{r.errors?.length ? 'Error' : STATE_LABEL[r.state] || r.state}</td>
                            <td>{renderRowItem(r, names)}</td>
                            <td>{r.values ? (r.values.concentration ? formatAllergenConcentration(r.values.concentration) : '—') : ''}</td>
                            <td className="inv-mono">{r.values?.quantity ?? ''}</td>
                            <td className="inv-mono">{r.values?.unitRate != null ? money(r.values.unitRate) : ''}</td>
                            <td>{r.values ? (r.values.locationId ? (names.locations.get(r.values.locationId) || r.values.locationId) : 'Unallocated') : ''}</td>
                            <td className="inv-mono">{r.values ? (r.values.batchNo || '—') : ''}</td>
                            <td>{r.values ? (r.values.expiryDate ? displayDate(r.values.expiryDate) : 'Unknown / unavailable') : ''}</td>
                            <td>{r.errors?.length ? <span className="mr-form__error">{r.errors.join(' ')}</span> : ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </details>
            </section>
          );
        })()}
      </div>
    </AdminLayout>
  );
}
