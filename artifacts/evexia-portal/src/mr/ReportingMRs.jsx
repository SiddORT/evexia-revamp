import { useState } from 'react';
import { salesMoney } from '../services/serverMRSales.js';
import { REPORT_LIMIT } from '../services/serverMRDirectReports.js';
import { signedFill } from './SalesAchievement.jsx';
import { useReportingMRs } from './useReportingMRs.js';

const STATE = { missing: 'No saved target', inactive: 'Target inactive', deleted: 'Target deleted' };
const over100 = (p) => p != null && BigInt(p.replace('.', '')) > 10000n;

function status(a) {
  if (!a.complete) return `${STATE[a.targetState] ? `${STATE[a.targetState]} · ` : a.target === '0.00' ? 'Zero target · ' : ''}Incomplete · ${a.unavailableOrders} unavailable contribution(s)`;
  if (STATE[a.targetState]) return STATE[a.targetState];
  if (a.target === '0.00') return 'Zero target · % unavailable';
  return a.remaining === '0.00' ? 'Target met' : `Remaining ${salesMoney(a.remaining)}`;
}

function Row({ r }) {
  const a = r.achievement;
  const p = a.percentage;
  const id = `mrr-${r.mrId}`;
  return <li className="mrr-row" data-testid={`row-report-${r.mrId}`}>
    <div className="mrr-who"><strong id={id} data-testid={`text-report-name-${r.mrId}`}>{r.name}</strong>
      <small data-testid={`text-report-account-${r.mrId}`}>{r.accountId}</small>
      {r.status === 'inactive' && <span className="mrw-pill">Inactive</span>}</div>
    <dl className="mrr-dl">
      <div><dt>Sales</dt><dd>{r.sales.complete ? salesMoney(r.sales.amount) : 'Unavailable'}{!r.sales.complete && <small>Incomplete saved evidence</small>}</dd></div>
      <div><dt>{a.complete ? 'Achievement' : 'Achievement (known, incomplete)'}</dt><dd>{salesMoney(a.knownSales)}</dd></div>
      <div><dt>{a.directReportCount > 0 ? 'Combined target' : 'Target'}</dt><dd>{a.target == null ? '—' : salesMoney(a.target)}{a.directReportCount > 0 && <small data-testid={`text-report-target-breakdown-${r.mrId}`}>Own {salesMoney(a.ownTarget)} + {a.directReportCount} reporting {a.directReportCount === 1 ? 'MR' : 'MRs'} {salesMoney(a.directReportTarget)}</small>}</dd></div>
      <div><dt>Achieved</dt><dd data-testid={`text-report-percent-${r.mrId}`}>{p == null ? 'Unavailable' : `${p}%`}</dd></div>
    </dl>
    {p == null ? <div className="mrd-meter mrd-meter--off" aria-hidden="true" /> :
      <div className="mrd-meter" role="progressbar" aria-labelledby={id} aria-valuemin={0} aria-valuemax={100} aria-valuenow={signedFill(p)}
        aria-valuetext={`${p} percent of target${over100(p) ? ', over target' : ''}`}><i style={{ transform: `scaleX(${signedFill(p) / 100})` }} /></div>}
    <p className={`mrr-state${a.complete && a.targetState === 'active' && a.target !== '0.00' ? '' : ' mrr-state--warn'}`} data-testid={`status-report-${r.mrId}`}>{status(a)}</p>
  </li>;
}

export default function ReportingMRs({ year, period, refreshKey, active, periodLabel }) {
  const [page, setPage] = useState({ key: '', offset: 0 });
  const probe = useReportingMRs({ enabled: false });
  const pageKey = JSON.stringify([year, period, probe.scope]);
  const offset = page.key === pageKey ? page.offset : 0;
  const go = (o) => setPage({ key: pageKey, offset: Math.max(0, o) });
  const r = useReportingMRs({ year, period, offset, refreshKey, enabled: active });
  const d = r.data;
  return <section className="mrw-card mrd-panel" aria-labelledby="mrr-h" data-testid="panel-reporting-mrs">
    <header className="mrd-panel__head"><div><h2 id="mrr-h">Reporting MRs</h2><small>{periodLabel}</small></div></header>
    <ul className="mrd-ach__notes mrr-defs">
      <li>Sales: all four types, net of active credits. Total Sales uses IT saved taxable amounts, KIT order-date Parking, Lupin saved final totals, and SPT payment-date verified allocations less issue-date credits. IT needs an Admin-confirmed saved financial breakdown; missing legacy evidence stays unavailable.</li>
      <li>Achievement: approved portal + quarterly history net · free KIT excluded</li>
    </ul>
    {r.error ? <div className="mrd-error" role="alert"><strong>Reporting MRs unavailable.</strong><span>{r.error}</span>
      <button type="button" className="admin-button" onClick={r.refresh} data-testid="button-reports-retry">Retry</button></div>
      : !d ? <div className="mrd-skel" role="status" aria-label="Loading reporting MRs">{[0, 1, 2].map((i) => <span key={i} className="mrd-skel__card" />)}</div>
      : d.total === 0 ? <p className="mrr-state" data-testid="status-reports-empty">No reporting MRs saved.</p>
      : <>
        <ul className="mrr-list" aria-label="Reporting MRs">{d.items.map((x) => <Row key={x.mrId} r={x} />)}</ul>
        {!d.items.length && <p className="mrr-state" role="status">Reporting links changed. Go to the previous page or refresh.</p>}
        {(d.total > REPORT_LIMIT || offset > 0) && <div className="mrd-restrictions__pages">
          <button type="button" className="admin-button admin-button--secondary" disabled={offset === 0} onClick={() => go(offset - REPORT_LIMIT)} data-testid="button-reports-prev">Previous</button>
          <span data-testid="text-reports-range">{d.items.length ? `${offset + 1}–${offset + d.items.length}` : '0'} of {d.total} MRs</span>
          <button type="button" className="admin-button admin-button--secondary" disabled={offset + REPORT_LIMIT >= d.total} onClick={() => go(offset + REPORT_LIMIT)} data-testid="button-reports-next">Next</button>
        </div>}
      </>}
  </section>;
}
