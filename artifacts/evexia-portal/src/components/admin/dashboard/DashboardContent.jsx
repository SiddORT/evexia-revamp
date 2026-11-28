import { useState } from 'react';
import { BadgeIndianRupee, Boxes, CheckCircle2, ChevronDown, CircleSlash, ClipboardList, FlaskConical, Loader, PackageCheck, RotateCcw, Search, Stethoscope, Truck, Undo2, UserRound, Users, Wallet, Receipt, SearchX } from 'lucide-react';
import { Link } from 'wouter';
import InfoDisclosure from '../InfoDisclosure.jsx';
import SearchableSelect from '../SearchableSelect.jsx';
import { OrderTypeDonut, MonthlyTrend } from './DashboardCharts.jsx';
import OrderCountCard from './OrderCountCard.jsx';
import DashboardRemoteSelect from './DashboardRemoteSelect.jsx';
import useAdminDashboard from './useAdminDashboard.js';
import { formatCount, formatINR, KINDS, STATUSES, TYPE_LABELS } from '../../../services/serverAdminDashboard.js';
import { outstandingLocation } from '../../../services/adminOutstandingReport.js';
import './dashboard.css';

const STATUS_ICONS = { Pending: CheckCircle2, 'In process': Loader, Shipped: Truck, Delivered: PackageCheck, Rejected: CircleSlash, Returned: Undo2 };
const TYPE_OPTIONS = KINDS.map((k) => ({ value: k, label: TYPE_LABELS[k] }));
const STATUS_OPTIONS = STATUSES.map((v) => ({ value: v, label: v }));
const money = (v) => v?.complete ? formatINR(v.amount) : 'Unavailable';
const breakdown = (card) => card.byType.map((row) => ({ type: TYPE_LABELS[row.kind], count: row.count, percentage: Number(row.percentage) }));

function Metric({ icon: Icon, label, value, note, tone = 'business', testId }) {
  return <div className={`dash-card dash-card--${tone}`} data-testid={testId}>
    <span className="dash-card__icon" aria-hidden="true"><Icon size={18} /></span>
    <div className="dash-card__body"><strong>{value}</strong><span>{label}</span>{note && <small>{note}</small>}</div>
  </div>;
}

