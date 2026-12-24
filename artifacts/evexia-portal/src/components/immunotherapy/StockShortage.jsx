import { useEffect, useState } from 'react';
import { request } from '../../services/serverImmunotherapy.js';
import './stockShortage.css';

// List hint only. Batch review and server approval remain the authority.
export function useOrderShortages(orders, enabled) {
  const [checks, setChecks] = useState({});
  useEffect(() => {
    const awaiting = enabled ? orders.filter((o) => o.decisionEligibility?.canReject) : [];
    if (!awaiting.length) { setChecks({}); return undefined; }
    const controller = new AbortController();
    // Keep a previous answer only while rechecking the same saved version.
    setChecks((previous) => Object.fromEntries(awaiting.map((o) => [o.id,
      previous[o.id]?.version === o.version ? previous[o.id] : { version: o.version, state: 'checking' }])));
    const settle = (found) => setChecks(Object.fromEntries(awaiting.map((o) => {
      const check = found.find((c) => c.orderId === o.id && c.version === o.version);
      return [o.id, check || { version: o.version, state: 'unavailable' }];
    })));
    request('/stock-shortages', { params: { ids: awaiting.map((o) => o.id) }, signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) settle(data.checks); })
      .catch(() => { if (!controller.signal.aborted) settle([]); });
    return () => controller.abort();
  }, [orders, enabled]);
  return checks;
}

export function ShortageMarker({ check }) {
  if (check?.state === 'checking') return <span className="imm-cell-sub" role="status">Checking stock…</span>;
  if (check?.state === 'unavailable') return <span className="imm-cell-sub imm-short-unknown">Stock check unavailable</span>;
  if (check?.state !== 'insufficient') return null;
  return <details className="imm-short-marker">
    <summary>Out of stock</summary>
    <ul>{check.shortages.map((s) => <li key={s.materialId}>{s.name}</li>)}</ul>
  </details>;
}

export function ShortageBadge({ shortMl }) {
  return shortMl ? <span className="imm-short-badge">Out of stock · short {shortMl} ml</span> : null;
}
