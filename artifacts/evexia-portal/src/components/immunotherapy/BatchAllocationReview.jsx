import { useEffect, useRef, useState } from 'react';
import { getSession, sessionEpoch, subscribeSession } from '../../auth/adminSession.js';
import { useAdminDateFormatters } from '../admin/adminPreferences.js';
import ImmDialog from './ImmDialog.jsx';
import './batchAllocationReview.css';

export function BatchAllocations({ materials, allocations, actual = false }) {
  const { date } = useAdminDateFormatters();
  return <div className="imm-batch-review__scroll" role="region" aria-label={actual ? 'Actual consumed batches' : 'Proposed supplying batches'} tabIndex={0}>
    <table className="imm-batch-review__table">
      <caption>{actual ? 'Saved actual consumption' : 'Proposed · not reserved or deducted'}</caption>
      <thead><tr>{['Allergen / material', 'Required ml', 'Supplying batch', 'Expiry', 'Storage location', actual ? 'Consumed ml' : 'Allocated ml', 'Preference'].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{materials.map((material) => {
        const supplying = allocations.filter((allocation) => allocation.materialId === material.materialId);
        return supplying.length ? supplying.map((allocation, index) => <tr key={`${material.materialId}-${index}`}>
          <th scope="row">{material.name}</th><td>{material.quantityMl}</td>
          <td>{allocation.batchNo || 'Not recorded'}{allocation.inHouseDiluted === true
            && <span className="imm-batch-review__badge">In-house diluted</span>}</td><td>{allocation.expiryDate ? date(allocation.expiryDate) : 'Not recorded'}</td>
          <td>{allocation.locationName || 'Not recorded'}</td><td>{allocation.quantityMl}</td>
          <td><span className={`imm-batch-review__preference${allocation.fallback === true ? ' imm-batch-review__preference--fallback' : ''}`}>{allocation.fallback === true ? 'Shorter-life' : allocation.fallback === false ? '> 6 months' : 'Not recorded'}</span></td>
        </tr>) : <tr key={material.materialId}><th scope="row">{material.name}</th><td>{material.quantityMl}</td>
          <td colSpan={5}>{material.quantityMl === '0.00' ? 'No quantity required' : 'No usable allocation proposed'}</td></tr>;
      })}</tbody>
    </table>
  </div>;
}

export function SavedBatchConsumption({ consumption }) {
  const { date } = useAdminDateFormatters();
  if (!consumption) return null;
  const preference = consumption.preference;
  return <section className="imm-batch-review imm-batch-review--saved" aria-label="Saved actual batch consumption">
    <h3>Actual batches consumed on approval</h3>
    <p>Immutable saved consumption, not today’s proposal. Returns do not automatically restock materials.</p>
    {preference ? <p className="imm-batch-review__meta"><span>Approval business date · {date(preference.businessDate)} (Asia/Kolkata)</span><span>Preferred expiry strictly after {date(preference.cutoffDate)}</span></p>
      : <p className="imm-batch-review__meta">Historical consumption: six-month preference evidence was not recorded.</p>}
    {preference?.warnings?.map((warning, index) => <p className="imm-batch-review__notice imm-batch-review__warning" key={index}>{warning.message}</p>)}
    {consumption.finishedUses?.map((u) => <p className="imm-batch-review__notice" key={u.unitId}>Committed finished product use: {u.unitId} → {u.suborderId}. No raw ingredients were deducted for this suborder.</p>)}
    <BatchAllocations actual materials={consumption.materials || []} allocations={consumption.allocations || []} />
  </section>;
}

export function SavedBatchConsumptionDialog({ order, onClose, returnFocusRef }) {
  // Saved evidence only: opening this dialog never mounts the proposal requester.
  return <ImmDialog title="Batch review" eyebrow={order.number} onClose={onClose}
    returnFocusRef={returnFocusRef} className="imm-batch-review__dialog">
    <div className="imm-batch-review__body">
      <SavedBatchConsumption consumption={order.materialConsumption} />
    </div>
    <div className="imm-batch-review__actions">
      <button type="button" className="admin-button admin-button--secondary" onClick={onClose}>Close</button>
    </div>
  </ImmDialog>;
}

export async function fetchBatchReview(request, orderId, version, signal) {
  const value = await request(`/${orderId}/batch-review`, { params: { expected_version: version }, signal });
  const qty = (v) => typeof v === 'string' && /^(?:0|[1-9][0-9]*)\.[0-9]{2}$/.test(v);
  if (value?.orderId !== orderId || value.version !== version
    || value.policy !== 'it_longer_life_six_calendar_months_v1' || value.timezone !== 'Asia/Kolkata'
    || !['ready', 'insufficient', 'not_applicable'].includes(value.state)
    || !/^[0-9a-f]{64}$/.test(value.token || '')
    || !/^\d{4}-\d{2}-\d{2}$/.test(value.businessDate || '') || !/^\d{4}-\d{2}-\d{2}$/.test(value.cutoffDate || '')
    || !Array.isArray(value.materials) || !Array.isArray(value.allocations)
    || !Array.isArray(value.warnings) || !Array.isArray(value.shortages)
    || value.materials.some((m) => !m.materialId || typeof m.name !== 'string' || !qty(m.quantityMl) || !qty(m.shortageMl) || !qty(m.fallbackMl))
    || value.allocations.some((a) => !value.materials.some((m) => m.materialId === a.materialId)
      || !a.lotId || !a.locationId || typeof a.locationName !== 'string' || !qty(a.quantityMl)
      || typeof a.fallback !== 'boolean' || !/^\d{4}-\d{2}-\d{2}$/.test(a.expiryDate || ''))
    || value.allocations.some((a) => a.inHouseDiluted != null && a.inHouseDiluted !== true)
    || value.warnings.some((w) => typeof w.message !== 'string' || typeof w.name !== 'string'
      || !value.materials.some((m) => m.materialId === w.materialId) || !qty(w.fallbackMl))
    || value.shortages.some((s) => typeof s.message !== 'string' || typeof s.name !== 'string'
      || !value.materials.some((m) => m.materialId === s.materialId) || !qty(s.quantityMl))
    || (value.state === 'ready' && value.shortages.length)
    || (value.state === 'not_applicable' && (value.materials.length || value.allocations.length || value.warnings.length || value.shortages.length))) {
    throw new Error('Unreadable batch review. Retry.');
  }
  return value;
}

export default function BatchAllocationReview({ order, request, disabled, onEvidence, onFailure, refreshKey, accountKey, renderActions }) {
  const [result, setResult] = useState(null), [error, setError] = useState('');
  const [loading, setLoading] = useState(true), [revision, setRevision] = useState(0);
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  useEffect(() => { onFailure?.(Boolean(error)); return () => onFailure?.(false); }, [error, onFailure]);
  const { date } = useAdminDateFormatters();
  useEffect(() => {
    const controller = new AbortController();
    const owner = getSession().user?.id, epoch = sessionEpoch();
    let active = true;
    const current = () => active && !controller.signal.aborted && owner
      && getSession().user?.id === owner && sessionEpoch() === epoch;
    const unsubscribe = subscribeSession(() => {
      if (getSession().user?.id !== owner || sessionEpoch() !== epoch) {
        active = false; controller.abort(); setResult(null); onEvidence(null);
        setLoading(false); setError('Session changed. Refresh the saved view.');
      }
    });
    setLoading(true); setResult(null); setError(''); onEvidence(null);
    fetchBatchReview(request, order.id, order.version, controller.signal)
      .then((value) => {
        if (!current()) return;
        setResult(value); onEvidence({ ...value, accountKey });
      })
      .catch((cause) => { if (current()) { setError(cause.message || 'Could not load batches. Retry.'); onEvidence(null); } })
      .finally(() => { if (current()) setLoading(false); });
    return () => { active = false; controller.abort(); unsubscribe(); };
  }, [order.id, order.version, request, revision, refreshKey, onEvidence, accountKey]);
  // The evidence owner stays mounted when the dialog closes. Visibility never
  // refreshes the request or clears the account/order/version-bound token.
  const action = <button type="button" className="admin-button admin-button--secondary" ref={trigger}
    aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>Review batches</button>;
  const status = <span className="imm-batch-review__status" role="status">{loading ? 'Loading…' : error ? 'Review unavailable'
      : result?.state === 'insufficient' ? 'Stock shortage'
        : result?.state === 'not_applicable' ? 'No material recipe'
          : result?.warnings.length ? 'Shorter-life stock' : 'Proposed batches ready'}</span>;
  const dialog = open && <ImmDialog title="Batch review" eyebrow={order.number} onClose={() => setOpen(false)}
      returnFocusRef={trigger} className="imm-batch-review__dialog">
    <div className="imm-batch-review__body" aria-busy={loading}>
    {loading && <p className="imm-batch-review__notice" role="status">Loading batches…</p>}
    {error && <p className="imm-batch-review__notice imm-batch-review__error" role="alert">Batch review unavailable: {error}</p>}
    {result && <>
      <p className="imm-batch-review__meta"><span>Business date · {date(result.businessDate)} (Kolkata)</span><span>Preferred expiry after {date(result.cutoffDate)}</span></p>
      {result.state === 'not_applicable' && <p className="imm-batch-review__notice" role="status">No saved material recipe. No inventory deduction.</p>}
      {result.finishedUses?.length > 0 && <div className="imm-batch-review__notice" role="status"><strong>Proposed returned bottles · no raw deduction</strong>
        {result.finishedUses.map((u) => <p key={u.unitId}>{u.suborderId} → {u.unitId} · cutoff {date(u.expiryDate)}</p>)}
        <p>Rechecked on approval; unavailable selections block.</p></div>}
      {result.warnings.length > 0 && <div className="imm-batch-review__notice imm-batch-review__warning" role="status">
        <strong>Shorter-life stock · nonblocking</strong>
        <ul>{result.warnings.map((warning) => <li key={warning.materialId}>{warning.name}: {warning.fallbackMl} ml fallback</li>)}</ul>
      </div>}
      {result.shortages.length > 0 && <div className="imm-batch-review__notice imm-batch-review__error" role="alert"><strong>Stock shortage · approval blocked</strong>
        <ul>{result.shortages.map((shortage) => <li key={shortage.materialId}>{shortage.name}: short {shortage.quantityMl} ml</li>)}</ul></div>}
      {result.materials.length > 0 && <BatchAllocations materials={result.materials} allocations={result.allocations} />}
    </>}
    </div>
    <div className="imm-batch-review__actions">
    <button type="button" className="admin-button admin-button--secondary" disabled={disabled || loading} onClick={() => {
      onEvidence(null); setResult(null); setLoading(true); setRevision((n) => n + 1);
    }}>{error ? 'Retry' : 'Refresh'}</button>
    <button type="button" className="admin-button admin-button--secondary" onClick={() => setOpen(false)}>Close</button>
    </div>
    </ImmDialog>;
  // Only the launch control joins the saved-order toolbar. Keep status and the
  // dialog outside it, with this same mounted component owning review evidence.
  return renderActions ? <>{status}{renderActions(action)}{dialog}</>
    : <section className="imm-batch-review imm-batch-review--compact" aria-label="Approval batch review">
      {action}{status}{dialog}
    </section>;
}
