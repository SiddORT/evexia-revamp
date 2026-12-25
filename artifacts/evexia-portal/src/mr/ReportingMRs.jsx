import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import InfoDisclosure from '../components/admin/InfoDisclosure.jsx';
import { salesMoney } from '../services/serverMRSales.js';
import { REPORT_LIMIT, REPORT_ORDER_LIMIT } from '../services/serverMRDirectReports.js';
import { useDate } from './common.jsx';
import { KIND_LABELS } from './DashboardCountCard.jsx';
import { signedFill } from './SalesAchievement.jsx';
import { useReportingMROrders, useReportingMRs } from './useReportingMRs.js';

const HELP = 'Sales and Gross: order values after active credit notes. Actual: verified payments (Lupin: order total), after credits. '
  + 'Due: not yet verified as paid; not used for Lupin. SPT sales count verified payments. '
  + 'Achievement: approved orders plus quarterly history, without Free KITs. '
  + 'An MR card’s target includes their own reporting MRs; team Target adds only each MR’s own target.';
const NO_TARGET = { missing: 'No target', inactive: 'Target inactive', deleted: 'Target deleted' };
const COLUMNS = [['totalSales', 'Sales'], ['grossSales', 'Gross'], ['actualSales', 'Actual'], ['dueAmount', 'Due']];
const over100 = (p) => p != null && BigInt(p.replace('.', '')) > 10000n;
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const awaitingText = (n) => `${many(n, 'order')} awaiting price details`;

function reason({ awaitingPrice, needsReview }) {
  const parts = [];
  if (awaitingPrice) parts.push(awaitingText(awaitingPrice));
  if (needsReview || !awaitingPrice) parts.push('saved records need review');
  return parts.join('; ');
}

function status(row) {
  const a = row.achievement;
  const target = NO_TARGET[a.targetState] || (a.target === '0.00' ? 'Zero target' : null);
  if (!a.complete) {
    const why = reason({ awaitingPrice: row.needsReview ? 0 : a.unavailableOrders, needsReview: row.needsReview });
    return { tone: 'warn', text: [target, `Incomplete: ${why}`].filter(Boolean).join(' · ') };
  }
  if (target) return { tone: 'muted', text: target };
  return a.remaining === '0.00' ? { tone: 'ok', text: 'Target met' } : { tone: 'muted', text: `Remaining ${salesMoney(a.remaining)}` };
}

// Background refreshes replace content with a short loader; hold the space so the page does not jump.
function useKeptHeight(store, key, ready) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    if (!ready || !node) return undefined;
    const observer = new ResizeObserver(() => { if (node.isConnected) store.set(key, node.offsetHeight); });
    observer.observe(node);
    return () => observer.disconnect();
  }, [store, key, ready]);
  return { ref, style: ready || !store.get(key) ? undefined : { minHeight: store.get(key) } };
}

function Meter({ percentage, labelledBy }) {
  if (percentage == null) return <div className="mrd-meter mrd-meter--off" aria-hidden="true" />;
  return <div className="mrd-meter" role="progressbar" aria-labelledby={labelledBy} aria-valuemin={0} aria-valuemax={100}
    aria-valuenow={signedFill(percentage)} aria-valuetext={`${percentage} percent of target${over100(percentage) ? ', over target' : ''}`}>
    <i style={{ transform: `scaleX(${signedFill(percentage) / 100})` }} /></div>;
}

function Amount({ metric }) {
  return metric.complete ? salesMoney(metric.amount) : <span className="mrr-na">Unavailable</span>;
}

