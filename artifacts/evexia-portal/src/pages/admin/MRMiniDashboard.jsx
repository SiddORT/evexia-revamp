import { useEffect, useRef, useState } from 'react';
import { BadgeIndianRupee, ClipboardList, HeartPulse, Printer, RefreshCw, Stethoscope, Target, Trophy, Wallet } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import OrderCountCard from '../../components/admin/dashboard/OrderCountCard.jsx';
import { ReportHeading } from '../../components/admin/ReportLayout.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { canReadResource } from '../../auth/capabilities.js';
import ReportExportGate from '../../components/admin/ReportExportGate.jsx';
import { mrMiniDashboardRequest, sessionEpoch } from '../../auth/adminSession.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { formatCount, formatINR } from '../../services/serverAdminDashboard.js';
import { reportName } from '../../services/reportCatalogue.js';
import '../../components/admin/ReportLayout.css';
import '../../components/admin/dashboard/dashboard.css';
import './MRMiniDashboard.css';

const REPORT_NAME = reportName('mr-mini-dashboard');

const EMPTY = { year: '', zone_id: '', hq_id: '', area_id: '', mr_id: '' };
const fy = (year) => `${year}-${Number(year) + 1}`;
const target = (value) => (value == null ? 'No target' : formatINR(value));
const count = (value) => (value == null ? 'Unavailable' : formatCount(value));

function splitDisplay(total, split) {
  const shares = split.some((line) => line.share != null);
  return {
    total: formatINR(total), caption: 'Achieved by order type',
    footnote: shares ? 'Share of this card’s total' : '',
    rows: split.map((line) => ({ type: line.label, value: formatINR(line.amount), note: line.share == null ? '' : `${line.share}%` })),
  };
}

function Card({ icon: Icon, label, value, tone = 'status', testId }) {
  return <div className={`dash-card dash-card--${tone}`} data-testid={testId}>
    <span className="dash-card__icon" aria-hidden="true"><Icon size={18} /></span>
    <div className="dash-card__body"><strong>{value}</strong><span>{label}</span></div>
  </div>;
}

