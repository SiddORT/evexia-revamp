import { useEffect, useRef, useState } from 'react';
import Dialog from './Dialog.jsx';
import { formatAdminTimestamp } from './adminPreferences.js';
import { announceSalesHistoryChange, getSalesTargetHistory, saveSalesTargetHistory } from '../../services/serverSalesTargets.js';
import { QUARTERS, formatCents, parseCents } from '../../services/salesTargetFields.js';
import '../../salesTarget.css';

const MONTHS = { q1: ['Apr', 'Jun', 0], q2: ['Jul', 'Sep', 0], q3: ['Oct', 'Dec', 0], q4: ['Jan', 'Mar', 1] };
const AMOUNT = /^\d{1,12}(\.\d{1,2})?$/;
const toDraft = (quarters) => Object.fromEntries(QUARTERS.map((k) => [k, { sales: quarters?.[k]?.sales ?? '', returns: quarters?.[k]?.returns ?? '' }]));
const payloadQuarters = (draft) => Object.fromEntries(QUARTERS.map((k) => {
  const s = draft[k].sales.trim(), r = draft[k].returns.trim();
  return [k, s === '' && r === '' ? { sales: null, returns: null } : { sales: s, returns: r }];
}));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
const money = (c) => (c == null ? '—' : formatCents(c));

function errorsOf(draft) {
  const out = {};
  for (const k of QUARTERS) {
    const s = draft[k].sales.trim(), r = draft[k].returns.trim();
    if (s === '' && r === '') continue;
    if (s === '' || !AMOUNT.test(s) || parseCents(s) === null) out[`${k}-sales`] = s === '' ? 'Enter sales, or clear both values to leave this quarter blank.' : 'Use a non-negative amount with up to 12 digits and at most 2 decimals.';
    if (r === '' || !AMOUNT.test(r) || parseCents(r) === null) out[`${k}-returns`] = r === '' ? 'Enter returns (0 if none), or clear both values.' : 'Use a non-negative amount with up to 12 digits and at most 2 decimals.';
  }
  return out;
}
// Exact BigInt cents; null when a quarter is blank or invalid.
function rowCents(q) {
  const s = q.sales.trim(), r = q.returns.trim();
  if (s === '' && r === '') return { blank: true };
  const sc = AMOUNT.test(s) ? parseCents(s) : null, rc = AMOUNT.test(r) ? parseCents(r) : null;
  return { sales: sc, returns: rc, net: sc != null && rc != null ? sc - rc : null };
}