function TypeTable({ row }) {
  const orders = row.types.reduce((sum, type) => sum + type.orders, 0);
  const cells = (totals, kind) => COLUMNS.map(([field, label]) => <td key={field} data-label={label} role="cell">
    {field === 'dueAmount' && kind === 'Lupin'
      ? <span className="mrr-muted"><span aria-hidden="true">N/A</span><span className="sr-only">Not applicable</span></span>
      : <Amount metric={totals[field]} />}</td>);
  return <table className="mrr-table" role="table" aria-label={`${row.name}: figures by order type`} data-testid={`table-report-types-${row.mrId}`}>
    <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Order type</th><th scope="col" role="columnheader">Orders</th>
      {COLUMNS.map(([field, label]) => <th key={field} scope="col" role="columnheader">{label}</th>)}</tr></thead>
    <tbody role="rowgroup">
      {row.types.map((type) => <tr key={type.kind} role="row" data-testid={`row-report-type-${row.mrId}-${type.kind}`}>
        <th scope="row" role="rowheader">{KIND_LABELS[type.kind]}</th>
        <td data-label="Orders" role="cell">{type.orders}</td>{cells(type.totals, type.kind)}</tr>)}
      <tr className="mrr-table__total" role="row"><th scope="row" role="rowheader">Total</th>
        <td data-label="Orders" role="cell">{orders}</td>{cells(row.totals)}</tr>
    </tbody>
  </table>;
}

function Breakdown({ row }) {
  const a = row.achievement;
  const history = row.quarters.some((q) => q.hasHistory);
  return <>
    <dl className="mrr-parts">
      <div><dt>Own target</dt><dd>{a.ownTarget == null ? '—' : salesMoney(a.ownTarget)}</dd></div>
      <div><dt>{a.directReportCount ? `${many(a.directReportCount, 'reporting MR')} target` : 'Reporting MR target'}</dt>
        <dd data-testid={`text-report-target-breakdown-${row.mrId}`}>{a.directReportTarget == null ? '—' : salesMoney(a.directReportTarget)}</dd></div>
      <div><dt>Remaining</dt><dd>{a.remaining == null ? (a.complete ? '—' : 'Unavailable') : salesMoney(a.remaining)}</dd></div>
    </dl>
    <table className="mrr-table" role="table" aria-label={`${row.name}: quarterly targets`}>
      <thead role="rowgroup"><tr role="row">{['Quarter', 'Target', 'Achievement', 'Achieved', ...(history ? ['History sales', 'History returns'] : [])]
        .map((label) => <th key={label} scope="col" role="columnheader">{label}</th>)}</tr></thead>
      <tbody role="rowgroup">{row.quarters.map((q) => <tr key={q.period} role="row">
        <th scope="row" role="rowheader">{q.period}</th>
        <td data-label="Target" role="cell">{q.target == null ? '—' : salesMoney(q.target)}</td>
        <td data-label="Achievement" role="cell">{salesMoney(q.knownSales)}{!q.complete && <small className="mrr-na">Incomplete</small>}</td>
        <td data-label="Achieved" role="cell">{q.percentage == null ? '—' : `${q.percentage}%`}</td>
        {history && <><td data-label="History sales" role="cell">{salesMoney(q.historicalSales)}</td>
          <td data-label="History returns" role="cell">{salesMoney(q.historicalReturns)}</td></>}
      </tr>)}</tbody>
    </table>
  </>;
}

function Pages({ offset, limit, shown, total, noun, go, testId }) {
  if (total <= limit && offset === 0) return null;
  return <div className="mrd-restrictions__pages">
    <button type="button" className="admin-button admin-button--secondary" disabled={offset === 0} onClick={() => go(Math.max(0, offset - limit))} data-testid={`button-${testId}-prev`}>Previous</button>
    <span data-testid={`text-${testId}-range`}>{shown ? `${offset + 1}–${offset + shown}` : '0'} of {total} {noun}</span>
    <button type="button" className="admin-button admin-button--secondary" disabled={offset + limit >= total} onClick={() => go(offset + limit)} data-testid={`button-${testId}-next`}>Next</button>
  </div>;
}

