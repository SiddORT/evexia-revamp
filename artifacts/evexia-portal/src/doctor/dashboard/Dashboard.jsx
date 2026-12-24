import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'wouter';
import { Activity, CalendarDays, ClipboardList, Package, RotateCcw, Stethoscope, Users } from 'lucide-react';
import { getDoctorDashboard, getDoctorDashboardDetails } from '../myday/dashboardApi.js';
import './dashboard.css';
import useDashboardEntrance from '../../components/dashboard/useDashboardEntrance.js';
import '../../components/dashboard/surface.css';

const PERIODS = [
  ['30d', '30 days'],
  ['3m', '3 months'],
  ['12m', '12 months'],
  ['custom', 'Custom'],
];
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
const MAX_CUSTOM_DAYS = 1096;
const MIN_CUSTOM_DATE = '1900-01-01';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const number = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
const errorMessage = (error, fallback) => typeof error?.message === 'string' ? error.message : fallback;

function todayIstIso() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function shiftIsoDate(iso, deltaDays) {
  const parsed = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed + deltaDays * 86400000).toISOString().slice(0, 10);
}

function validateCustomRange(start, end, today) {
  if (!start || !end) return 'Choose both a start date and an end date.';
  if (!ISO_DATE.test(start) || !ISO_DATE.test(end)) return 'Enter valid calendar dates.';
  if (start < MIN_CUSTOM_DATE) return 'Start date must be on or after 1900-01-01.';
  if (start > end) return 'Start date must be on or before the end date.';
  if (end > today) return 'End date cannot be in the future.';
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
  if (days > MAX_CUSTOM_DAYS) return 'Custom range cannot exceed 3 years (1,096 days).';
  return '';
}

function niceScale(maxValue) {
  if (maxValue <= 0) return { yMax: 4, ticks: [0, 1, 2, 3, 4] };
  if (maxValue <= 4) return { yMax: 4, ticks: [0, 1, 2, 3, 4] };
  const rawStep = maxValue / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const residual = rawStep / magnitude;
  const niceFactor = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 2.5 ? 2.5 : residual <= 5 ? 5 : 10;
  const step = Math.max(1, Math.ceil(niceFactor * magnitude));
  const yMax = step * 4;
  return { yMax, ticks: [0, step, step * 2, step * 3, yMax] };
}

function Skeleton() {
  return <div className="dsh-skeleton" role="status" aria-label="Loading Dashboard">
    <div className="dsh-skeleton__metrics">
      <span /><span /><span /><span /><span /><span />
    </div>
    <div className="dsh-skeleton__hero" />
    <div className="dsh-skeleton__grid">
      <span /><span />
    </div>
  </div>;
}

function Metric({ label, value, previous, icon: Icon, context, detail }) {
  const now = number(value);
  const before = number(previous);
  const delta = now != null && before != null ? now - before : null;
  const deltaText = delta == null ? null : delta > 0 ? `+${delta.toLocaleString()}` : delta.toLocaleString();
  return <article className="mrw-card dsh-metric" data-testid={`metric-${label.toLowerCase().replaceAll(' ', '-')}`}>
    <div className="dsh-metric__top">
      <span className="dsh-metric__label">{label}</span>
      <span className="dsh-metric__icon"><Icon size={16} aria-hidden="true" /></span>
    </div>
    <strong className="dsh-metric__value">{now == null ? '—' : now.toLocaleString()}</strong>
    <div className="dsh-metric__foot">
      {detail ? <span className="dsh-metric__detail">{detail}</span>
        : context ? <span className="dsh-metric__context">{context}</span> : null}
      {before != null && <span className="dsh-metric__compare">
        Prev <b>{before.toLocaleString()}</b>
        {deltaText && <em className={`dsh-metric__delta${delta > 0 ? ' is-up' : delta < 0 ? ' is-down' : ''}`}>{deltaText}</em>}
      </span>}
    </div>
  </article>;
}