export default function DashboardContent({ inputs }) {
  const report = useAdminDashboard(inputs);
  const { data, draft, setDraft, applied, busy, error } = report;
  const [open, setOpen] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(applied);
  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));
  const scope = data?.filters;
  // Applied chips always describe the returned snapshot, never an unanswered
  // request or draft controls. Changed-scope reports are hidden while loading.
  const descriptions = scope ? [`FY ${scope.startYear}-${String(scope.startYear + 1).slice(-2)}`,
    scope.mrId ? `MR ${scope.mrId}` : 'All MRs',
    scope.zoneId ? `Current Zone ${scope.zoneId}` : 'All Zones',
    scope.kind ? TYPE_LABELS[scope.kind] : 'All order types', scope.status || 'All statuses'] : [];
  const byType = data?.byType.map((row) => ({ ...row, type: TYPE_LABELS[row.kind] })) || [];
  return <div className="dash" aria-busy={busy}>
    <div className="admin-page-head dash-head">
      <div><p className="admin-page-head__eyebrow">Super Admin overview</p><h1>Dashboard</h1>
        <p className="admin-page-head__description">Saved orders, configured sales and dashboard Due from one authorized snapshot.</p></div>
      <div className="dash-header-actions">
      <button type="button" className="admin-button admin-button--secondary" disabled={busy} onClick={report.reload} data-testid="button-refresh-dashboard">
        <RotateCcw size={14} aria-hidden="true" />{busy && data ? 'Refreshing…' : 'Refresh'}
      </button>
      <button type="button" className="dash-filters__toggle" aria-expanded={open} aria-controls="dash-filter-body" onClick={() => setOpen((v) => !v)} data-testid="button-toggle-filters">
        <ChevronDown size={16} aria-hidden="true" className={open ? 'dash-rot' : ''} /> Filters
      </button>
      </div>
    </div>
    <section className="admin-panel dash-filters" aria-label="Dashboard filters">
      <div className="dash-filters__bar">
        <ul className="dash-chips" aria-label="Applied report filters" data-testid="text-applied-filters">{descriptions.map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
      <div id="dash-filter-body" hidden={!open} className="dash-filters__body">
        <div className="dash-filters__grid">
          {[['fy', 'Financial year', 'years', 'Current financial year'], ['mr', 'MR', 'mrs', 'All MRs'], ['zone', 'Current MR Zone', 'zones', 'All Zones']].map(([key, label, resource, placeholder]) =>
            <div className="admin-filter" key={key}>
              {key === 'zone' ? <InfoDisclosure id="dash-zone-help" title="Current MR Zone" testId="button-dashboard-zone-info"
                text="Zone uses each saved order owner's current saved assignment, not order-time geography. Moving an MR changes historical Zone reporting. Missing attribution is included only in All Zones.">
                <label htmlFor={`dash-${resource}`}>{label}</label>
              </InfoDisclosure> : <label htmlFor={`dash-${resource}`}>{label}</label>}
              <DashboardRemoteSelect key={`${resource}/${report.owner}`} resource={resource} label={label} value={draft[key]} onChange={set(key)} placeholder={placeholder} owner={report.owner} />
            </div>)}
          {[['type', 'Order type', TYPE_OPTIONS, 'All order types'], ['status', 'Status', STATUS_OPTIONS, 'All statuses']].map(([key, label, options, placeholder]) =>
            <div className="admin-filter" key={key}><label htmlFor={`dash-${key}`}>{label}</label>
              <SearchableSelect id={`dash-${key}`} label={label} value={draft[key]} options={options} onChange={set(key)} placeholder={placeholder} />
            </div>)}
        </div>
        <div className="dash-filters__actions">
          <button type="button" className="admin-button admin-button--secondary" onClick={report.reset} data-testid="button-reset-filters"><RotateCcw size={14} aria-hidden="true" />Reset</button>
          <button type="button" className="admin-button" disabled={!dirty} onClick={report.apply} data-testid="button-apply-filters">Apply filters</button>
        </div>
      </div>
    </section>
    {error && <section className="admin-panel dash-report-message" role="alert">
      <h2>{error.status === 403 ? 'Access denied' : 'Report could not be refreshed'}</h2><p>{error.message}</p>
      {data && <p>The values below retain their original scope and as-of time; this refresh failed.</p>}
      <button type="button" className="admin-button admin-button--secondary" onClick={report.reload} disabled={busy}>Retry report</button>
    </section>}
    {busy && <p role="status" className="dash-scope">{data ? 'Refreshing the same applied scope. Previous snapshot remains below.' : 'Loading the requested saved-data report…'}</p>}
    {data && <>
      {data.warnings.map((warning) => <p className="dash-scope" role="note" key={warning}>{warning}</p>)}
      {data.orders.total === 0 && <div className="admin-panel admin-empty" role="status" data-testid="status-dashboard-empty">
        <div className="admin-empty__icon"><SearchX size={20} aria-hidden="true" /></div>
        <strong>No saved orders match the selected order-date scope</strong>
        <p>SPT payment-date sales can still be present below, including payments on older orders.</p>
        <button type="button" className="admin-button admin-button--secondary dash-empty-btn" onClick={report.reset}>Reset filters</button>
      </div>}
      <div className="dash-groups">
        <section aria-labelledby="dash-money" className="dash-group">
          <div className="dash-financial-help">
            <h2 id="dash-money" className="dash-sr">Financial overview</h2>
            <InfoDisclosure id="dash-money-help" title="financial scope" testId="button-dashboard-financial-info"
              text="Financial cards show the configured Kits + SPT subtotal only. Immunotherapy / Lupin financial contributions are unconfigured, not zero. These are not fully configured all-family totals." />
          </div>
          <div className="dash-grid">
            <Metric icon={BadgeIndianRupee} label="Total Sales" value={money(data.totals.totalSales)} note="Kits saved Parking + SPT verified payment-date allocations" testId="card-total-sales" />
            <Metric icon={Receipt} label="Gross Sales" value={money(data.totals.grossSales)} note="Kits saved payable invoices + SPT verified payment-date allocations" testId="card-gross-amount" />
            <Metric icon={Wallet} label="Actual Sales" value={money(data.totals.actualSales)} note="Committed verified allocations: Kits order dates; SPT payment dates" testId="card-actual-sales" />
            <Metric icon={ClipboardList} label="Dashboard Due Amount" value={money(data.totals.dueAmount)} note="Order-date unpaid + unverified once; not ledger balance" testId="card-due-amount" />
          </div>
        </section>
        <section aria-labelledby="dash-directory" className="dash-group">
          <h2 id="dash-directory" className="dash-group__title">Ordinary directory totals <small>nondeleted, active + inactive · independent of filters</small></h2>
          <div className="dash-grid">
            <Metric tone="directory" icon={Boxes} label="Product Master records" value={formatCount(data.directory.products)} testId="card-total-products" />
            <Metric tone="directory" icon={UserRound} label="Patients" value={formatCount(data.directory.patients)} testId="card-total-patients" />
            <Metric tone="directory" icon={Stethoscope} label="Doctors" value={formatCount(data.directory.doctors)} testId="card-total-doctors" />
            <Metric tone="directory" icon={Users} label="MRs" value={formatCount(data.directory.mrs)} testId="card-total-mr" />
          </div>
        </section>
        <section aria-labelledby="dash-status" className="dash-group">
          <h2 id="dash-status" className="dash-group__title">Order status <small>saved order dates · excludes Drafts · includes free Kits and Kits-to-MR</small></h2>
          <div className="dash-grid dash-grid--status">
            <OrderCountCard icon={ClipboardList} label="Total Orders" total={data.orders.total} breakdown={breakdown(data.orders)} testId="card-total-orders" />
            {data.statuses.map((row) => <OrderCountCard key={row.label} tone={['Rejected', 'Returned'].includes(row.label) ? 'alert' : 'status'}
              icon={STATUS_ICONS[row.label]} label={row.label} total={row.total} breakdown={breakdown(row)} testId={`card-status-${row.label.toLowerCase().replace(' ', '-')}`} />)}
          </div>
        </section>
      </div>
      <div className="dash-panels">
        <section className="admin-panel dash-panel" aria-labelledby="dash-sales">
          <header className="dash-panel__head"><InfoDisclosure id="dash-sales-help" title="Sales and Achieved" testId="button-dashboard-sales-info"
            text="Sales matches Total Sales above. Achieved uses approved saved order dates/owners: Kits Parking; other types' saved invoices. Free Kits excluded. Achieved is not verified collections or a new sales formula.">
            <h2 id="dash-sales">Sales by order type</h2>
          </InfoDisclosure><small>Exact saved amounts · INR</small></header>
          <div className="admin-table-scroll" role="region" tabIndex={0} aria-label="Sales and achievement table">
            <table className="dash-table" data-testid="table-sales">
              <thead><tr><th scope="col">Order type</th><th scope="col">Orders</th><th scope="col">Sales</th><th scope="col">Achieved</th></tr></thead>
              <tbody>{byType.map((r) => <tr key={r.kind}><th scope="row">{r.type}</th><td>{formatCount(r.orders)}</td>
                <td>{scope.kind && scope.kind !== r.kind ? 'Not in scope' : r.state === 'unconfigured' ? 'Unconfigured' : money(r.totals.totalSales)}</td>
                <td>{scope.kind && scope.kind !== r.kind ? 'Not in scope' : money(r.achieved)}</td></tr>)}</tbody>
              <tfoot><tr><th scope="row">Configured Sales / scoped Achieved</th><td>{formatCount(data.orders.total)}</td><td>{money(data.totals.totalSales)}</td><td>{money(data.achieved)}</td></tr></tfoot>
            </table>
          </div>
        </section>
        <section className="admin-panel dash-panel" aria-labelledby="dash-mr">
          <header className="dash-panel__head"><h2 id="dash-mr">MR outstanding · dashboard Due</h2><small>Highest Due first · not ledger balance</small></header>
          <div className="dash-panel__search admin-search"><Search size={15} aria-hidden="true" />
            <input type="search" maxLength={100} aria-label="Search saved MR name" placeholder="Search saved MR name" value={report.query} onChange={(e) => report.setQuery(e.target.value)} data-testid="input-search-mr" /></div>
          <div className="dash-scroll" role="region" tabIndex={0} aria-label="MR outstanding list">
            {!data.mrDue.complete ? <p className="dash-panel__empty">MR Due ordering/list is unavailable. Narrow filters or retry; no partial ranking is shown.</p>
              : data.mrDue.items.length ? <table className="dash-table"><thead><tr><th scope="col">#</th><th scope="col">Saved MR owner</th><th scope="col">Dashboard Due</th></tr></thead>
                <tbody>{data.mrDue.items.map((r, i) => <tr key={r.id}><td>{data.mrDue.offset + i + 1}</td><th scope="row">{r.name}</th><td>{money(r.due)}</td></tr>)}</tbody></table>
                : <p className="dash-panel__empty" role="status">{data.mrDue.search ? 'No outstanding saved MR owners match this search.' : 'No outstanding dashboard Due in the configured scope.'}</p>}
          </div>
          <p className="dash-panel__foot">{data.mrDue.complete ? `${formatCount(data.mrDue.total)} matching owners. ` : ''}Showing {data.mrDue.search ? `saved search “${data.mrDue.search}”` : 'all saved MR names'}{busy ? ' from the previous snapshot while refreshing' : ''}. Aggregate scoped Due: {money(data.mrDue.aggregate)}. Search never changes this aggregate.</p>
          <div className="dash-panel__foot"><Link href={outstandingLocation(data, report.query.trim())} data-testid="link-mr-outstanding">View more<span className="dash-sr"> MR outstanding</span></Link></div>
        </section>
        <section className="admin-panel dash-panel dash-panel--dose" aria-labelledby="dash-dose">
          <header className="dash-panel__head"><h2 id="dash-dose">Saved Immunotherapy dosage evidence</h2><small>Orders, not suborders or administrations</small></header>
          <div className="dash-doses">
            <Metric tone="directory" icon={FlaskConical} label="Primary (saved PD)" value={data.doses.complete ? formatCount(data.doses.primary) : 'Unavailable'} testId="card-primary-dose" />
            <Metric tone="directory" icon={FlaskConical} label="Booster (saved B1–B8)" value={data.doses.complete ? formatCount(data.doses.booster) : 'Unavailable'} testId="card-booster-dose" />
          </div>
          <p className="dash-panel__foot">{formatCount(data.doses.unclassified)} unclassified (including DD/missing/unsupported labels); {formatCount(data.doses.unavailable)} unreadable or beyond the evidence limit. No prescription/settings or clinical inference.</p>
        </section>
      </div>
      <div className="dash-panels dash-panels--charts">
        <section className="admin-panel dash-panel" aria-labelledby="dash-donut">
          <header className="dash-panel__head"><h2 id="dash-donut">Orders by type</h2><small>Count and share</small></header>
          <OrderTypeDonut byType={byType} />
        </section>
        <section className="admin-panel dash-panel" aria-labelledby="dash-trend">
          <header className="dash-panel__head"><h2 id="dash-trend">Monthly configured Total Sales</h2><small>Kits order dates + SPT payment dates · INR</small></header>
          <MonthlyTrend monthly={data.monthly} />
        </section>
      </div>
      <details className="dash-alt"><summary>Scope and completeness</summary><ul>{data.scope.map((text) => <li key={text}>{text}</li>)}</ul><p>{data.directory.scope}</p></details>
    </>}
  </div>;
}