export default function SalesTargetHistoryForm({ record, canEdit, onClose }) {
  const [server, setServer] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loadRev, setLoadRev] = useState(0);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState('');
  const [pending, setPending] = useState(false);
  const [stale, setStale] = useState(null);
  const [uncertain, setUncertain] = useState(null); // exact body awaiting resolution
  const [changed, setChanged] = useState(false);
  const busy = useRef(false);
  const firstField = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoadError('');
    getSalesTargetHistory(record.id, controller.signal).then((fresh) => {
      if (controller.signal.aborted) return;
      if (fresh.mrId !== record.mrId || Number(fresh.startYear) !== Number(record.startYear)) {
        setLoadError('The history returned does not match this MR and financial year. Nothing is shown or editable. Close and refresh the list.');
        return;
      }
      setServer(fresh);
      setDraft((old) => old ?? toDraft(fresh.quarters));
    }).catch((cause) => { if (!controller.signal.aborted) setLoadError(cause.message || 'Quarterly history could not be loaded.'); });
    return () => controller.abort();
  }, [record, loadRev]);

  const editable = canEdit && server && !loadError && !stale && !uncertain;
  const change = (k, field, value) => {
    setDraft((old) => { const next = { ...old, [k]: { ...old[k], [field]: value } }; if (Object.keys(errors).length) setErrors(errorsOf(next)); return next; });
    setMessage(''); setSaved('');
  };

  async function send(body) {
    if (busy.current) return;
    busy.current = true; setPending(true); setMessage('');
    try {
      const result = await saveSalesTargetHistory(record.id, body);
      setServer(result); setDraft(toDraft(result.quarters)); setUncertain(null); setStale(null); setChanged(true);
      setSaved(`History saved (version ${result.version}).`);
      announceSalesHistoryChange();
    } catch (cause) {
      if (cause.code === 'sales_history_stale' || cause.code === 'sales_target_history_stale') {
        setUncertain(null);
        try {
          const current = await getSalesTargetHistory(record.id);
          setStale(current.mrId === record.mrId && Number(current.startYear) === Number(record.startYear)
            ? current : { unavailable: true });
        } catch { setStale({ unavailable: true }); }
        setMessage('Someone else saved this history after you opened it. Nothing was overwritten. Review the current server values below.');
      } else if (cause.ambiguous || !cause.status || cause.status >= 500) {
        setUncertain(body);
        setMessage(`${cause.message || 'The save response was not received.'} The outcome is unknown. Your draft is kept and locked; retry sends the identical submission with the same request ID, without adding it twice.`);
      } else {
        if (cause.fields) setErrors((old) => ({ ...old, ...cause.fields }));
        setMessage(`${cause.message || 'History could not be saved.'}${cause.status === 401 ? ' Your session was checked; your draft is kept. Save again when ready.' : ' Your draft is kept.'}`);
      }
    } finally { busy.current = false; setPending(false); }
  }
  function submit(event) {
    event.preventDefault();
    if (busy.current || !editable) return;
    const found = errorsOf(draft);
    setErrors(found);
    if (Object.keys(found).length) { setMessage('Fix the highlighted quarters. Your draft is kept.'); return; }
    void send({ mrId: record.mrId, startYear: Number(record.startYear), expected_version: server.version, request_id: uuid(), quarters: payloadQuarters(draft) });
  }
  function loadCurrent() {
    setServer(stale); setDraft(toDraft(stale.quarters)); setStale(null); setErrors({}); setMessage(''); setSaved('');
    requestAnimationFrame(() => firstField.current?.focus());
  }

  const fy = `${record.startYear}–${record.endYear}`;
  const rows = draft ? QUARTERS.map((k) => [k, rowCents(draft[k])]) : [];
  const anyInvalid = rows.some(([, r]) => !r.blank && r.net == null);
  const sum = (key) => anyInvalid ? null : rows.reduce((t, [, r]) => (r.blank ? t : t + r[key]), 0n);
  const err = (id) => errors[id] && <span className="admin-target-form__error" id={`history-error-${id}`} role="alert">{errors[id]}</span>;
  const view = (k, f) => (draft[k][f].trim() === '' ? 'Blank' : parseCents(draft[k][f]) == null ? draft[k][f] : formatCents(parseCents(draft[k][f])));
  const close = () => onClose(changed);

  return <Dialog className="admin-target-dialog admin-history-dialog" eyebrow="Sales Target Master" title={canEdit ? 'Quarterly sales history' : 'View quarterly sales history'}
    description="Sales and returns recorded before or outside the portal, per quarter. Net = sales − returns. Achievement adds this net to approved portal orders."
    dismissDisabled={pending} onClose={close}>
    <form className="admin-history-form" onSubmit={submit} noValidate aria-busy={pending || (!server && !loadError)}>
      <dl className="admin-history-identity" data-testid="text-history-identity">
        <div><dt>MR</dt><dd>{record.mrName} ({record.employeeCode})</dd></div>
        <div><dt>Financial year</dt><dd>{fy}</dd></div>
        <div><dt>Version</dt><dd>{server ? server.version : '…'}</dd></div>
        <div><dt>Last updated</dt><dd>{server?.updatedAt ? `${server.updatedBy || '—'} · ${formatAdminTimestamp(server.updatedAt)}` : server ? 'Never' : '…'}</dd></div>
      </dl>
      <p className="admin-history-warning" role="note">Enter only business that is not already recorded as portal orders. Approved portal orders are counted automatically; entering them here counts them twice.</p>
      <p className="admin-history-note">History belongs to this MR and financial year, not to the target row. Deleting the target keeps it; editing the target's MR or year does not move it.</p>
      {loadError ? <div className="admin-feedback admin-feedback--error" role="alert" data-testid="status-history-load-error">{loadError}
        <div className="admin-dialog__actions"><button type="button" className="admin-button admin-button--secondary" onClick={() => setLoadRev((n) => n + 1)} data-testid="button-retry-history">Retry loading history</button></div></div>
        : !draft ? <p className="admin-empty" role="status">Loading current quarterly history…</p> : <fieldset disabled={pending} style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className="sr-only">Quarterly sales and returns for {fy}</legend>
        <table className="admin-history-table">
          <thead><tr><th scope="col">Quarter</th><th scope="col">Sales</th><th scope="col">Returns</th><th scope="col" className="num">Net</th></tr></thead>
          <tbody>{rows.map(([k, r], i) => { const [a, b, off] = MONTHS[k]; const yr = Number(record.startYear) + off;
            const qlabel = `${k.toUpperCase()} (${a}–${b} ${yr})`;
            return <tr key={k}>
              <th scope="row">{k.toUpperCase()}<small>{a}–{b} {yr}</small></th>
              {['sales', 'returns'].map((f) => <td key={f} data-label={f === 'sales' ? 'Sales' : 'Returns'}>{editable
                ? <><input ref={i === 0 && f === 'sales' ? firstField : undefined} inputMode="decimal" aria-label={`${qlabel} ${f}`} value={draft[k][f]} placeholder="Blank"
                    onChange={(e) => change(k, f, e.target.value)} aria-invalid={Boolean(errors[`${k}-${f}`])} aria-describedby={errors[`${k}-${f}`] ? `history-error-${k}-${f}` : undefined}
                    data-testid={`input-history-${k}-${f}`} />{err(`${k}-${f}`)}</>
                : <span data-testid={`text-history-${k}-${f}`}>{view(k, f)}</span>}</td>)}
              <td className={`num${r.net != null && r.net < 0n ? ' admin-history-net--negative' : ''}`} data-label="Net" data-testid={`text-history-${k}-net`}>{r.blank ? 'Blank' : money(r.net)}</td>
            </tr>; })}</tbody>
          <tfoot><tr><th scope="row">Annual</th><td data-label="Sales" data-testid="text-history-annual-sales">{money(sum('sales'))}</td><td data-label="Returns" data-testid="text-history-annual-returns">{money(sum('returns'))}</td>
            <td className={`num${sum('net') != null && sum('net') < 0n ? ' admin-history-net--negative' : ''}`} data-label="Net" data-testid="text-history-annual-net">{money(sum('net'))}</td></tr></tfoot>
        </table>
        <p className="admin-history-note">Leave both values empty for a quarter with no history. Net may be negative when returns exceed sales. Amounts are saved exactly as typed, without rounding.</p>
      </fieldset>}
      {saved && <div className="admin-feedback" role="status" data-testid="status-history-saved">{saved}</div>}
      {message && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="status-history-error">{message}</div>}
      {stale && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="status-history-stale">
        {stale.unavailable ? 'Current server values could not be loaded. Close and reopen to review.' : <>Server version {stale.version}{stale.updatedBy ? ` by ${stale.updatedBy}` : ''}: {QUARTERS.map((k) => `${k.toUpperCase()} ${stale.quarters?.[k]?.sales == null ? 'blank' : `sales ${stale.quarters[k].sales}, returns ${stale.quarters[k].returns}`}`).join('; ')}. Your draft above is unchanged.</>}
        <div className="admin-dialog__actions">{!stale.unavailable && <button type="button" className="admin-button admin-button--secondary" onClick={loadCurrent} data-testid="button-history-load-current">Discard my draft and load current values</button>}</div></div>}
      {uncertain && <div className="admin-dialog__actions">
        <button type="button" className="admin-button" disabled={pending} onClick={() => void send(uncertain)} data-testid="button-history-retry-same">{pending ? 'Retrying…' : 'Retry same submission'}</button>
        </div>}
      <div className="admin-dialog__actions">
        <button type="button" className="admin-button admin-button--secondary" disabled={pending} onClick={close} data-testid="button-close-history">{canEdit ? 'Close' : 'Done'}</button>
        {canEdit && <button type="submit" className="admin-button" disabled={pending || !editable} data-testid="button-save-history">{pending && !uncertain ? 'Saving…' : 'Save history'}</button>}
      </div>
    </form>
  </Dialog>;
}