function Panel({ title, eyebrow, meta, children, className = '', testId }) {
  return <section className={`mrw-card dsh-panel ${className}`} aria-label={title} data-testid={testId}>
    <header className="dsh-panel__head">
      <div className="dsh-panel__titles">
        {eyebrow && <p className="dsh-eyebrow">{eyebrow}</p>}
        <h2>{title}</h2>
      </div>
      {meta && <div className="dsh-panel__meta">{meta}</div>}
    </header>
    {children}
  </section>;
}

function RegistrationLineChart({ title, items, selected, onSelect, kind, emptyText }) {
  const gradientId = useId();
  const [hoveredBucket, setHoveredBucket] = useState(null);
  const cleanItems = Array.isArray(items)
    ? items.filter((item) => item && typeof item.bucket === 'string' && number(item.count) != null)
    : [];
  if (!cleanItems.length) return <p className="dsh-empty" role="status">{emptyText}</p>;

  const width = 880;
  const height = 216;
  const pad = { top: 18, right: 22, bottom: 34, left: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxCount = Math.max(0, ...cleanItems.map((item) => item.count));
  const { yMax, ticks } = niceScale(maxCount);
  const count = cleanItems.length;

  const points = cleanItems.map((item, index) => {
    const x = count === 1 ? pad.left + plotW / 2 : pad.left + (index / (count - 1)) * plotW;
    const y = pad.top + plotH - (item.count / yMax) * plotH;
    return { ...item, label: item.label || item.bucket, x, y, index };
  });

  const linePath = points.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`).join(' ');
  const baselineY = pad.top + plotH;
  const areaPath = count === 1
    ? ''
    : `${linePath} L ${points[count - 1].x.toFixed(2)} ${baselineY.toFixed(2)} L ${points[0].x.toFixed(2)} ${baselineY.toFixed(2)} Z`;

  const labelStep = count <= 10 ? 1 : Math.ceil(count / 7);
  const xLabels = points.filter((_, idx) => idx === 0 || idx === count - 1 || idx % labelStep === 0);
  // Avoid collision when the last tick is very close to the previous sampled tick.
  const filteredXLabels = xLabels.filter((pt, idx, arr) => {
    if (idx === arr.length - 2 && arr.length > 2) {
      const last = arr[arr.length - 1];
      return last.x - pt.x >= 44;
    }
    return true;
  });

  const activePoint = points.find((pt) => pt.bucket === hoveredBucket)
    || (selected?.kind === kind ? points.find((pt) => pt.bucket === selected.bucket) : null);

  const minChartWidth = count > 18 ? Math.max(540, count * 20) : undefined;

  return <div className="dsh-line-wrap" data-testid={`chart-${kind}`}>
    <div className="dsh-line-readout" aria-live="polite">
      {activePoint ? <>
        <span className="dsh-line-readout__label">{activePoint.label}</span>
        <strong className="dsh-line-readout__value">
          {activePoint.count.toLocaleString()} {activePoint.count === 1 ? 'registration' : 'registrations'}
        </strong>
      </> : <span className="dsh-line-readout__idle">
        Peak: <strong>{maxCount.toLocaleString()}</strong> in a single {count > 1 && cleanItems[0].end !== cleanItems[0].start ? 'interval' : 'period'}
      </span>}
    </div>
    <div className="dsh-line-scroll" role="region" aria-label={`${title} line chart`} tabIndex={0}>
      <div className="dsh-line-stage" style={{
        aspectRatio: `${width} / ${height}`,
        minWidth: minChartWidth ? `${minChartWidth}px` : undefined,
      }}>
        <svg viewBox={`0 0 ${width} ${height}`} className="dsh-line-svg" aria-hidden="true">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--drw-sky, #3b82f6)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--drw-sky, #3b82f6)" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {ticks.map((tick) => {
            const y = pad.top + plotH - (tick / yMax) * plotH;
            return <g key={tick}>
              <line x1={pad.left} y1={y} x2={width - pad.right} y2={y}
                className={tick === 0 ? 'dsh-line-axis' : 'dsh-line-grid'} />
              <text x={pad.left - 8} y={y + 3.5} textAnchor="end" className="dsh-line-ytick">
                {tick.toLocaleString()}
              </text>
            </g>;
          })}
          {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} className="dsh-line-area" />}
          {count > 1 && <path d={linePath} className="dsh-line-path" />}
          {activePoint && <line x1={activePoint.x} y1={pad.top} x2={activePoint.x} y2={baselineY} className="dsh-line-guide" />}
          {filteredXLabels.map((pt) => <text key={pt.bucket} x={pt.x} y={height - 10}
            textAnchor={count === 1 ? 'middle' : pt.index === 0 ? 'start' : pt.index === count - 1 ? 'end' : 'middle'}
            className="dsh-line-xtick">{pt.label}</text>)}
        </svg>
        <div className="dsh-line-points">
          {points.map((pt) => {
            const isSelected = selected?.kind === kind && selected.bucket === pt.bucket;
            const isHovered = hoveredBucket === pt.bucket;
            return <button
              key={pt.bucket}
              type="button"
              className={`dsh-line-point${isSelected ? ' is-selected' : ''}${isHovered ? ' is-hovered' : ''}${pt.count > 0 ? ' has-value' : ''}`}
              style={{ left: `${(pt.x / width) * 100}%`, top: `${(pt.y / height) * 100}%` }}
              aria-label={`${pt.label}: ${pt.count.toLocaleString()} ${pt.count === 1 ? 'patient' : 'patients'}`}
              aria-pressed={isSelected}
              onMouseEnter={() => setHoveredBucket(pt.bucket)}
              onMouseLeave={() => setHoveredBucket((cur) => cur === pt.bucket ? null : cur)}
              onFocus={() => setHoveredBucket(pt.bucket)}
              onBlur={() => setHoveredBucket((cur) => cur === pt.bucket ? null : cur)}
              onClick={() => onSelect(kind, pt.bucket, pt.label)}
              data-testid={`button-dashboard-detail-${kind}-${pt.bucket}`}
            >
              <span className="dsh-line-point__dot" aria-hidden="true" />
            </button>;
          })}
        </div>
      </div>
    </div>
  </div>;
}

function Distribution({ title, items, selected, onSelect, kind, emptyText, interactive = true, variant = 'bars' }) {
  const cleanItems = Array.isArray(items) ? items.filter((item) => item && typeof item.bucket === 'string' && number(item.count) != null) : [];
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
    </div>;
  }

  if (variant === 'trend') {
    return <div className="dsh-distribution" data-testid={`chart-${kind}`}>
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

function DetailPanel({ selected, query, onClose }) {
  const [state, setState] = useState({ loading: true, items: [], hasMore: false, error: '' });
  const sectionRef = useRef(null);

  useEffect(() => {
    if (!selected) return undefined;
    const controller = new AbortController();
    setState({ loading: true, items: [], hasMore: false, error: '' });
    const range = query.period === 'custom' ? { start: query.start, end: query.end } : undefined;
    getDoctorDashboardDetails(query.period, selected.kind, selected.bucket, controller.signal, range)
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
  }, [query.period, query.start, query.end, selected?.kind, selected?.bucket]);

  useEffect(() => {
    if (selected && sectionRef.current) {
      sectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selected?.kind, selected?.bucket]);

  if (!selected) return null;
  const title = selected.label || selected.bucket;
  return <section ref={sectionRef} className="mrw-card dsh-details" aria-live="polite" aria-label={`${title} patient details`} data-testid="section-dashboard-details">
    <div className="dsh-details__head">
      <div><p className="dsh-eyebrow">Assigned patients</p><h2>{title}</h2></div>
      <button type="button" className="admin-button admin-button--secondary" onClick={onClose} data-testid="button-close-dashboard-details">Close</button>
    </div>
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
  const today = todayIstIso();
  const [periodMode, setPeriodMode] = useState('30d');
  const [applied, setApplied] = useState({ period: '30d', start: '', end: '' });
  const [draftStart, setDraftStart] = useState(() => shiftIsoDate(today, -29));
  const [draftEnd, setDraftEnd] = useState(() => today);
  const [rangeError, setRangeError] = useState('');
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    if (!authorized) return undefined;
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: '' }));
    const range = applied.period === 'custom' ? { start: applied.start, end: applied.end } : undefined;
    getDoctorDashboard(applied.period, controller.signal, range)
      .then((data) => { if (!controller.signal.aborted) setState({ loading: false, data, error: '' }); })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ loading: false, data: null, error: errorMessage(error, 'Dashboard data could not be loaded.') });
      });
    return () => controller.abort();
  }, [authorized, applied.period, applied.start, applied.end, attempt]);

  useEffect(() => { setSelected(null); }, [applied.period, applied.start, applied.end]);

  const data = state.data;
  const entering = useDashboardEntrance(Boolean(data));
  const coverage = data?.coverage || {};
  const summary = data?.summary || {};
  const periodLabel = data?.period?.label || PERIODS.find(([key]) => key === applied.period)?.[1];
  const periodStart = data?.period?.start;
  const periodEndTime = data?.period?.end ? Date.parse(`${data.period.end}T00:00:00Z`) - 86400000 : NaN;
  const periodEnd = Number.isFinite(periodEndTime) ? new Date(periodEndTime).toISOString().slice(0, 10) : '';

  const selectPeriod = (key) => {
    setRangeError('');
    setPeriodMode(key);
    if (key === 'custom') {
      if (applied.period === 'custom' && applied.start && applied.end) {
        setDraftStart(applied.start);
        setDraftEnd(applied.end);
      } else if (periodStart && periodEnd) {
        setDraftStart(periodStart);
        setDraftEnd(periodEnd);
      }
      return;
    }
    setApplied({ period: key, start: '', end: '' });
  };

  const applyCustomRange = (event) => {
    event.preventDefault();
    const message = validateCustomRange(draftStart, draftEnd, today);
    if (message) {
      setRangeError(message);
      return;
    }
    setRangeError('');
    const unchanged = applied.period === 'custom' && applied.start === draftStart && applied.end === draftEnd;
    setApplied({ period: 'custom', start: draftStart, end: draftEnd });
    if (unchanged) setAttempt((n) => n + 1);
  };

  const choose = (kind, bucket, label) => {
    const source = kind === 'registrations' ? data?.registrations?.current?.find((row) => row.start === bucket)
      : kind === 'allergyTests' ? data?.allergyActivity?.current?.find((row) => row.start === bucket)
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
    summary.allergyTests?.available && coverage.allergyTests?.available && { label: 'Allergy tests', value: summary.allergyTests.current, previous: summary.allergyTests.previous, context: 'Selected period', icon: Stethoscope },
    summary.orders?.available && coverage.orders?.available && { label: 'Orders', value: summary.orders.current, previous: summary.orders.previous, context: 'Counts only', icon: Package },
  ].filter(Boolean);

  const availableSections = COVERAGE_LABELS.filter(([key]) => coverage[key]?.available === true);
  const unavailableSections = COVERAGE_LABELS.filter(([key]) => coverage[key]?.available === false).map(([, label]) => label);
  const registrationTotal = number(summary.registrations?.current);

  return <div className={`dsh dbx${entering ? ' dbx-enter' : ''}`} data-testid="page-doctor-dashboard">
    <div className="admin-page-head dsh-head">
      <div className="dsh-head__title">
        <p className="dsh-eyebrow">Practice overview</p>
        <h1 tabIndex={-1}>Dashboard</h1>
      </div>
      <div className="dsh-controls">
        <div className="dsh-periods" role="group" aria-label="Dashboard reporting period">
          {PERIODS.map(([key, label]) => <button key={key} type="button" aria-pressed={periodMode === key} disabled={state.loading}
            onClick={() => selectPeriod(key)} data-testid={`button-dashboard-period-${key}`}>{label}</button>)}
        </div>
        <button type="button" className="admin-button admin-button--secondary" onClick={() => setAttempt((n) => n + 1)}
          disabled={state.loading} data-testid="button-refresh-dashboard"><RotateCcw size={15} aria-hidden="true" /> Refresh</button>
      </div>
    </div>

    {periodMode === 'custom' && <form className="mrw-card dsh-custom-range" onSubmit={applyCustomRange} noValidate data-testid="form-dashboard-custom-range">
      <div className="dsh-custom-range__fields">
        <label className="dsh-custom-range__field">
          <span>From</span>
          <input type="date" value={draftStart} min={MIN_CUSTOM_DATE} max={today}
            onChange={(event) => { setDraftStart(event.target.value); setRangeError(''); }}
            disabled={state.loading} data-testid="input-dashboard-custom-start" />
        </label>
        <label className="dsh-custom-range__field">
          <span>To</span>
          <input type="date" value={draftEnd} min={MIN_CUSTOM_DATE} max={today}
            onChange={(event) => { setDraftEnd(event.target.value); setRangeError(''); }}
            disabled={state.loading} data-testid="input-dashboard-custom-end" />
        </label>
        <button type="submit" className="admin-button admin-button--primary dsh-custom-range__apply"
          disabled={state.loading} data-testid="button-dashboard-custom-apply">Apply range</button>
      </div>
      {rangeError && <p className="dsh-custom-range__error" role="alert" data-testid="status-dashboard-custom-error">{rangeError}</p>}
    </form>}

    {state.loading && !data && <Skeleton />}
    {state.loading && data && <p className="dsh-refreshing" role="status">Updating practice overview…</p>}
    {state.error && <section className="mrw-card dsh-error" role="alert" data-testid="status-dashboard-error">
      <strong>Dashboard unavailable</strong><p>{state.error}</p>
      <button type="button" className="admin-button admin-button--secondary" onClick={() => setAttempt((n) => n + 1)} data-testid="button-retry-dashboard">Retry</button>
    </section>}

    {data && <div className="dsh-content">
      <div className="dsh-period-bar">
        <p className="dsh-period-note" data-testid="text-dashboard-period">
          <strong>{periodLabel}</strong>
          {periodStart && periodEnd && <span>{periodStart} to {periodEnd}</span>}
        </p>
      </div>

      {metrics.length > 0 && <section className="dsh-metrics" data-count={metrics.length} aria-label="Practice summary" data-testid="section-dashboard-summary">
        {metrics.map((metric) => <Metric key={metric.label} {...metric} />)}
      </section>}

      {availableSections.length > 0 && unavailableSections.length > 0 && <p className="dsh-partial-notice" role="status" data-testid="status-dashboard-partial">
        Some Dashboard sections are unavailable for this period: {unavailableSections.join(', ')}.
      </p>}

      <div className="dsh-grid">
        {coverage.registrations?.available && <Panel
          title="Patient registrations"
          eyebrow="New assignments"
          className="dsh-panel--wide dsh-panel--trend"
          meta={registrationTotal != null && <span className="dsh-panel__stat">Total <strong>{registrationTotal.toLocaleString()}</strong></span>}
          testId="section-dashboard-registrations"
        >
          <RegistrationLineChart
            title="Registrations by period"
            items={(data.registrations?.current || []).map((row) => ({ ...row, bucket: row.start }))}
            kind="registrations"
            selected={selected}
            onSelect={choose}
            emptyText="No registration activity is available for this period."
          />
        </Panel>}

        {coverage.response?.available && <Panel title="Patient response" eyebrow="Current status" testId="section-dashboard-response">
          {summary.responseHealth?.available && <div className="dsh-response-summary" data-testid="text-dashboard-response-summary">
            {RESPONSE.map(([key, label]) => {
              const value = number(summary.responseHealth[key]);
              return value == null ? null : <button type="button" key={key}
                aria-pressed={selected?.kind === 'response' && selected.bucket === key}
                onClick={() => onDetail('response', key, label)}
                data-testid={`button-dashboard-response-${key}`}><span>{label}</span><strong>{value.toLocaleString()}</strong></button>;
            })}
          </div>}
          <Distribution title="Response status breakdown" items={RESPONSE.map(([bucket, label]) => ({ bucket, label, count: number(data.responseHealth?.[bucket]) })).filter((item) => item.count != null)}
            kind="response" selected={selected} onSelect={choose} variant="donut" emptyText="Response status counts are not available." />
        </Panel>}

        {coverage.followUps?.available && <Panel title="Follow-up outcomes" eyebrow="Selected period" testId="section-dashboard-followups">
          <Distribution title="Follow-up outcomes" items={(data.followUpOutcomes?.current || [])
            .filter((item) => FOLLOW_UP_STATUSES.includes(item.status)).map((item) => ({ bucket: item.status, label: item.status, count: item.count }))}
            kind="followUps" selected={selected} onSelect={choose} emptyText="No follow-up outcomes are available for this period." />
        </Panel>}

        {coverage.allergyTests?.available && <Panel title="Allergy test activity" eyebrow="Scheduled activity" testId="section-dashboard-allergy-tests">
          <Distribution title="Allergy test activity" items={(data.allergyActivity?.current || []).map((row) => ({ ...row, bucket: row.start }))}
            kind="allergyTests" selected={selected} onSelect={choose} variant="trend" emptyText="No allergy test activity is available for this period." />
        </Panel>}

        {coverage.orders?.available && <Panel title="Orders by type" eyebrow="Current period" testId="section-dashboard-orders">
          <Distribution title="Orders by type" items={(data.ordersByType || []).map((row) => ({ bucket: row.type, label: row.type, count: row.count }))}
            kind="orders" selected={null} onSelect={() => {}} interactive={false} emptyText="No order activity is available for this period." />
          <p className="dsh-footnote">Order records are shown as a summary only.</p>
        </Panel>}

        {coverage.demographics?.available && <Panel title="Assigned patient profile" eyebrow="Demographics" className="dsh-panel--wide" testId="section-dashboard-demographics">
          <div className="dsh-demographics">
            <div className="dsh-demographics__col">
              <h3>Age</h3>
              <Distribution title="Patients by age bracket" items={(data.demographics?.age || []).map((row) => ({ bucket: row.bucket, label: row.bucket, count: row.count }))}
                kind="age" selected={selected} onSelect={choose} emptyText="Age data is not available." />
            </div>
            <div className="dsh-demographics__col dsh-demographics__col--split">
              <h3>Gender</h3>
              <Distribution title="Patients by gender" items={(data.demographics?.gender || []).filter((row) => GENDER_LABELS.includes(row.bucket)).map((row) => ({
                bucket: row.bucket,
                label: row.bucket === 'unknown' ? 'Unknown / not recorded' : row.bucket,
                count: row.count,
                interactive: row.bucket !== 'unknown',
              }))}
                kind="gender" selected={selected} onSelect={choose} variant="donut" emptyText="Gender data is not available." />
            </div>
          </div>
        </Panel>}
      </div>

      <DetailPanel selected={selected} query={applied} onClose={() => setSelected(null)} />

      {!availableSections.length &&
        <div className="mrw-card dsh-unavailable" role="status" data-testid="status-dashboard-no-sections">
          <strong>Practice overview is not available yet</strong><p>Dashboard sections could not be verified for this reporting period. This does not indicate zero activity.</p>
        </div>}

      <p className="dsh-footnote">Only sections verified as available are shown. Unavailable data is not represented as zero.</p>
    </div>}
  </div>;
}
