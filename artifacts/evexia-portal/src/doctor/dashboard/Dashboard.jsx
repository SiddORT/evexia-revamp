import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { Activity, CalendarDays, ClipboardList, RotateCcw, Users } from 'lucide-react';
import { getDoctorDashboard, getDoctorDashboardDetails } from '../myday/dashboardApi.js';
import './dashboard.css';

const PERIODS = [['30d', '30 days'], ['3m', '3 months'], ['12m', '12 months']];
const RESPONSE = [
  ['responding', 'Responding'],
  ['atRisk', 'At risk'],
  ['notResponding', 'Not responding'],
  ['unrecorded', 'Not recorded'],
];
const FOLLOW_UP_STATUSES = ['Scheduled', 'Completed', 'Cancelled', 'Missed'];
const GENDER_LABELS = ['male', 'female', 'other', 'prefer not to say', 'unknown'];
const COVERAGE_LABELS = [
  ['registrations', 'Registrations'],
  ['response', 'Patient response'],
  ['followUps', 'Follow-ups'],
  ['allergyTests', 'Allergy tests'],
  ['demographics', 'Demographics'],
  ['orders', 'Orders'],
];
const number = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
const errorMessage = (error, fallback) => typeof error?.message === 'string' ? error.message : fallback;

function Skeleton() {
  return <div className="dsh-skeleton" role="status" aria-label="Loading Dashboard">
    <span /><span /><span /><span /><span /><span />
  </div>;
}

function Metric({ label, value, previous, icon: Icon, context, detail }) {
  const now = number(value);
  const before = number(previous);
  return <article className="mrw-card dsh-metric" data-testid={`metric-${label.toLowerCase().replaceAll(' ', '-')}`}>
    <span className="dsh-metric__icon"><Icon size={17} aria-hidden="true" /></span>
    <span className="dsh-metric__label">{label}</span>
    <strong className="dsh-metric__value">{now == null ? '—' : now.toLocaleString()}</strong>
    {context && <span className="dsh-metric__context">{context}</span>}
    {detail && <span className="dsh-metric__detail">{detail}</span>}
    {before != null && <span className="dsh-metric__compare">Previous period <b>{before.toLocaleString()}</b></span>}
  </article>;
}

function Panel({ title, eyebrow, children, className = '', testId }) {
  return <section className={`mrw-card dsh-panel ${className}`} aria-label={title} data-testid={testId}>
    <header className="dsh-panel__head">
      <div>{eyebrow && <p className="dsh-eyebrow">{eyebrow}</p>}<h2>{title}</h2></div>
    </header>
    {children}
  </section>;
}

