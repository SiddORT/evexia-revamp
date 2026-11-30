import { useEffect, useState } from 'react';
import { getSession, sessionEpoch, subscribeSession } from '../../auth/adminSession.js';
import { useAdminDateFormatters } from '../admin/adminPreferences.js';
import './batchAllocationReview.css';

export function BatchAllocations({ materials, allocations, actual = false }) {
  const { date } = useAdminDateFormatters();
  return <div className="imm-batch-review__scroll" role="region" aria-label={actual ? 'Actual consumed batches' : 'Proposed supplying batches'} tabIndex={0}>
    <table className="imm-batch-review__table">
      <caption>{actual ? 'Saved actual consumption — not a new allocation' : 'Preapproval projection — no stock reserved or deducted'}</caption>
      <thead><tr>{['Allergen / material', 'Required (ml)', 'Batch', 'Expiry', 'Storage location', actual ? 'Consumed (ml)' : 'Proposed (ml)', 'Preference'].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{materials.map((material) => {
        const supplying = allocations.filter((allocation) => allocation.materialId === material.materialId);
        return supplying.length ? supplying.map((allocation, index) => <tr key={`${material.materialId}-${index}`}>
          <th scope="row">{material.name}</th><td>{material.quantityMl}</td>
          <td>{allocation.batchNo || 'Not recorded'}</td><td>{allocation.expiryDate ? date(allocation.expiryDate) : 'Not recorded'}</td>
          <td>{allocation.locationName || 'Not recorded'}</td><td>{allocation.quantityMl}</td>
          <td>{allocation.fallback === true ? 'Shorter-life fallback' : allocation.fallback === false ? 'Beyond six months' : 'Historical — not recorded'}</td>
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
  return <section className="imm-batch-review" aria-label="Saved actual batch consumption">
    <h3>Actual batches consumed on approval</h3>
    <p>Immutable saved consumption, not today’s proposal. Returns do not automatically restock materials.</p>
    {preference ? <p>Asia/Kolkata approval business date: {date(preference.businessDate)}. Preferred expiry strictly after {date(preference.cutoffDate)}.</p>
      : <p>Historical consumption: six-month preference evidence was not recorded.</p>}
    {preference?.warnings?.map((warning, index) => <p key={index}>{warning.message}</p>)}
    {consumption.finishedUses?.map((u) => <p key={u.unitId}>Committed finished product use: {u.unitId} → {u.suborderId}. No raw ingredients were deducted for this suborder.</p>)}
    <BatchAllocations actual materials={consumption.materials || []} allocations={consumption.allocations || []} />
  </section>;
}

export default function BatchAllocationReview({ order, request, disabled, onEvidence, refreshKey, accountKey }) {
  const [result, setResult] = useState(null), [error, setError] = useState('');
  const [loading, setLoading] = useState(true), [revision, setRevision] = useState(0);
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
        setLoading(false); setError('The signed-in session changed. Refresh the saved view before reviewing batches.');
      }
    });
    setLoading(true); setResult(null); setError(''); onEvidence(null);
    request(`/${order.id}/batch-review`, { params: { expected_version: order.version }, signal: controller.signal })
      .then((value) => {
        if (!current()) return;
        const qty = (v) => typeof v === 'string' && /^(?:0|[1-9][0-9]*)\.[0-9]{2}$/.test(v);
        if (value?.orderId !== order.id || value.version !== order.version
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
          || value.warnings.some((w) => typeof w.message !== 'string')
          || value.shortages.some((s) => typeof s.message !== 'string')
          || (value.state === 'ready' && value.shortages.length)
          || (value.state === 'not_applicable' && (value.materials.length || value.allocations.length || value.warnings.length || value.shortages.length))) {
          throw new Error('Batch review returned unreadable evidence. Retry; no availability has been inferred.');
        }
        setResult(value); onEvidence({ ...value, accountKey });
      })
      .catch((cause) => { if (current()) { setError(cause.message || 'Batch review could not be read. Retry explicitly.'); onEvidence(null); } })
      .finally(() => { if (current()) setLoading(false); });
    return () => { active = false; controller.abort(); unsubscribe(); };
  }, [order.id, order.version, request, revision, refreshKey, onEvidence, accountKey]);
  return <section className="imm-batch-review" aria-label="Approval batch review" aria-busy={loading}>
    <h3>Supplying batches</h3>
    {loading && <p role="status">Loading saved requirements and current eligible batches…</p>}
    {error && <p role="alert">Batch review unavailable: {error}</p>}
    {result && <>
      <p>Business date: {date(result.businessDate)}. Preferred expiry strictly after {date(result.cutoffDate)}.</p>
      <p role="status">{result.message}</p>
      {result.finishedUses?.length > 0 && <div role="status"><strong>Proposed returned-bottle reuse — not yet consumed</strong>
        {result.finishedUses.map((u) => <p key={u.unitId}>{u.suborderId} → bottle {u.unitId}, expiry cutoff {date(u.expiryDate)}. No new raw materials, including Dilution, are required for this portion.</p>)}
        <p>Availability, formulation and Kolkata cutoff are checked again atomically on approval. An unavailable selection blocks approval.</p></div>}
      {result.warnings.length > 0 && <div className="imm-batch-review__warning" role="status">
        <strong>Shorter-life stock warning — approval remains allowed if total usable stock is sufficient.</strong>
        <ul>{result.warnings.map((warning) => <li key={warning.materialId}>{warning.message}</li>)}</ul>
      </div>}
      {result.shortages.length > 0 && <div role="alert"><strong>Approval blocked by total usable-stock shortage, not the six-month preference.</strong>
        <ul>{result.shortages.map((shortage) => <li key={shortage.materialId}>{shortage.message}</li>)}</ul></div>}
      {result.materials.length > 0 && <BatchAllocations materials={result.materials} allocations={result.allocations} />}
    </>}
    <button type="button" className="admin-button admin-button--secondary" disabled={disabled || loading} onClick={() => {
      onEvidence(null); setResult(null); setRevision((n) => n + 1);
    }}>{error ? 'Retry batch review' : 'Refresh batch review'}</button>
  </section>;
}