function Dashboard() {
  const [filters, setFilters] = useState(EMPTY);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [failure, setFailure] = useState(null);
  const [options, setOptions] = useState({ mrs: [], zones: [], headquarters: [], areas: [], years: [], currentYear: null });
  const [optionsError, setOptionsError] = useState('');
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState('');
  const printAbort = useRef(null);

  const change = (patch) => { setFilters((current) => ({ ...current, ...patch })); setPrintError(''); };
  const sent = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== ''));
  const query = JSON.stringify([sent, revision]);

  useEffect(() => {
    const controller = new AbortController();
    setOptionsError('');
    mrMiniDashboardRequest('/options', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOptions(data); })
      .catch((error) => { if (!controller.signal.aborted) setOptionsError(error.message); });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    const controller = new AbortController();
    setFailure(null);
    mrMiniDashboardRequest('', { params: sent, signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult({ data, query }); })
      .catch((error) => { if (!controller.signal.aborted) { setResult(null); setFailure({ message: error.message, query }); } });
    return () => controller.abort();
  }, [query]);
  useEffect(() => () => printAbort.current?.abort(), []);

  // Figures are shown only for the exact selection that produced them.
  const data = result?.query === query ? result.data : null;
  const error = failure?.query === query ? failure.message : '';

  const print = async () => {
    setPrintError(''); setPrinting(true);
    const controller = new AbortController();
    printAbort.current = controller;
    try {
      const blob = await mrMiniDashboardRequest('/export', { body: { filters: sent }, signal: controller.signal });
      downloadServerBlob(blob, 'evexia-mr-mini-dashboard.pdf');
    } catch (failed) {
      if (!controller.signal.aborted) setPrintError(failed.message);
    } finally {
      if (!controller.signal.aborted) setPrinting(false);
    }
  };

  const headquarters = options.headquarters.filter((item) => !filters.zone_id || item.zoneId === filters.zone_id);
  const areas = options.areas.filter((item) => (filters.hq_id ? item.hqId === filters.hq_id : headquarters.some((hq) => hq.id === item.hqId)));
  const mrs = options.mrs.filter((mr) => (!filters.zone_id || mr.zoneIds.includes(filters.zone_id))
    && (!filters.hq_id || mr.hqIds.includes(filters.hq_id)) && (!filters.area_id || mr.areaIds.includes(filters.area_id)));
  const currentYear = options.currentYear ?? data?.currentYear;
  const year = filters.year || (currentYear ? String(currentYear) : '');
  const years = (options.years.length ? options.years : currentYear ? [currentYear] : []).map((value) => ({ value: String(value), label: fy(value) }));

  const select = (key, label, items, empty, patch) => <div className="report-field">
    <label htmlFor={`mmd-${key}`}>{label}</label>
    <SearchableSelect id={`mmd-${key}`} label={label} value={filters[key]} placeholder={empty} viewportMenu testId={`select-mr-mini-dashboard-${key}`}
      options={[{ value: '', label: empty }, ...items.map((item) => ({ value: item.id, label: item.name }))]}
      onChange={(value) => change(patch(value || ''))} />
  </div>;

  const amount = (value) => (data ? formatINR(value) : '—');
  const cards = data?.cards;
  const achievedCard = (key, label, figure, testId) => (data
    ? <OrderCountCard key={key} icon={Trophy} label={label} display={splitDisplay(figure.achieved, figure.split)} testId={testId} />
    : <Card key={key} icon={Trophy} label={label} value="—" testId={testId} />);
  const quarters = data?.quarters || ['q1', 'q2', 'q3', 'q4'].map((key) => ({ key }));
  const shownYear = data ? fy(data.year) : year ? fy(year) : '—';

  return <div className="report-page mmd">
    <ReportHeading title={REPORT_NAME}>
      <button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((value) => value + 1)}><RefreshCw size={15} aria-hidden="true" />Refresh</button>
      <ReportExportGate slug="mr-mini-dashboard">
      <button type="button" className="admin-button" disabled={!data || printing} onClick={print} data-testid="button-print-mr-mini-dashboard"><Printer size={15} aria-hidden="true" />{printing ? 'Preparing…' : 'Print PDF'}</button>
      </ReportExportGate>
    </ReportHeading>
    <section className="admin-panel mmd-filters" aria-label="Filters">
      <div className="report-field">
        <label htmlFor="mmd-year">Financial year</label>
        <SearchableSelect id="mmd-year" label="Financial year" value={year} options={years} clearable={false} viewportMenu testId="select-mr-mini-dashboard-year"
          onChange={(value) => change({ year: value === String(currentYear) ? '' : value })} />
      </div>
      {select('zone_id', 'Zone', options.zones, 'Pan India', (value) => ({ zone_id: value, hq_id: '', area_id: '', mr_id: '' }))}
      {select('hq_id', 'HQ', headquarters, 'All', (value) => ({ hq_id: value, area_id: '', mr_id: '' }))}
      {select('area_id', 'Area', areas, 'All', (value) => ({ area_id: value, mr_id: '' }))}
      {select('mr_id', 'MR', mrs, 'All', (value) => ({ mr_id: value }))}
    </section>
    {optionsError && <p role="alert" className="report-error">{optionsError}</p>}
    {printError && <p role="alert" className="report-error">{printError}</p>}
    {error ? <section className="admin-panel report-state" role="alert"><p>{error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((value) => value + 1)}>Retry</button></section> : <div className="mmd-cards" aria-busy={!data}>
      {!data && <p className="mmd-loading" role="status">Loading figures…</p>}
      <div className="mmd-row">
        {[['totalSales', 'Total Sales'], ['grossSales', 'Gross Sales'], ['actualSales', 'Actual Sales']].map(([key, label]) => <Card key={key} icon={BadgeIndianRupee} label={label} value={amount(cards?.[key])} testId={`card-mr-mini-${key}`} />)}
        <Card icon={Wallet} tone="alert" label="Due Amount" value={amount(cards?.dueAmount)} testId="card-mr-mini-dueAmount" />
      </div>
      <div className="mmd-row">
        {[['totalOrders', 'Total Orders', ClipboardList], ['totalPatients', 'Total Patients', HeartPulse], ['totalDoctors', 'Total Doctors', Stethoscope]].map(([key, label, icon]) => <Card key={key} icon={icon} tone="directory" label={label} value={data ? count(cards[key]) : '—'} testId={`card-mr-mini-${key}`} />)}
      </div>
      <div className="mmd-row">
        {quarters.map((quarter) => <Card key={quarter.key} icon={Target} label={`${quarter.key.toUpperCase()} Target`} value={data ? target(quarter.target) : '—'} testId={`card-mr-mini-target-${quarter.key}`} />)}
      </div>
      <div className="mmd-row">
        {quarters.map((quarter) => achievedCard(quarter.key, `${quarter.key.toUpperCase()} Achieved Target`, quarter, `card-mr-mini-achieved-${quarter.key}`))}
      </div>
      <section className="mmd-annual" aria-label={`Financial year ${shownYear}`} data-testid="card-mr-mini-annual">
        <Card icon={Target} label="Sales Target" value={data ? target(data.annual.target) : '—'} testId="card-mr-mini-target-annual" />
        {achievedCard('annual', 'Achieved', data?.annual, 'card-mr-mini-achieved-annual')}
        <div className="mmd-annual__year"><strong>{shownYear}</strong><span>Financial year</span></div>
      </section>
    </div>}
  </div>;
}

export default function MRMiniDashboard() {
  const session = useAdminSession();
  const allowed = session.status === 'authenticated' && canReadResource(session.user, 'report_mr_dashboard');
  return <AdminLayout title={REPORT_NAME}>{allowed
    ? <Dashboard key={`${session.user.id}/${sessionEpoch()}`} />
    : <section className="admin-panel report-state" role="alert">Access denied</section>}</AdminLayout>;
}
