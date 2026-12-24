import { useEffect, useMemo, useState } from 'react';
import { getSession } from '../../auth/adminSession.js';
import { loadGSTReference } from '../../services/serverGSTSettings.js';
import { money } from '../../services/serverImmunotherapy.js';
import { displayQuantity } from '../../services/quantities.js';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';
import InfoDisclosure from '../admin/InfoDisclosure.jsx';
import { projectOrder } from './immunotherapyOrderDisplay.js';
import useOrderMaterialStock from './useOrderMaterialStock.js';
import AvailableStock from './AvailableStock.jsx';
import { ShortageBadge } from './StockShortage.jsx';

const qty = (value) => {
  if (value === null) return <span className="imm-na">Not recorded</span>;
  try { return `${displayQuantity(value)} ml`; } catch { return <span className="imm-na">Unavailable</span>; }
};
const unknown = (gst) => gst.state === 'loading' ? 'Loading GST' : 'GST unavailable';

// Display-only current GST, guarded by signed-in owner and saved order id/version.
function useCurrentGST(order) {
  const owner = getSession().user?.id || null;
  const [revision, setRevision] = useState(0);
  const key = owner ? `${owner}|${order.id}|${order.version ?? ''}|${revision}` : null;
  const [state, setState] = useState({ key: null, state: 'loading' });
  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    loadGSTReference(controller.signal).then((data) => {
      if (controller.signal.aborted || getSession().user?.id !== owner) return;
      const rate = data?.current?.rate;
      setState(data.configured && !data.requires_confirmation && typeof rate === 'string'
        ? { key, state: 'ready', rate, from: data.current.applicable_from }
        : { key, state: 'unconfirmed' });
    }).catch(() => { if (!controller.signal.aborted) setState({ key, state: 'error' }); });
    return () => controller.abort();
  }, [key, owner]);
  const current = !key ? { state: 'error' } : state.key === key ? state : { state: 'loading' };
  return { ...current, retry: () => setRevision((n) => n + 1) };
}

function Rate({ rate }) {
  if (rate.kind === 'amount') return <span className="imm-num">{money(rate.minor)}</span>;
  return <span className={rate.kind === 'missing' ? 'imm-na' : 'imm-muted'}>{rate.label}</span>;
}