function Distribution({ title, items, selected, onSelect, kind, emptyText, interactive = true, variant = 'bars' }) {
  const cleanItems = Array.isArray(items) ? items.filter((item) => item && typeof item.bucket === 'string' && number(item.count) != null) : [];
  const hasInteractiveItems = interactive && cleanItems.some((item) => item.interactive !== false);
  if (!cleanItems.length) return <p className="dsh-empty" role="status">{emptyText}</p>;
  const maximum = Math.max(1, ...cleanItems.map((item) => item.count));

  if (variant === 'donut') {
    const total = cleanItems.reduce((sum, item) => sum + BigInt(item.count), 0n);
    const radius = 42;
    const circumference = 2 * Math.PI * radius;
    let offset = 0n;
    return <div className="dsh-distribution dsh-donut-layout" data-testid={`chart-${kind}`}>
      <div className="dsh-donut">
        <svg viewBox="0 0 100 100" role="img" className="dsh-donut__svg"
          aria-label={`${title}. ${total.toLocaleString()} total${total === 0n ? '; all category counts are zero' : ''}. See the category legend for exact counts.`}>
          <circle cx="50" cy="50" r={radius} className="dsh-donut__base" />
          {total > 0n && cleanItems.map((item, index) => {
            const count = BigInt(item.count);
            const fraction = Number(count * 1000000000n / total) / 1000000000;
            const segment = <circle key={item.bucket} cx="50" cy="50" r={radius}
              className={`dsh-donut__segment dsh-tone-${index % 6}`}
              strokeDasharray={`${fraction * circumference} ${circumference}`}
              strokeDashoffset={-Number(offset * 1000000000n / total) / 1000000000 * circumference}
              transform="rotate(-90 50 50)" />;
            offset += count;
            return item.count > 0 ? segment : null;
          })}
          <text x="50" y="48" textAnchor="middle" className="dsh-donut__total">{total.toLocaleString()}</text>
          <text x="50" y="61" textAnchor="middle" className="dsh-donut__caption">patients</text>
        </svg>
      </div>
      <ul className="dsh-legend" aria-label={`${title} legend`}>
        {cleanItems.map((item, index) => {
          const label = item.label || item.bucket;
          const rowInteractive = interactive && item.interactive !== false;
          const content = <><i className={`dsh-legend__swatch dsh-tone-${index % 6}`} aria-hidden="true" />
            <span className="dsh-legend__label">{label}</span>
            <strong>{item.count.toLocaleString()}</strong></>;
          return <li key={item.bucket}>
            {rowInteractive ? <button type="button" className="dsh-legend__button"
              aria-label={`${label}: ${item.count.toLocaleString()} patients`}
              aria-pressed={selected?.kind === kind && selected.bucket === item.bucket}
              onClick={() => onSelect(kind, item.bucket, label)}
              data-testid={`button-dashboard-detail-${kind}-${item.bucket}`}>{content}</button>
              : <span className="dsh-legend__static" data-testid={`text-dashboard-distribution-${kind}-${item.bucket}`}>{content}</span>}
          </li>;
        })}
      </ul>
      {hasInteractiveItems && <p className="dsh-chart-hint">Select a category to view the assigned patients.</p>}
    </div>;
  }

  if (variant === 'trend') {
    return <div className="dsh-distribution" data-testid={`chart-${kind}`}>
      {hasInteractiveItems && <p className="dsh-chart-hint">Select a period to view the assigned patients.</p>}
      <div className="dsh-trend-scroll" role="region" aria-label={`${title} bar chart`} tabIndex={0}>
        <div className="dsh-trend">
          {cleanItems.map((item) => {
            const label = item.label || item.bucket;
            const rowInteractive = interactive && item.interactive !== false;
            const style = { '--dsh-bar-height': `${Math.max(2, item.count / maximum * 100)}%` };
            const content = <>
              <strong className="dsh-trend__count">{item.count.toLocaleString()}</strong>
              <span className="dsh-trend__plot" aria-hidden="true"><i style={style} /></span>
              <span className="dsh-trend__label" title={label}>{label}</span>
            </>;
            return <div className="dsh-trend__item" key={item.bucket}>
              {rowInteractive ? <button type="button" className="dsh-trend__button"
                aria-label={`${label}: ${item.count.toLocaleString()}`}
                aria-pressed={selected?.kind === kind && selected.bucket === item.bucket}
                onClick={() => onSelect(kind, item.bucket, label)}
                data-testid={`button-dashboard-detail-${kind}-${item.bucket}`}>{content}</button>
                : <div className="dsh-trend__button dsh-trend__static"
                  data-testid={`text-dashboard-distribution-${kind}-${item.bucket}`}>{content}</div>}
            </div>;
          })}
        </div>
      </div>
    </div>;
  }

  return <div className="dsh-distribution" data-testid={`chart-${kind}`}>
    {hasInteractiveItems && <p className="dsh-chart-hint">Select a row to view the assigned patients.</p>}
    <ul className="dsh-bars" aria-label={title}>
      {cleanItems.map((item) => {
        const label = item.label || item.bucket;
        const rowInteractive = interactive && item.interactive !== false;
        return <li className="dsh-bar-row" key={item.bucket}>
          {rowInteractive ? <button type="button" className="dsh-bar-row__button" aria-pressed={selected?.kind === kind && selected.bucket === item.bucket}
            onClick={() => onSelect(kind, item.bucket, label)} data-testid={`button-dashboard-detail-${kind}-${item.bucket}`}>
              <span className="dsh-bar-row__label">{label}</span>
              <span className="dsh-bar-row__track" aria-hidden="true"><i style={{ width: `${Math.max(2, item.count / maximum * 100)}%` }} /></span>
              <strong className="dsh-bar-row__count">{item.count.toLocaleString()}</strong>
            </button> : <div className="dsh-bar-row__button dsh-bar-row__static" data-testid={`text-dashboard-distribution-${kind}-${item.bucket}`}>
              <span className="dsh-bar-row__label">{label}</span>
              <span className="dsh-bar-row__track" aria-hidden="true"><i style={{ width: `${Math.max(2, item.count / maximum * 100)}%` }} /></span>
              <strong className="dsh-bar-row__count">{item.count.toLocaleString()}</strong>
            </div>}
        </li>;
      })}
    </ul>
  </div>;
}

