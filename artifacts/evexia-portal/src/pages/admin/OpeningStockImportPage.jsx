import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, CheckCircle2, Download, FileSpreadsheet, Upload, XCircle } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import MasterImportTabs from '../../components/admin/MasterImportTabs.jsx';
import OpeningPendingBanner from '../../components/admin/OpeningPendingBanner.jsx';
import { countLabel } from '../../components/admin/ImportOutcome.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import useProductDraftNavigation from '../../hooks/useProductDraftNavigation.js';
import { recordLocalAction } from '../../services/localActivity.js';
import { listReference } from '../../services/serverInventory.js';
import { commitOpening, downloadSample, journaled, listItemReferences, money, newId, pendingOpening, reviewImport, valueMoney } from '../../services/openingStock.js';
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

/** Real paged, searchable active locations so spreadsheet cells can use the exact location name. */
function LocationGuide() {
  const [query, setQuery] = useState('');
  const [state, setState] = useState({ items: [], filtered: 0, loading: true, error: '' });
  const [tick, setTick] = useState(0);
  const [copied, setCopied] = useState('');
  const seq = useRef(0);
  function run(offset, replace) {
    const mine = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: '', items: replace ? [] : s.items }));
    listReference('locations', { query: query.trim(), offset, limit: 25, purpose: 'opening_stock' }).then((d) => {
      if (mine === seq.current) setState((s) => ({ items: replace ? d.items : [...s.items, ...d.items], filtered: d.filtered, loading: false, error: '' }));
    }).catch((e) => { if (mine === seq.current) setState((s) => ({ ...s, loading: false, error: e.message || 'Locations could not be loaded.' })); });
  }
  useEffect(() => { const t = setTimeout(() => run(0, true), query ? 250 : 0); return () => { clearTimeout(t); seq.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, tick]);
  async function copy(text, id) {
    try { await navigator.clipboard.writeText(text); setCopied(id); } catch { setCopied(''); }
  }
  return (
    <section className="excel-import__report opening-stock-import__guide" aria-labelledby="os-loc-guide-title" data-testid="panel-location-guide">
      <div className="excel-import__report-head">
        <div>
          <p className="admin-page-head__eyebrow">Reference</p>
          <h2 id="os-loc-guide-title">Storage location guide</h2>
          <p>Enter an active location name in the Storage location column, or leave it blank for Unallocated.</p>
        </div>
      </div>
      <div className="opening-stock-import__guide-search">
        <label htmlFor="os-loc-guide-search">Search locations</label>
        <input
          id="os-loc-guide-search"
          type="search"
          className="mr-form__control"
          placeholder="Filter active storage locations…"
          maxLength={200}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="input-location-guide-search"
        />
      </div>
      {state.error && (
        <div className="admin-feedback admin-feedback--error inv-banner" role="alert">
          <p>{state.error}</p>
          <button type="button" className="admin-button admin-button--secondary" onClick={() => setTick((t) => t + 1)}>Retry</button>
        </div>
      )}
      <div className="inv-scroll">
        <table className="inv-lines opening-stock-import__guide-table">
          <thead><tr><th scope="col">Location</th><th scope="col">Copy</th></tr></thead>
          <tbody>
            {state.items.map((l) => (
              <tr key={l.id}>
                <td>{l.name}</td>
                <td>
                  <button
                    type="button"
                    className="admin-button admin-button--secondary"
                    onClick={() => copy(l.name, l.id)}
                    data-testid={`button-copy-location-${l.id}`}
                  >
                    {copied === l.id ? 'Copied' : 'Copy name'}
                  </button>
                </td>
              </tr>
            ))}
            {!state.loading && !state.items.length && !state.error && <tr><td colSpan={2}>No active locations match.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="inv-more" aria-live="polite">
        {state.loading && <span>Loading locations…</span>}
        {!state.loading && state.filtered > 0 && <span>Showing {state.items.length} of {state.filtered}.</span>}
        {!state.loading && state.items.length < state.filtered && (
          <button type="button" className="admin-button admin-button--secondary" onClick={() => run(state.items.length, false)}>Load more</button>
        )}
      </div>
    </section>
  );
}

const STATE_LABEL = { ready: 'Ready', skipped: 'Skipped (untouched)', already_imported: 'Already imported' };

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
    <AdminLayout title="Import opening stock">
      <div className="excel-import excel-import--opening-stock opening-stock-import">
        <button type="button" className="excel-import__back" disabled={busy === 'commit'} onClick={() => leaveGuard(BASE)}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to Opening Stock
        </button>
        <div className="admin-page-head">
          <div>
            <h1>Import opening stock</h1>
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
            <p>Fill quantity, unit rate, optional storage location and optional expiry date without changing the sample headers.</p>
            <details className="excel-import__help">
              <summary>Column guide, rules &amp; older backups</summary>
              <div className="excel-import__help-body">
                <div className="excel-import__columns">
                  <div className="excel-import__column-group"><strong>Sample &amp; export columns</strong><span>Item type · Item name · Unit · Quantity · Unit rate · Storage location · Recorded date · Expiry date</span></div>
                  <div className="excel-import__column-group"><strong>Older backups</strong><span>Keep the sample headers unchanged. Earlier 12- and 13-column backups with Source/Row/Item/Location IDs remain supported.</span></div>
                </div>
                <ul className="excel-import__rules">
                  <li><strong>Required fields:</strong> Fill Item type (allergen or combo), Item name, Quantity, and Unit rate for the rows you need.</li>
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
            <p>Upload a UTF-8 CSV or Excel (.xlsx) file (up to 2 MiB and 1,000 catalogue rows). Untouched, zero-quantity, and already-imported rows are skipped.</p>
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
        {review && (
          <section className="excel-import__report" aria-labelledby="excel-report-title" aria-live="polite" data-testid="panel-import-review">
            <div className="excel-import__report-head">
              <div>
                <p className="admin-page-head__eyebrow">Upload summary</p>
                <h2 id="excel-report-title">{file?.name || 'Review'}</h2>
                <p>
                  {review.validCount} ready, {review.skippedCount} skipped, {review.alreadyImportedCount} already imported, {review.invalidCount} with errors. No rows have been saved by this review.
                </p>
              </div>
              <div className="excel-import__totals">
                <span className="excel-import__valid"><CheckCircle2 size={17} aria-hidden="true" /> {review.validCount} ready</span>
                <span className="excel-import__neutral">{review.skippedCount} skipped</span>
                {review.alreadyImportedCount > 0 && <span className="excel-import__neutral">{review.alreadyImportedCount} already imported</span>}
                <span className="excel-import__invalid"><XCircle size={17} aria-hidden="true" /> {review.invalidCount} with errors</span>
              </div>
            </div>
            {review.alreadyImportedCount > 0 && (
              <div className="admin-feedback" role="status" data-testid="text-already-imported">
                {review.alreadyImportedCount} row{review.alreadyImportedCount === 1 ? ' is' : 's are'} already imported and will not be posted again. Confirmation requires at least one valid new entry.
              </div>
            )}
            {names.error && <p className="mr-form__hint" role="status">{names.error}</p>}
            {review.summary && (
              <div className="opening-stock-import__table-block">
                <p className="mr-form__hint">{review.summary.records} record{review.summary.records === 1 ? '' : 's'} would be created. {review.summary.scope}</p>
                <div className="inv-scroll">
                  <table className="inv-lines">
                    <caption>Reviewed quantity and opening value by item, unit and original location</caption>
                    <thead>
                      <tr><th scope="col">Item</th><th scope="col">Location</th><th scope="col">Quantity</th><th scope="col">Opening value</th></tr>
                    </thead>
                    <tbody>
                      {review.summary.breakdown.map((b) => (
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
            )}
            <div className="opening-stock-import__table-block">
              <div className="inv-scroll">
                <table className="inv-lines">
                  <thead>
                    <tr>
                      <th scope="col">Row</th>
                      <th scope="col">State</th>
                      <th scope="col">Item</th>
                      <th scope="col">Quantity</th>
                      <th scope="col">Unit rate</th>
                      <th scope="col">Location</th>
                      <th scope="col">Expiry</th>
                      <th scope="col">Errors</th>
                    </tr>
                  </thead>
                  <tbody>
                    {review.rows.map((r) => (
                      <tr key={r.row}>
                        <td>{r.row}</td>
                        <td>{r.errors?.length ? 'Error' : STATE_LABEL[r.state] || r.state}</td>
                        <td>
                          {r.values ? (names.items.get(`${r.values.itemKind}:${r.values.itemId}`)?.name || `${r.values.itemKind === 'combo' ? 'Product' : 'Allergen'} ${r.values.itemId}`) : ''}
                          {r.values && (
                            <span className="stock-sub">
                              {r.values.itemKind === 'combo' ? 'Product' : 'Allergen'}
                              {names.items.get(`${r.values.itemKind}:${r.values.itemId}`)?.unit ? ` · ${names.items.get(`${r.values.itemKind}:${r.values.itemId}`).unit}` : ''}
                            </span>
                          )}
                        </td>
                        <td className="inv-mono">{r.values?.quantity ?? ''}</td>
                        <td className="inv-mono">{r.values?.unitRate != null ? money(r.values.unitRate) : ''}</td>
                        <td>{r.values ? (r.values.locationId ? (names.locations.get(r.values.locationId) || r.values.locationId) : 'Unallocated') : ''}</td>
                        <td>{r.values ? (r.values.expiryDate ? displayDate(r.values.expiryDate) : 'Unknown / unavailable') : ''}</td>
                        <td>{r.errors?.length ? <span className="mr-form__error" role="alert">{r.errors.join(' ')}</span> : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            {!review.valid && <p className="mr-form__error" role="alert">No valid new entries remain. Correct the marked rows and review again. Nothing has been saved.</p>}
            {!review.command && <p className="mr-form__hint" role="status">Every row is untouched, so there is nothing to commit. Fill quantity and unit rate for the rows you need.</p>}
            <div className="opening-stock-import__actions">
              <button
                type="button"
                className="admin-button"
                disabled={!review.valid || !review.command || !review.reviewToken || Boolean(busy) || blocked}
                onClick={commit}
                data-testid="button-commit-import"
              >
                {busy === 'commit' ? 'Importing…' : `Import ${review.validCount} valid new entries; skip ${review.invalidCount} invalid, ${review.skippedCount} untouched and ${review.alreadyImportedCount} already imported`}
              </button>
            </div>
          </section>
        )}
        <LocationGuide />
      </div>
    </AdminLayout>
  );
}