export function SavedSubordersView({ order, gst, stock, shortages }) {
  const view = useMemo(() => projectOrder(order, gst), [order, gst]);
  const taxCell = (minor, fallback = 'Awaiting pricing') => gst.state !== 'ready' ? <span className="imm-na">{unknown(gst)}</span>
    : minor === null ? <span className="imm-na">{fallback}</span> : <span className="imm-num">{money(minor)}</span>;
  const gstLabel = gst.state === 'ready' ? `GST ${gst.rate}%` : 'GST';
  return <>
    <section className="admin-panel kits-panel imm-subs" aria-labelledby="imm-s-subs">
      <div className="imm-subs__head">
        <h2 id="imm-s-subs">Suborders <span className="imm-count">{view.groups.length}</span></h2>
        <div className="imm-gst-tag" data-testid="text-imm-gst">
          {gst.state === 'ready' ? `Current GST ${gst.rate}%` : gst.state === 'loading' ? 'Loading current GST' : 'Current GST unavailable'}
          <InfoDisclosure id="imm-gst-note" title="Current GST, display only" testId="button-imm-gst-info"
            text="Tax uses today's GST setting for reference only. Saved MRP is unchanged; this is not an invoice or a repricing." />
          {['error', 'unconfirmed'].includes(gst.state) && <button type="button"
            className="admin-button admin-button--secondary" onClick={gst.retry}>Retry GST</button>}
        </div>
      </div>
      <div className="imm-stock-toolbar">
        <div className="imm-muted">Current usable stock
          <InfoDisclosure id="imm-stock-note" title="Available stock" testId="button-imm-stock-info"
            text="Usable stock across locations, including Unallocated. Excludes expired stock, unknown-expiry stock and reserves. Stock is not reserved here; approval rechecks allocated usable stock." />
        </div>
        {stock?.refresh && <button type="button" className="admin-button admin-button--secondary"
          onClick={stock.refresh} disabled={stock.state === 'loading'}>{stock.state === 'loading' ? 'Loading stock…' : 'Refresh stock'}</button>}
      </div>
      {stock?.state === 'error' && <p className="kits-boundary" role="status">Current stock could not be loaded. Retry with Refresh stock.</p>}
      {stock?.dilutions?.length > 0 && <div className="imm-dilution-stock" aria-label="Dilution quantities">
        <h3>Dilution</h3>
        {stock.dilutions.map((material) => <div key={material.id || 'unrecorded'} className={shortages?.[material.id] ? 'imm-short-row' : undefined}>
          <strong>{material.name}<ShortageBadge shortMl={shortages?.[material.id]} /></strong>
          <span>Required: {qty(material.required)}</span>
          <span>Available: <AvailableStock stock={stock} materialId={material.id} /></span>
        </div>)}
      </div>}
      {view.groups.length ? view.groups.map((g) => <article key={`${g.id}-${g.originalIndex}`} className="imm-sub" data-testid={`card-imm-suborder-${g.originalIndex}`}>
        <header className="imm-sub__head">
          <div><h3>{g.label}</h3>
            {(g.category || g.combination) && <p className="imm-muted">{[g.category, g.combination].filter(Boolean).join(' · ')}</p>}</div>
          <dl className="imm-sub__money">
            <div><dt>MRP</dt><dd>{g.base === null ? <span className="imm-na">Awaiting pricing</span> : <span className="imm-num">{money(g.base)}</span>}</dd></div>
            <div><dt>{gstLabel}</dt><dd>{taxCell(g.tax)}</dd></div>
            <div className="imm-sub__total"><dt>Total</dt><dd>{taxCell(g.total)}</dd></div>
          </dl>
        </header>
        {g.rows.length ? <div className="imm-table-wrap" role="region" tabIndex={0}
          aria-label={`Allergens in ${g.label}`}><table className="imm-table">
          <thead><tr><th scope="col">Allergen</th><th scope="col" className="r">Result (mm)</th><th scope="col" className="r">Rate</th><th scope="col" className="r">Extract</th><th scope="col" className="r">Dilution</th><th scope="col" className="r">Available</th></tr></thead>
          <tbody>{g.rows.map((row) => <tr key={`${row.item.allergenId}-${row.originalIndex}`} className={shortages?.[row.item.allergenId] ? 'imm-short-row' : undefined}>
            <td data-label="Allergen"><strong>{row.item.allergen?.name || 'Not recorded'}</strong><ShortageBadge shortMl={shortages?.[row.item.allergenId]} />
              {(formatAllergenConcentration(row.item.allergen?.concentration) || (g.rows.length && row.item.suborderId && row.item.suborderId !== g.id)) && <span className="imm-muted imm-sub-line">
                {[formatAllergenConcentration(row.item.allergen?.concentration), row.item.suborderId && row.item.suborderId !== g.id ? row.item.suborderId : null].filter(Boolean).join(' · ')}</span>}</td>
            <td data-label="Result (mm)" className="r imm-num">{row.item.result ?? <span className="imm-na">Not recorded</span>}</td>
            <td data-label="Rate" className="r"><Rate rate={row.rate} /></td>
            <td data-label="Extract" className="r">{qty(row.extract)}</td>
            <td data-label="Dilution" className="r">{qty(row.dilution)}</td>
             <td data-label="Available" className="r"><AvailableStock stock={stock} materialId={row.item.allergenId} /></td>
          </tr>)}</tbody>
        </table></div> : <p className="kits-unavailable">No saved allergen details recorded.</p>}
        {g.groupDilution !== null && <p className="imm-muted imm-sub__note">Dilution total: {qty(g.groupDilution)}</p>}
      </article>) : <p className="kits-unavailable">Historical bottle composition not recorded.</p>}
    </section>
    <section className="admin-panel kits-panel imm-totals" aria-labelledby="imm-s-totals">
      <h2 id="imm-s-totals">Order total</h2>
      <dl>
        <div><dt>MRP (saved)</dt><dd className="imm-num" data-testid="text-imm-order-mrp">{view.groups.length ? money(view.authoritative) : 'Awaiting pricing'}</dd></div>
        <div><dt>{gst.state === 'ready' ? `Current GST ${gst.rate}%` : 'Current GST'}</dt><dd data-testid="text-imm-order-gst">{taxCell(view.taxSum, view.mismatch ? 'Withheld' : undefined)}</dd></div>
        <div className="imm-totals__grand"><dt>Grand total</dt><dd data-testid="text-imm-order-total">{taxCell(view.grandTotal, view.mismatch ? 'Withheld' : undefined)}</dd></div>
      </dl>
      {view.mismatch && <p className="kits-boundary">Suborder MRPs do not match the saved order total. Tax-inclusive total withheld; review pricing.</p>}
      {!view.allPriced && view.groups.length > 0 && <p className="kits-hint">Some suborders are awaiting pricing. Missing prices are not zero.</p>}
    </section>
  </>;
}

export default function AdminSavedSuborders({ order, shortages }) {
  const gst = useCurrentGST(order);
  const stock = useOrderMaterialStock(order);
  return <SavedSubordersView order={order} gst={gst} stock={stock} shortages={shortages} />;
}