function Orders({ row, year, period, refreshKey, offset, go, heights }) {
  const date = useDate();
  const r = useReportingMROrders({ reportMrId: row.mrId, year, period, offset, refreshKey });
  const d = r.data;
  const kept = useKeptHeight(heights, `orders:${row.mrId}`, Boolean(d));
  return <div {...kept} className="mrr-orders">
    {r.error ? <div className="mrd-error" role="alert"><span>{r.error}</span>
      <button type="button" className="admin-button" onClick={r.refresh}>Retry</button></div>
      : !d ? <p className="mrr-state" role="status">Loading orders…</p>
      : d.total === 0 ? <p className="mrr-state">No orders in this period.</p>
      : <>
        {d.items.length > 0 && <table className="mrr-table mrr-table--orders" role="table" aria-label={`${row.name}: orders`} data-testid={`table-report-orders-${row.mrId}`}>
          <thead role="rowgroup"><tr role="row">{['Order', 'Type', 'Date', 'Status'].map((label) => <th key={label} scope="col" role="columnheader">{label}</th>)}</tr></thead>
          <tbody role="rowgroup">{d.items.map((o) => <tr key={`${o.kind}:${o.number}`} role="row">
            <th scope="row" role="rowheader">{o.number}</th>
            <td data-label="Type" role="cell">{KIND_LABELS[o.kind]}{o.freeKit && <span className="mrw-pill mrw-pill--ok">Free KIT</span>}</td>
            <td data-label="Date" role="cell">{date(o.date)}</td>
            <td data-label="Status" role="cell">{o.status}</td>
          </tr>)}</tbody>
        </table>}
        <Pages offset={offset} limit={REPORT_ORDER_LIMIT} shown={d.items.length} total={d.total} noun="orders" go={go} testId={`report-orders-${row.mrId}`} />
      </>}
  </div>;
}

function Disclosure({ id, label, open, toggle, children }) {
  return <div className="mrr-more">
    <button type="button" className="mrr-more__button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={toggle} data-testid={`button-${id}`}>
      <ChevronDown size={16} aria-hidden="true" />{label}</button>
    {open && <div id={id} className="mrr-more__body">{children}</div>}
  </div>;
}

function Card({ row, year, period, refreshKey, view, update, heights }) {
  const a = row.achievement;
  const id = `mrr-${row.mrId}`;
  const note = status(row);
  const problems = row.types.filter((type) => type.awaitingPrice || type.needsReview);
  const orders = row.types.reduce((sum, type) => sum + type.orders, 0);
  return <li className="mrr-card" data-testid={`row-report-${row.mrId}`}>
    <div className="mrr-card__head">
      <div className="mrr-who"><h3 id={id} data-testid={`text-report-name-${row.mrId}`}>{row.name}</h3>
        <small data-testid={`text-report-account-${row.mrId}`}>{row.accountId}</small>
        {row.status === 'inactive' && <span className="mrw-pill">Inactive</span>}</div>
      <strong className="mrr-percent" data-testid={`text-report-percent-${row.mrId}`}>{a.percentage == null ? '—' : `${a.percentage}%`}</strong>
    </div>
    <Meter percentage={a.percentage} labelledBy={id} />
    <div className="mrr-progress">
      <p>Achievement <strong>{salesMoney(a.knownSales)}</strong>{a.target != null && <> of <strong>{salesMoney(a.target)}</strong> target</>}</p>
      <p className={`mrr-state mrr-state--${note.tone}`} data-testid={`status-report-${row.mrId}`}>{note.text}</p>
    </div>
    <TypeTable row={row} />
    {problems.length > 0 && <ul className="mrr-reasons">{problems.map((type) => <li key={type.kind}>{KIND_LABELS[type.kind]}: {reason(type)}</li>)}</ul>}
    <Disclosure id={`report-target-${row.mrId}`} label="Target and quarters" open={view.target}
      toggle={() => update({ target: !view.target })}><Breakdown row={row} /></Disclosure>
    <Disclosure id={`report-orders-${row.mrId}`} label={`Orders (${orders})`} open={view.orders}
      toggle={() => update({ orders: !view.orders, offset: 0 })}>
      <Orders row={row} year={year} period={period} refreshKey={refreshKey} offset={view.offset || 0}
        go={(offset) => update({ offset })} heights={heights} />
    </Disclosure>
  </li>;
}

