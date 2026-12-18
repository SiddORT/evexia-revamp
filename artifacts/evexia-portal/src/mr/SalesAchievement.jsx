import { useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { salesMoney } from '../services/serverMRSales.js';
import { Empty, Head, useDate } from './common.jsx';
import { useSalesAchievement, useSalesYears } from './useSalesAchievement.js';
import ActionStrip from './ActionStrip.jsx';
import SearchableSelect from '../components/admin/SearchableSelect.jsx';
import '../salesTarget.css';

const TARGET_NOTICE = {
  missing: 'No saved target exists for this financial year. Portal achievement and quarterly history are shown independently.',
  inactive: 'The saved target for this financial year is inactive. No active target is available.',
  deleted: 'The target for this financial year was deleted. No active target is available.',
};
const KINDS = { IT: 'Immunotherapy', Kit: 'Kits & Consumables', SPT: 'SPT', Lupin: 'Lupin' };
const PERIODS = ['all', 'Q1', 'Q2', 'Q3', 'Q4'];

// Achievement components. knownSales from the server is already combined:
// portal approved orders + quarterly history net (sales - returns, may be negative).
export function AchievementBreakdown({ a, compact = false, testId = 'achievement-breakdown' }) {
  if (!a || !('portalSales' in a)) return null;
  const rows = [['Portal approved orders', a.portalSales], ['Quarterly history sales', a.hasHistory ? a.historicalSales : null],
    ['Quarterly history returns', a.hasHistory ? a.historicalReturns : null], ['Quarterly history net', a.hasHistory ? a.historicalNet : null]];
  return <div className={`mrw-breakdown${compact ? ' mrw-breakdown--compact' : ''}`} data-testid={testId}>
    {!compact && <p className="mrw-notice"><strong>Achievement = portal approved orders + quarterly history net</strong> (history net = history sales − history returns).
      {a.hasHistory ? '' : ' No quarterly history is recorded for this period.'}</p>}
    <dl className="mrw-breakdown__dl">{rows.map(([label, v]) => <div key={label}><dt>{label}</dt>
      <dd>{label.startsWith('Quarterly') && !a.hasHistory ? 'None recorded' : salesMoney(v)}</dd></div>)}
      <div><dt>{a.complete ? 'Combined achievement' : 'Combined known (incomplete)'}</dt><dd><strong>{salesMoney(a.knownSales)}</strong></dd></div></dl>
  </div>;
}
export const signedFill = (p) => (p == null ? 0 : BigInt(p.replace('.', '')) > 10000n ? 100 : Math.max(0, Math.min(100, Number(p))));

export function SalesRules() {
  return <p className="mrw-notice">The portal-order contribution counts only approved saved orders, including orders progressed to Shipped or Delivered.
    Legacy Approved and In process mean the same approved stage. Saved MR ownership applies.
    Drafts, pending submissions, rejected, cancelled/voided, returned and free KIT orders do not count.
    IT achievement is (saved pre-discount order amount + GST) − 2 × saved discount, using the Admin-confirmed
    saved financial breakdown. Orders without that evidence remain unavailable; GST and discount are never assumed zero.
    KIT uses saved Business Parking, without discount deduction or invoice prerequisite.
    Lupin uses its saved final total, without payment evidence. These three use saved order dates, not approval dates.
    SPT uses verified allocations by saved payment date, including payments on older orders.
    Every active credit reduces achievement once: original order dates for IT/KIT/Lupin; issue dates for SPT,
    independently of payment activity. Reverted credits do not count. Credit-only periods may be negative.
    Today’s catalogue settings and legacy payment flags never replace saved evidence.
    Q1: April–June; Q2: July–September; Q3: October–December; Q4: January–March.
    Quarterly history entered by an administrator (business recorded outside portal orders) adds its net—sales minus returns, which can be negative—to achievement. Order lists, order counts and monthly amounts remain portal-only.</p>;
}

export function SalesSummary({ report, percentageTestId = 'text-target-percentage' }) {
  const { data, loading, error, refresh } = report;
  if (loading) return <div className="mrw-card" role="status">Loading saved target and achievement components…</div>;
  if (error) return <div className="mrw-card"><p role="alert">{error}</p><button className="admin-button" onClick={refresh}>Retry sales report</button></div>;
  const percent = data.percentage;
  // Only this decorative width is converted to Number. Text and accessible
  // percentage retain the exact decimal string, including values over 100%.
  const fill = signedFill(percent);
  return <>
    <section className="mrw-hero" aria-label="Saved sales achievement">
      <p className="mrw-flush"><strong className="mrw-big" data-testid={percentageTestId}>{percent == null ? 'Unavailable' : `${percent}%`}</strong> achievement</p>
      {percent != null && <div className="mrw-meter" role="progressbar" aria-label="Combined sales achievement"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={fill}
        aria-valuetext={`${percent} percent of selected target${BigInt(percent.replace('.', '')) > 10000n ? ', over target' : ''}`}>
        <div className="mrw-meter__fill" style={{ width: `${fill}%` }} />
      </div>}
      {TARGET_NOTICE[data.targetState] && <p className="mrw-notice">{TARGET_NOTICE[data.targetState]}</p>}
      {data.targetState === 'active' && data.directReportCount > 0 && <p className="mrw-notice" data-testid="status-target-rollup-notice">Combined target includes active targets from {data.directReportCount} direct reporting {data.directReportCount === 1 ? 'MR' : 'MRs'}.</p>}
      {data.target === '0.00' && <p className="mrw-notice">The active saved target is zero. Achievement and order contribution percentages are unavailable.</p>}
      {!data.complete && <p className="mrw-alert" role="status">{data.unavailableOrders} contributing order(s) have unavailable saved achievement amounts.
        The known sales sum below is incomplete. Definitive achievement and remaining amount are unavailable.</p>}
      <p className="mrw-notice">{data.total} approved portal order(s) across the entire selected period—not only the displayed page. Quarterly history does not add orders.</p>
    </section>
    <AchievementBreakdown a={data} testId="target-achievement-breakdown" />
    <div className="mrw-grid mrw-sales-summary">
      <div className="mrw-card mrw-stat">
        <span>{data.directReportCount > 0 ? 'Combined target' : 'Saved target'}</span>
        <strong data-testid="text-target-amount">{salesMoney(data.target)}</strong>
        {data.directReportCount > 0 && <small className="mrw-target-breakdown" data-testid="text-target-rollup-breakdown">Own {salesMoney(data.ownTarget)} + {data.directReportCount} reporting {data.directReportCount === 1 ? 'MR' : 'MRs'} {salesMoney(data.directReportTarget)}</small>}
      </div>
      {[[data.complete ? 'Achievement (portal + history net)' : 'Known achievement (incomplete)', data.knownSales], ['Remaining', data.remaining]].map(([label, value]) =>
        <div className="mrw-card mrw-stat" key={label}><span>{label}</span><strong>{salesMoney(value)}</strong></div>)}
    </div>
  </>;
}

export default function Targets() {
  const [year, setYear] = useState(null);
  const [period, setPeriod] = useState('all');
  const [offset, setOffset] = useState(0);
  const [yearOffset, setYearOffset] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const report = useSalesAchievement({ year, period, offset });
  const years = useSalesYears(yearOffset);
  const date = useDate();
  const selectedYear = year ?? report.data?.startYear ?? years.data?.currentYear;
  const choices = [...new Set([...(years.data?.items || []), selectedYear].filter((y) => y != null))].sort((a, b) => b - a);
  const data = report.data;
  const refresh = () => { report.refresh(); years.refresh(); };
  return <div className="mrw-targets">
    <Head eyebrow="Targets" title="Sales targets and achievement" text="Your saved April–March target, portal-order achievement and quarterly history adjustment. Read-only.">
      <ActionStrip label="Targets actions">
        <button type="button" className="admin-button admin-button--secondary mrw-target-action" onClick={refresh}>Refresh</button>
        <button type="button" className="admin-button admin-button--secondary mrw-filter-toggle mrw-target-action" onClick={() => setFiltersOpen((value) => !value)}
          aria-expanded={filtersOpen} aria-controls="mrw-target-filters" data-testid="button-toggle-target-filters">
          <SlidersHorizontal size={15} aria-hidden="true" />Filters<ChevronDown size={15} aria-hidden="true" />
        </button>
      </ActionStrip>
    </Head>
    <div id="mrw-target-filters" className="mrw-card mrw-stack mrw-sales-filter-panel" hidden={!filtersOpen} role="region" aria-label="Target filters">
      <div className="mrw-sales-filters">
        <div className="mrw-field"><label htmlFor="target-year">Financial year</label><SearchableSelect id="target-year" label="Financial year"
          value={selectedYear != null ? String(selectedYear) : ''} options={choices.map((y) => ({ value: String(y), label: `${y}–${y + 1}` }))}
          onChange={(v) => { if (v) { setYear(Number(v)); setOffset(0); } }} placeholder={choices.length ? 'Select financial year' : 'Loading financial years…'}
          disabled={!choices.length} clearable={false} viewportMenu /></div>
        <div className="mrw-field"><label htmlFor="target-period">Period</label><SearchableSelect id="target-period" label="Period"
          value={period === 'all' ? '' : period} options={PERIODS.map((p) => ({ value: p === 'all' ? '' : p, label: p === 'all' ? 'Full year' : p }))}
          onChange={(v) => { setPeriod(v || 'all'); setOffset(0); }} placeholder="Full year" viewportMenu testId="select-target-period" /></div>
      </div>
      {years.loading && <p role="status">Loading available financial years…</p>}
      {years.error && <div><p role="alert">{years.error}</p><button className="admin-button admin-button--secondary" onClick={years.refresh}>Retry financial years</button></div>}
      {(yearOffset > 0 || (years.data && years.data.total > 50)) && <div className="mrw-actions">
        <button className="admin-button admin-button--secondary" disabled={yearOffset === 0 || years.loading} onClick={() => setYearOffset((n) => Math.max(0, n - 50))}>Newer years</button>
        <button className="admin-button admin-button--secondary" disabled={years.loading || !years.data || yearOffset + 50 >= years.data.total} onClick={() => setYearOffset((n) => n + 50)}>Older years</button>
      </div>}
    </div>
    <SalesSummary report={report} />
    {data && <section className="mrw-card" aria-labelledby="mr-sales-orders">
      <h2 id="mr-sales-orders">Contributing approved orders</h2>
      <p className="mrw-notice">Portal orders only. Quarterly history is shown in the achievement breakdown above, not as orders.</p>
      {data.total === 0 ? <Empty title="No approved portal orders in this period"
        text={data.hasHistory ? 'Historical Sales and Returns still contribute to the achievement above; history does not create portal orders.'
          : 'Pending submissions and drafts are not achievement. Approved portal orders appear here after a refresh.'} />
        : <><div className="mrw-scroll" role="region" aria-label="Approved order contributions" tabIndex={0}>
          <table className="mrw-table mrw-sales-table" role="table">
            <caption className="mrw-notice">Order contributions to the selected {period === 'all' ? 'full-year' : period} target.
              {data.target == null || data.target === '0.00' ? ' Percentages are unavailable without a positive active target.' : ''}
              {' KIT uses Parking; IT requires explicit GST/discount; Lupin uses saved total; SPT uses verified payments less issue-date credits.'}
              {' SPT reporting date is the latest relevant payment or credit date; each row nets all eligible events in this period.'}
              {!data.complete ? ' Unavailable contribution amounts mean the period aggregate is incomplete.' : ''}</caption>
            <thead role="rowgroup"><tr role="row">{['Order number', 'Type', 'Reporting date', 'Status', 'Net achievement amount', 'Target contribution'].map((label) => <th role="columnheader" scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody role="rowgroup">{data.items.map((row) => <tr role="row" key={row.key}>
              {[row.number, row.classification === 'Free kit' ? 'Free kit' : KINDS[row.kind], date(row.date), row.status, row.classification === 'Free kit' ? 'No charge' : salesMoney(row.amount), row.classification === 'Free kit' ? 'Excluded' : row.contribution == null ? 'Unavailable' : `${row.contribution}%`].map((v, i) =>
                <td role="cell" key={i}><span className="mrw-sales-label" aria-hidden="true">{['Order', 'Type', 'Order date', 'Status', 'Sales', 'Contribution'][i]}</span><span>{v}</span></td>)}
            </tr>)}</tbody>
          </table>
        </div>
        {!data.items.length && <p role="status">This page is now empty because saved orders changed. Go to the previous page or refresh.</p>}
        <nav className="mrw-do-orders-pages" aria-label="Contributing orders pagination">
          <span>{data.items.length ? `${offset + 1}–${offset + data.items.length}` : '0'} of {data.total} orders</span>
          <div className="mrw-actions">
            <button className="admin-button admin-button--secondary" disabled={offset === 0} onClick={() => setOffset((n) => Math.max(0, n - 25))}>Previous</button>
            <button className="admin-button admin-button--secondary" disabled={offset + 25 >= data.total} onClick={() => setOffset((n) => n + 25)}>Next</button>
          </div>
        </nav></>}
    </section>}
    <div className="mrw-card"><h2>How sales are counted</h2><SalesRules /></div>
  </div>;
}