function DetailPanel({ selected, period, onClose }) {
  const [state, setState] = useState({ loading: true, items: [], hasMore: false, error: '' });
  useEffect(() => {
    if (!selected) return undefined;
    const controller = new AbortController();
    setState({ loading: true, items: [], hasMore: false, error: '' });
    getDoctorDashboardDetails(period, selected.kind, selected.bucket, controller.signal)
      .then((reply) => {
        if (!controller.signal.aborted) setState({
          loading: false,
          items: Array.isArray(reply?.items) ? reply.items : [],
          hasMore: Boolean(reply?.hasMore),
          error: '',
        });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ loading: false, items: [], hasMore: false, error: errorMessage(error, 'Patient details could not be loaded.') });
      });
    return () => controller.abort();
  }, [period, selected?.kind, selected?.bucket]);

  if (!selected) return null;
  const title = selected.label || selected.bucket;
  return <section className="mrw-card dsh-details" aria-live="polite" aria-label={`${title} patient details`} data-testid="section-dashboard-details">
    <div className="dsh-details__head"><div><p className="dsh-eyebrow">Assigned patients</p><h2>{title}</h2></div>
      <button type="button" className="admin-button admin-button--secondary" onClick={onClose} data-testid="button-close-dashboard-details">Close</button></div>
    {state.loading ? <p className="dsh-detail-message" role="status">Loading patient details…</p>
      : state.error ? <p className="dsh-detail-message dsh-detail-message--error" role="alert">{state.error}</p>
        : state.items.length === 0 ? <p className="dsh-detail-message" role="status">No patient records are available for this selection.</p>
          : <ul className="dsh-patient-list">{state.items.map((patient, index) => {
            const id = patient.patientId;
            return <li key={patient.id || id || `${patient.patientCode}-${index}`} data-testid={`row-dashboard-patient-${patient.id || id || index}`}>
              <div className="dsh-patient-list__identity">
                <div className="dsh-patient-list__links">
                  {id ? <Link href={`/doctor/patients/${id}/360`} data-testid={`link-dashboard-patient-${id}`}>{patient.patientName || 'Patient'}</Link>
                    : <strong>{patient.patientName || 'Patient'}</strong>}
                  {selected.kind === 'allergyTests' && patient.id && <Link className="dsh-patient-list__test-link"
                    href={`/doctor/allergy-tests/${patient.id}`} data-testid={`link-dashboard-allergy-test-${patient.id}`}>View allergy test</Link>}
                </div>
                {patient.patientCode && <span>{patient.patientCode}</span>}
              </div>
              <span className="dsh-patient-list__meta">{[patient.date, patient.time, patient.status, patient.type].filter(Boolean).join(' · ') || 'Assigned patient'}</span>
            </li>;
          })}</ul>}
    {state.hasMore && !state.error && !state.loading && <p className="dsh-detail-message">More records are available beyond this initial list.</p>}
  </section>;
}

