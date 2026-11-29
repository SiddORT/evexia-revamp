import { useId, useState } from 'react';
import { formatCount, formatINR } from '../../../services/serverAdminDashboard.js';
import { cents } from '../../../services/serverMRSales.js';

const TYPE_COLORS = ['var(--admin-primary)', 'var(--admin-secondary)', 'var(--admin-highlight)', 'var(--admin-muted)'];

export function OrderTypeDonut({ byType }) {
  const total = byType.reduce((s, t) => s + t.orders, 0);
  const r = 52; const c = 2 * Math.PI * r;
  let offset = 0;
  const share = (n) => (total ? ((n / total) * 100).toFixed(1) : '0.0');
  return <div className="dash-donut">
    <svg viewBox="0 0 140 140" className="dash-donut__svg" role="img" aria-label={`Order type share of ${formatCount(total)} saved orders`}>
      <circle cx="70" cy="70" r={r} fill="none" stroke="var(--admin-border)" strokeWidth="18" />
      {total > 0 && byType.map((t, i) => {
        const len = (t.orders / total) * c;
        const el = <circle key={t.type} cx="70" cy="70" r={r} fill="none" stroke={TYPE_COLORS[i]} strokeWidth="18"
          strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 70 70)" />;
        offset += len; return el;
      })}
      <text x="70" y="68" textAnchor="middle" className="dash-donut__total">{formatCount(total)}</text>
      <text x="70" y="86" textAnchor="middle" className="dash-donut__caption">orders</text>
    </svg>
    <ul className="dash-legend" data-testid="list-order-type-legend">
      {byType.map((t, i) => <li key={t.type}>
        <i style={{ background: TYPE_COLORS[i] }} aria-hidden="true" />
        <span>{t.type}</span>
        <strong>{formatCount(t.orders)}</strong>
        <small>{share(t.orders)}%</small>
      </li>)}
    </ul>
  </div>;
}

export function MonthlyTrend({ monthly }) {
  const [view, setView] = useState('chart');
  const viewId = useId();
  const complete = monthly.every((m) => m.sales.complete);
  const max = monthly.reduce((v, m) => m.sales.complete && cents(m.sales.amount) > v ? cents(m.sales.amount) : v, 1n);
  const min = monthly.reduce((v, m) => m.sales.complete && cents(m.sales.amount) < v ? cents(m.sales.amount) : v, 0n);
  const span = max - min;
  const label = (m) => new Date(`${m.month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const shortLabel = (m) => new Date(`${m.month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  const decimal = (v) => `${v < 0n ? '-' : ''}${(v < 0n ? -v : v) / 100n}.${String((v < 0n ? -v : v) % 100n).padStart(2, '0')}`;
  const w = 480; const h = 190; const left = 76; const right = 16; const top = 16; const bottom = 32;
  const baseline = h - bottom; const plotHeight = baseline - top;
  const y = (value) => baseline - Number((value - min) * 1000000n / span) / 1000000 * plotHeight;
  const zero = y(0n);
  const step = (w - left - right) / Math.max(1, monthly.length - 1);
  // Convert only a bounded geometry ratio to Number, never monetary totals.
  const pts = complete ? monthly.map((m, i) => [left + i * step, y(cents(m.sales.amount))]) : [];
  const line = pts.map((p) => p.join(',')).join(' ');
  const area = `${left},${zero} ${line} ${w - right},${zero}`;
  return <div className="dash-trend">
    <div className="dash-trend__toggle" role="group" aria-label="Monthly sales view">
      <button type="button" aria-pressed={view === 'chart'} aria-controls={viewId}
        onClick={() => setView('chart')} data-testid="button-trend-chart">Chart</button>
      <button type="button" aria-pressed={view === 'table'} aria-controls={viewId}
        onClick={() => setView('table')} data-testid="button-trend-table">Table</button>
    </div>
    <div id={viewId} className={`dash-trend__view dash-trend__view--${view}`} role="region"
      aria-label={`Monthly sales ${view}`} tabIndex={view === 'table' ? 0 : undefined}>
    {view === 'chart' ? (complete ? <svg viewBox={`0 0 ${w} ${h}`} className="dash-trend__svg" aria-hidden="true">
      {[0, 0.5, 1].map((f) => <g key={f}>
        <line x1={left} x2={w - right} y1={baseline - f * plotHeight} y2={baseline - f * plotHeight} className="dash-trend__grid" />
        <text x={left - 8} y={baseline - f * plotHeight + 3} textAnchor="end" className="dash-trend__label">{formatINR(decimal(min + span * BigInt(f * 2) / 2n))}</text>
      </g>)}
      <polygon points={area} className="dash-trend__area" />
      <line x1={left} x2={w - right} y1={zero} y2={zero} className="dash-trend__grid" />
      <polyline points={line} className="dash-trend__line" />
      {pts.map(([x, y], i) => <circle key={monthly[i].month} cx={x} cy={y} r="3" className="dash-trend__dot"><title>{label(monthly[i])}: {formatINR(monthly[i].sales.amount)}</title></circle>)}
      {monthly.map((m, i) => (monthly.length <= 12 || i % 6 === 0 || i === monthly.length - 1) && <text key={m.month} x={left + i * step} y={h - 9} textAnchor="middle" className="dash-trend__label">{shortLabel(m)}</text>)}
    </svg> : <p className="dash-panel__empty">The complete trend is unavailable. No missing month is plotted as zero. Available monthly amounts remain in Table view.</p>) :
      <table className="dash-mini-table"><caption className="dash-sr">Monthly configured Total Sales</caption>
        <thead><tr><th scope="col">Month</th><th scope="col">Configured Total Sales</th></tr></thead>
        <tbody>{monthly.map((m) => <tr key={m.month}><th scope="row">{label(m)}</th><td>{m.sales.complete ? formatINR(m.sales.amount) : 'Unavailable'}</td></tr>)}</tbody>
      </table>}
    </div>
  </div>;
}
