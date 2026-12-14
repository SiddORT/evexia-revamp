import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowLeft, Download, FileUp } from 'lucide-react';
import AdminLayout from '../../../components/admin/AdminLayout.jsx';
import ConfirmationDialog from '../../../components/admin/ConfirmationDialog.jsx';
import { continueNavigation, setNavigationGuard } from '../../../auth/navigationGuard.js';
import { commitLibraryImport, downloadLibrarySample, reviewLibraryImport } from '../../../services/stellergoTemplates.js';
import { BASE } from './shared.jsx';

const LIB = `${BASE}/allergens`;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ENTRIES = 1000;
const COLUMNS = ['Library Name', 'Status', 'Languages', 'Zones'];

function fileError(f) {
  if (!f) return 'Choose a CSV or XLSX file.';
  const ext = f.name.toLowerCase().split('.').pop();
  if (ext !== 'csv' && ext !== 'xlsx') return 'Use a .csv or .xlsx file.';
  if (f.size > MAX_BYTES) return `This file is ${(f.size / 1048576).toFixed(2)} MiB. The limit is 2 MiB.`;
  if (!f.size) return 'This file is empty.';
  return '';
}

function RowsTable({ rows, saved = false, testId }) {
  return (
    <div className="admin-table-scroll" tabIndex={0} aria-label="Import rows">
      <table className="stg-grid" data-testid={testId}>
        <thead><tr><th scope="col">Row</th><th scope="col">Reference</th><th scope="col">Library name</th><th scope="col">Status</th><th scope="col">Printed names</th><th scope="col">Zones</th><th scope="col">Outcome</th></tr></thead>
        <tbody>
          {rows.map((r) => {
            const bad = (r.errors || []).length > 0;
            const texts = Object.entries(r.texts || {});
            return (
              <tr key={r.row} data-invalid={bad || undefined} data-testid={`row-import-${r.row}`}>
                <td className="stg-serial">{r.row}</td>
                <td>{r.reference || <span className="stg-meta">None</span>}</td>
                <td>{r.name || <span className="stg-meta">None</span>}</td>
                <td>{r.status === 'active' ? 'Active' : r.status === 'inactive' ? 'Inactive' : (r.status || <span className="stg-meta">None</span>)}</td>
                <td>{texts.length ? <dl className="stg-dl">{texts.map(([lid, t]) => <div key={lid} style={{ display: 'contents' }}><dt>{r.language_names[lid] || 'Language label unavailable'}</dt><dd>{t}</dd></div>)}</dl> : <span className="stg-meta">None</span>}</td>
                <td>{(r.zones || []).length ? <div className="stg-langs">{r.zones.map((z) => <span key={z.id} className={`stg-chip${z.eligible === false ? ' stg-chip--warn' : ''}`}>{z.name}{z.eligible === false ? ' (retired)' : ''}</span>)}</div> : <span className="stg-meta">None</span>}</td>
                <td>{bad ? <ul className="stg-import-errs stg-err">{r.errors.map((e, n) => <li key={n}>{e}</li>)}</ul> : <span className="stg-chip">{saved ? 'Saved · no photo' : 'Valid, new'}</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function LibraryImport() {
  const [, navigate] = useLocation();
  const [file, setFile] = useState(null);
  const [fileErr, setFileErr] = useState('');
  const [review, setReview] = useState(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [ack, setAck] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [outcome, setOutcome] = useState(null); // { kind: 'unknown'|'stale'|'error', message }
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState('');
  const [sample, setSample] = useState({ format: '', message: '', error: '' });
  const [leave, setLeave] = useState(null);
  const fileRef = useRef(null);
  const backRef = useRef(null);
  const attempt = useRef(null); // frozen { file, review } for the in-flight / unknown confirmation
  const alive = useRef(true);
  const busy = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const locked = confirming || outcome?.kind === 'unknown';
  const pending = !!(file || review) && !result;
  const state = useRef({});
  state.current = { locked, pending, confirming };
  useEffect(() => setNavigationGuard((target) => {
    const s = state.current;
    if (s.confirming) { setNotice('Wait for the import confirmation to finish before leaving.'); return true; }
    if (s.locked) { setNotice('The import outcome is unknown. Retry the original confirmation before leaving.'); return true; }
    if (!s.pending) return false;
    setLeave(target); return true;
  }), []);
  useEffect(() => {
    const warn = (e) => { const s = state.current; if (s.locked || s.pending) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const validCount = review ? review.rows.filter((r) => !(r.errors || []).length).length : 0;
  const invalidCount = review ? review.rows.length - validCount : 0;

  function choose(f) {
    if (locked || reviewing) return;
    setFile(f || null); setReview(null); setAck(false); setOutcome(null); setReviewError(''); setNotice('');
    setFileErr(f ? fileError(f) : '');
  }

  async function runReview() {
    if (busy.current || locked || !file) return;
    const err = fileError(file);
    if (err) { setFileErr(err); return; }
    busy.current = true; setReviewing(true); setReviewError(''); setReview(null); setAck(false); setOutcome(null);
    try {
      const r = await reviewLibraryImport(file, crypto.randomUUID()); // every review gets a NEW request_id
      if (!alive.current) return;
      if (r.rows.length > MAX_ENTRIES) { setReviewError(`This file has ${r.rows.length} entries. The limit is ${MAX_ENTRIES}.`); return; }
      setReview(r);
    } catch (e) {
      if (alive.current) setReviewError(e?.message || 'The file could not be reviewed.');
    } finally { busy.current = false; if (alive.current) setReviewing(false); }
  }

  async function commit(a) {
    busy.current = true; setConfirming(true); setNotice('');
    try {
      const r = await commitLibraryImport(a.file, a.review);
      if (!alive.current) return;
      attempt.current = null;
      setOutcome(null); setResult(r);
      state.current = { ...state.current, locked: false, pending: false };
    } catch (e) {
      if (!alive.current) return;
      if (e?.status === 409) {
        attempt.current = null;
        setReview(null); setAck(false);
        setOutcome({ kind: 'stale', message: `${e.message ? `${e.message} ` : ''}The review no longer matches the library, so nothing was imported. Review the file again; a new review will be issued before you can confirm.` });
      } else if (e?.ambiguous || !e?.status || e.status >= 500) {
        setOutcome({ kind: 'unknown', message: `${e?.message || 'The import outcome is unknown.'} The same file and review stay locked. Retrying sends the original request ID and digest, so if the first attempt was recorded the server returns that receipt instead of importing twice.` });
      } else {
        attempt.current = null;
        setOutcome({ kind: 'error', message: e.message || 'Import failed. Nothing was imported.' });
      }
    } finally { busy.current = false; if (alive.current) setConfirming(false); }
  }
  function confirm() {
    if (busy.current || attempt.current || !review || !file || !ack || !validCount) return;
    attempt.current = Object.freeze({ file, review });
    commit(attempt.current);
  }
  function retryOriginal() { if (!busy.current && attempt.current && outcome?.kind === 'unknown') commit(attempt.current); }

  function reset() {
    attempt.current = null;
    setFile(null); setReview(null); setAck(false); setOutcome(null); setResult(null); setReviewError(''); setFileErr(''); setNotice('');
  }

  async function getSample(format) {
    if (sample.format) return;
    const label = format === 'xlsx' ? 'XLSX' : 'CSV';
    setSample({ format, message: '', error: '' });
    try {
      await downloadLibrarySample(format);
      if (alive.current) setSample({ format: '', message: `Sample ${label} download started. It uses your active Language Master entries.`, error: '' });
    } catch (e) {
      if (alive.current) setSample({ format: '', message: '', error: `Sample ${label} could not be downloaded: ${e?.message || 'unknown error'}.` });
    }
  }

  function back() {
    const s = state.current;
    if (s.confirming) { setNotice('Wait for the import confirmation to finish before leaving.'); return; }
    if (s.locked) { setNotice('The import outcome is unknown. Retry the original confirmation before leaving.'); return; }
    if (s.pending) { setLeave({ kind: 'href', href: LIB }); return; }
    navigate(LIB);
  }

  return (
    <AdminLayout title="Stellergo Kit Test" breadcrumb={{ label: 'Import library entries' }}>
      <div className="stg stg-import">
        <div className="stg-head">
          <div>
            <h1>Import library entries</h1>
            <p>Creates new entries from authored names only. Reviewing saves nothing. Existing entries are never overwritten, and imported entries have no photograph until you attach a verified one from each entry.</p>
          </div>
          <div className="stg-actions">
            <button ref={backRef} type="button" className="admin-button admin-button--secondary" disabled={locked} onClick={back} data-testid="button-back-library"><ArrowLeft size={15} aria-hidden="true" /> Back to library</button>
          </div>
        </div>

        {notice && <div className="admin-feedback" role="status" data-testid="status-import-notice">{notice}</div>}

        <section className="stg-section">
          <header><h2>File format</h2><span className="stg-meta">CSV or XLSX · up to 2 MiB · up to {MAX_ENTRIES} entries · 4 columns</span></header>
          <div className="stg-section__body">
            <ol className="stg-import-cols" data-testid="list-import-columns">
              {COLUMNS.map((c) => <li key={c}><strong>{c}</strong></li>)}
            </ol>
            <details><summary>Fields and transfer limits</summary>
              <p className="stg-meta">Languages is a JSON object mapping active saved language names to printed text, for example <code>{`{"English": "Dust Mite"}`}</code>. Zones is a semicolon-separated list of active saved Zone names, or blank for unassigned. Status is active or inactive. Earlier 5-column backups with Entry Reference and ID-based JSON remain supported.</p>
              <p className="stg-meta">Each entry needs a library name and 1–100 authored language names; it may have 0–100 zones. Names allow 160 characters, translations 240, each transfer cell 10,000. A file may reference at most 10,000 distinct languages and 10,000 distinct zones. XLSX permits one worksheet, at most 100 archive members, 8 MiB expanded and 4 MiB per member. No images, links, file paths, macros or formulas. Exported existing entries are skipped, not updated.</p>
            </details>
            <p className="stg-meta">Use the Excel (.xlsx) sample when opening in Microsoft Excel so columns stay separated.</p>
            <div className="stg-actions">
              <button type="button" className="admin-button" disabled={!!sample.format} onClick={() => getSample('xlsx')} data-testid="button-sample-xlsx"><Download size={15} aria-hidden="true" /> {sample.format === 'xlsx' ? 'Preparing…' : 'Sample XLSX'}</button>
              <button type="button" className="admin-button admin-button--secondary" disabled={!!sample.format} onClick={() => getSample('csv')} data-testid="button-sample-csv"><Download size={15} aria-hidden="true" /> {sample.format === 'csv' ? 'Preparing…' : 'Sample CSV'}</button>
            </div>
            {sample.message && <span className="stg-meta" role="status" data-testid="status-sample">{sample.message}</span>}
            {sample.error && <span className="stg-err" role="alert" data-testid="status-sample-error">{sample.error}</span>}
          </div>
        </section>

        {result ? (
          <section className="stg-section" data-testid="panel-import-result">
            <header><h2>Import result</h2><span className="stg-meta">Request {result.request_id}</span></header>
            <div className="stg-section__body">
              <div className="stg-import-counts">
                <span className="stg-chip" data-testid="text-import-saved">{result.imported} saved</span>
                <span className={`stg-chip${result.skipped ? ' stg-chip--warn' : ''}`} data-testid="text-import-skipped">{result.skipped} skipped</span>
              </div>
              {result.imported > 0 && <span className="stg-meta">New entries have no photograph yet. Attach a verified photograph from each entry before templates can use it.</span>}
              {result.rows.length > 0 && <RowsTable rows={result.rows} saved testId="table-import-result" />}
              <div className="stg-actions">
                <button type="button" className="admin-button" onClick={reset} data-testid="button-import-another">Import another batch</button>
                <Link href={LIB} className="admin-button admin-button--secondary" data-testid="link-result-library">Back to library</Link>
              </div>
            </div>
          </section>
        ) : (
          <section className="stg-section">
            <header><h2>Review</h2><span className="stg-meta">{review ? `${review.rows.length} rows reviewed` : 'Nothing reviewed yet'}</span></header>
            <div className="stg-section__body">
              <div className="stg-import-file">
                <input ref={fileRef} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden tabIndex={-1} aria-hidden="true"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) choose(f); }} />
                <button type="button" className="admin-button admin-button--secondary" disabled={locked || reviewing} onClick={() => fileRef.current?.click()} aria-invalid={!!fileErr || undefined} data-testid="button-choose-import-file"><FileUp size={15} aria-hidden="true" /> {file ? 'Choose another file' : 'Choose file'}</button>
                <span className="stg-meta" data-testid="text-import-file">{file ? `${file.name} · ${(file.size / 1024).toFixed(1)} KiB` : 'No file chosen'}</span>
                <button type="button" className="admin-button" disabled={!file || !!fileErr || locked || reviewing} onClick={runReview} data-testid="button-review-import">{reviewing ? 'Reviewing…' : review ? 'Review again' : 'Review file'}</button>
              </div>
              {fileErr && <span className="stg-err" role="alert">{fileErr}</span>}
              {reviewError && <div className="stg-banner stg-banner--error" role="alert" data-testid="status-review-error"><strong>Review failed</strong><span>{reviewError} Nothing was saved.</span></div>}

              {outcome && (
                <div className={`stg-banner ${outcome.kind === 'error' ? 'stg-banner--error' : 'stg-banner--warn'}`} role="alert" data-testid={`status-import-${outcome.kind}`}>
                  <strong>{outcome.kind === 'unknown' ? 'Import outcome unknown' : outcome.kind === 'stale' ? 'Review is out of date' : 'Import failed'}</strong>
                  <span>{outcome.message}</span>
                  {outcome.kind === 'unknown' && review && <span className="stg-meta">Keep this original confirmation reference: {review.request_id}</span>}
                  {outcome.kind === 'unknown' && <div className="stg-actions"><button type="button" className="admin-button" disabled={confirming} onClick={retryOriginal} data-testid="button-retry-import">{confirming ? 'Retrying…' : 'Retry original confirmation'}</button></div>}
                </div>
              )}

              {reviewing && <div aria-busy="true">{[0, 1, 2].map((n) => <div key={n} className="stg-skel" style={{ height: 28, marginTop: 6 }} />)}</div>}
              {review && !reviewing && (
                <>
                  <div className="stg-import-counts">
                    <span className="stg-chip" data-testid="text-review-valid">{validCount} valid new {validCount === 1 ? 'entry' : 'entries'}</span>
                    <span className={`stg-chip${invalidCount ? ' stg-chip--warn' : ''}`} data-testid="text-review-invalid">{invalidCount} will be skipped</span>
                  </div>
                  {review.rows.length ? <RowsTable rows={review.rows} testId="table-import-review" />
                    : <div className="admin-empty" role="status"><strong>No entries found</strong><p>The file has no data rows below the header.</p></div>}
                  {validCount > 0 ? (
                    <div className="stg-banner stg-banner--warn">
                      <label className="stg-lib-check">
                        <input type="checkbox" checked={ack} disabled={locked} onChange={(e) => setAck(e.target.checked)} data-testid="checkbox-import-ack" />
                        <span>Create {validCount} text-only new {validCount === 1 ? 'entry' : 'entries'} exactly as reviewed{invalidCount ? `, skipping ${invalidCount} invalid ${invalidCount === 1 ? 'row' : 'rows'} for the reasons shown` : ''}. Entries remain incomplete until a verified photograph is attached.</span>
                      </label>
                      <div className="stg-actions">
                        <button type="button" className="admin-button" disabled={!ack || locked} onClick={confirm} data-testid="button-confirm-import">{confirming ? 'Importing…' : `Import ${validCount} ${validCount === 1 ? 'entry' : 'entries'}`}</button>
                      </div>
                    </div>
                  ) : review.rows.length > 0 && <span className="stg-err" role="status">No row is valid, so there is nothing to import. Fix the file and review again.</span>}
                </>
              )}
            </div>
          </section>
        )}
      </div>
      {leave && <ConfirmationDialog title="Leave this import?" description="The chosen file and its review will be discarded. Nothing has been imported." actionLabel="Discard and leave" destructive
        returnFocusRef={backRef} onClose={() => setLeave(null)} onConfirm={() => { const t = leave; setLeave(null); state.current = { ...state.current, pending: false }; continueNavigation(t, navigate); }} />}
    </AdminLayout>
  );
}