export default function Dashboard({ authorized = true }) {
  const [period, setPeriod] = useState('30d');
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    if (!authorized) return undefined;
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: '' }));
    getDoctorDashboard(period, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setState({ loading: false, data, error: '' }); })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ loading: false, data: null, error: errorMessage(error, 'Dashboard data could not be loaded.') });
      });
    return () => controller.abort();
  }, [authorized, period, attempt]);

  useEffect(() => { setSelected(null); }, [period]);
  const data = state.data;
  const coverage = data?.coverage || {};
  const summary = data?.summary || {};
  const periodLabel = data?.period?.label || PERIODS.find(([key]) => key === period)?.[1];
  const periodStart = data?.period?.start;
  const periodEndTime = data?.period?.end ? Date.parse(`${data.period.end}T00:00:00Z`) - 86400000 : NaN;
  const periodEnd = Number.isFinite(periodEndTime) ? new Date(periodEndTime).toISOString().slice(0, 10) : '';
  const choose = (kind, bucket, label) => {
    const source = kind === 'registrations' ? data?.registrations?.current?.find((row) => row.start === bucket)
      : null;
    setSelected({ kind, bucket, label: source?.label || label || bucket });
  };
  const onDetail = (kind, bucket, label) => setSelected({ kind, bucket, label });
  const metrics = [
    summary.currentPatients?.available && { label: 'Assigned patients', value: summary.currentPatients.count, context: 'Current assignment', icon: Users },
    summary.responseHealth?.available && coverage.response?.available && {
      label: 'Responding patients',
      value: summary.responseHealth.responding,
      context: 'Current response status',
      detail: [
        number(summary.responseHealth.atRisk) != null ? `${summary.responseHealth.atRisk} at risk` : null,
        number(summary.responseHealth.notResponding) != null ? `${summary.responseHealth.notResponding} not responding` : null,
      ].filter(Boolean).join(' · '),
      icon: Activity,
    },
    summary.registrations?.available && coverage.registrations?.available && { label: 'Registrations', value: summary.registrations.current, previous: summary.registrations.previous, context: 'Selected period', icon: CalendarDays },
    summary.followUps?.available && coverage.followUps?.available && { label: 'Follow-ups', value: summary.followUps.current, previous: summary.followUps.previous, context: 'Selected period', icon: ClipboardList },
    summary.allergyTests?.available && coverage.allergyTests?.available && { label: 'Allergy tests', value: summary.allergyTests.current, previous: summary.allergyTests.previous, context: 'Selected period', icon: CalendarDays },
    summary.orders?.available && coverage.orders?.available && { label: 'Orders', value: summary.orders.current, previous: summary.orders.previous, context: 'Selected period · counts only', icon: ClipboardList },
  ].filter(Boolean);
  const availableSections = COVERAGE_LABELS.filter(([key]) => coverage[key]?.available === true);
  const unavailableSections = COVERAGE_LABELS.filter(([key]) => coverage[key]?.available === false).map(([, label]) => label);

  return <div className="dsh" data-testid="page-doctor-dashboard">
    <div className="admin-page-head dsh-head">
      <div><p className="dsh-eyebrow">Practice overview</p><h1 tabIndex={-1}>Dashboard</h1>
        <p className="admin-page-head__description">A clear view of your assigned practice. Daily work stays in <Link href="/doctor/my-day" data-testid="link-dashboard-my-day">My Day</Link>.</p></div>
      <div className="dsh-controls">
        <div className="dsh-periods" role="group" aria-label="Dashboard reporting period">
          {PERIODS.map(([key, label]) => <button key={key} type="button" aria-pressed={period === key} disabled={state.loading}
            onClick={() => setPeriod(key)} data-testid={`button-dashboard-period-${key}`}>{label}</button>)}
        </div>
        <button type="button" className="admin-button admin-button--secondary" onClick={() => setAttempt((n) => n + 1)}
          disabled={state.loading} data-testid="button-refresh-dashboard"><RotateCcw size={15} aria-hidden="true" /> Refresh</button>
      </div>
    </div>

    {state.loading && !data && <Skeleton />}
    {state.loading && data && <p className="dsh-refreshing" role="status">Updating practice overview…</p>}
    {state.error && <section className="mrw-card dsh-error" role="alert" data-testid="status-dashboard-error">
      <strong>Dashboard unavailable</strong><p>{state.error}</p>
      <button type="button" className="admin-button admin-button--secondary" onClick={() => setAttempt((n) => n + 1)} data-testid="button-retry-dashboard">Retry</button>
    </section>}

    {data && <div className="dsh-content">
      <p className="dsh-period-note" data-testid="text-dashboard-period">Reporting period: {periodLabel}{periodStart && periodEnd ? ` · ${periodStart} to ${periodEnd}` : ''}</p>
      {metrics.length > 0 && <section className="dsh-metrics" aria-label="Practice summary" data-testid="section-dashboard-summary">
        {metrics.map((metric) => <Metric key={metric.label} {...metric} />)}
      </section>}
      {availableSections.length > 0 && unavailableSections.length > 0 && <p className="dsh-partial-notice" role="status" data-testid="status-dashboard-partial">
        Some Dashboard sections are unavailable for this period: {unavailableSections.join(', ')}.
      </p>}

      <div className="dsh-grid">
        {coverage.registrations?.available && <Panel title="Patient registrations" eyebrow="New assignments" testId="section-dashboard-registrations">
          <Distribution title="Registrations by period" items={(data.registrations?.current || []).map((row) => ({ ...row, bucket: row.start }))}
            kind="registrations" selected={selected} onSelect={choose} variant="trend" emptyText="No registration activity is available for this period." />
        </Panel>}

        {coverage.response?.available && <Panel title="Patient response" eyebrow="Current status" testId="section-dashboard-response">
          {summary.responseHealth?.available && <div className="dsh-response-summary" data-testid="text-dashboard-response-summary">
            {RESPONSE.map(([key, label]) => {
              const value = number(summary.responseHealth[key]);
              return value == null ? null : <button type="button" key={key} onClick={() => onDetail('response', key, label)}
                data-testid={`button-dashboard-response-${key}`}><span>{label}</span><strong>{value.toLocaleString()}</strong></button>;
            })}
          </div>}
          <Distribution title="Response status breakdown" items={RESPONSE.map(([bucket, label]) => ({ bucket, label, count: number(data.responseHealth?.[bucket]) })).filter((item) => item.count != null)}
            kind="response" selected={selected} onSelect={choose} variant="donut" emptyText="Response status counts are not available." />
        </Panel>}

        {coverage.followUps?.available && <Panel title="Follow-up outcomes" eyebrow="Current and previous period" testId="section-dashboard-followups">
          <Distribution title="Follow-up outcomes" items={(data.followUpOutcomes?.current || [])
            .filter((item) => FOLLOW_UP_STATUSES.includes(item.status)).map((item) => ({ bucket: item.status, label: item.status, count: item.count }))}
            kind="followUps" selected={selected} onSelect={choose} emptyText="No follow-up outcomes are available for this period." />
        </Panel>}

        {coverage.allergyTests?.available && <Panel title="Allergy test activity" eyebrow="Scheduled activity" testId="section-dashboard-allergy-tests">
          <Distribution title="Allergy test activity" items={(data.allergyActivity?.current || []).map((row) => ({ ...row, bucket: row.start }))}
            kind="allergyTests" selected={selected} onSelect={choose} variant="trend" emptyText="No allergy test activity is available for this period." />
        </Panel>}

        {coverage.demographics?.available && <Panel title="Assigned patient profile" eyebrow="Demographics" className="dsh-panel--wide" testId="section-dashboard-demographics">
          <div className="dsh-demographics">
            <div><h3>Age</h3><Distribution title="Patients by age bracket" items={(data.demographics?.age || []).map((row) => ({ bucket: row.bucket, label: row.bucket, count: row.count }))}
              kind="age" selected={selected} onSelect={choose} emptyText="Age data is not available." /></div>
            <div><h3>Gender</h3><Distribution title="Patients by gender" items={(data.demographics?.gender || []).filter((row) => GENDER_LABELS.includes(row.bucket)).map((row) => ({
              bucket: row.bucket,
              label: row.bucket === 'unknown' ? 'Unknown / not recorded' : row.bucket,
              count: row.count,
              interactive: row.bucket !== 'unknown',
            }))}
              kind="gender" selected={selected} onSelect={choose} variant="donut" emptyText="Gender data is not available." /></div>
          </div>
        </Panel>}

        {coverage.orders?.available && <Panel title="Orders by type" eyebrow="Current period" testId="section-dashboard-orders">
          <Distribution title="Orders by type" items={(data.ordersByType || []).map((row) => ({ bucket: row.type, label: row.type, count: row.count }))}
            kind="orders" selected={null} onSelect={() => {}} interactive={false} emptyText="No order activity is available for this period." />
          <p className="dsh-footnote">Order records are shown as a summary only.</p>
        </Panel>}
      </div>
      <DetailPanel selected={selected} period={period} onClose={() => setSelected(null)} />
      {!availableSections.length &&
        <div className="mrw-card dsh-unavailable" role="status" data-testid="status-dashboard-no-sections">
          <strong>Practice overview is not available yet</strong><p>Dashboard sections could not be verified for this reporting period. This does not indicate zero activity.</p>
        </div>}
      <p className="dsh-footnote">Only sections verified as available are shown. Unavailable data is not represented as zero.</p>
    </div>}
  </div>;
}