function Team({ team, total }) {
  return <dl className="mrr-team" aria-label={`Team of ${many(total, 'MR')}`} data-testid="summary-reporting-team">
    <div><dt>Team Sales</dt><dd data-testid="text-team-sales"><Amount metric={team.sales} />
      {!team.sales.complete && <small className="mrr-na">{reason(team)}</small>}</dd></div>
    <div><dt>Team Achievement</dt><dd data-testid="text-team-achievement">
      {team.achievement == null ? <span className="mrr-na">Unavailable</span> : salesMoney(team.achievement)}
      {!team.achievementComplete && <small className="mrr-na">{team.achievement == null ? '' : 'Incomplete: '}
        {reason({ awaitingPrice: team.needsReview ? 0 : team.unavailableOrders, needsReview: team.needsReview })}</small>}</dd></div>
    <div><dt>Team Target</dt><dd data-testid="text-team-target">{team.target == null ? 'No target' : salesMoney(team.target)}
      {team.target != null && team.missingTargets > 0 && <small className="mrr-na">Incomplete: {many(team.missingTargets, 'MR')} without target</small>}</dd></div>
  </dl>;
}

export default function ReportingMRs({ year, period, refreshKey, active, periodLabel }) {
  const probe = useReportingMRs({ enabled: false });
  const viewKey = JSON.stringify([year, period, probe.scope]);
  const [page, setPage] = useState({ key: '', offset: 0 });
  const offset = page.key === viewKey ? page.offset : 0;
  const go = (o) => setPage({ key: viewKey, offset: o });
  // Open sections live here so they survive the dashboard's background refresh.
  const [views, setViews] = useState({ key: '', rows: {} });
  const rows = views.key === viewKey ? views.rows : {};
  const update = (mrId, patch) => setViews((v) => {
    const kept = v.key === viewKey ? v.rows : {};
    return { key: viewKey, rows: { ...kept, [mrId]: { ...kept[mrId], ...patch } } };
  });
  const r = useReportingMRs({ year, period, offset, refreshKey, enabled: active });
  const d = r.data;
  const [heights] = useState(() => new Map());
  const kept = useKeptHeight(heights, 'page', Boolean(d));
  return <section {...kept} className="mrr" aria-labelledby="mrr-h" data-testid="panel-reporting-mrs">
    <header className="mrr-head">
      <InfoDisclosure id="mrr-help" title="these figures" text={HELP} testId="button-reports-info">
        <h2 id="mrr-h">Reporting MRs</h2></InfoDisclosure>
      <small>{periodLabel}</small>
    </header>
    {r.error ? <div className="mrw-card mrd-error" role="alert"><strong>Reporting MRs unavailable.</strong><span>{r.error}</span>
      <button type="button" className="admin-button" onClick={r.refresh} data-testid="button-reports-retry">Retry</button></div>
      : !d ? <div className="mrd-skel" role="status" aria-label="Loading reporting MRs">{[0, 1, 2].map((i) => <span key={i} className="mrd-skel__card" />)}</div>
      : d.total === 0 ? <p className="mrw-card mrr-state" data-testid="status-reports-empty">No reporting MRs.</p>
      : <>
        <Team team={d.team} total={d.total} />
        <ul className="mrr-list" aria-label="Reporting MRs">{d.items.map((row) => <Card key={row.mrId} row={row} year={d.startYear} period={period}
          refreshKey={refreshKey} view={rows[row.mrId] || {}} update={(patch) => update(row.mrId, patch)} heights={heights} />)}</ul>
        {!d.items.length && <p className="mrr-state" role="status">Reporting links changed. Go to the previous page or refresh.</p>}
        <Pages offset={offset} limit={REPORT_LIMIT} shown={d.items.length} total={d.total} noun="MRs" go={go} testId="reports" />
      </>}
  </section>;
}
