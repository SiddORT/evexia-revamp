import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'wouter';
import { getSession, subscribeSession, patient360Request } from '../../auth/adminSession.js';
import { useAdminDateFormatters } from '../admin/adminPreferences.js';
import AllergyFindings from '../scheduling/AllergyFindings.jsx';
import AllergySourceViewer from '../scheduling/AllergySourceViewer.jsx';
import '../scheduling/allergyResults.css';
import '../scheduling/scheduling.css';
import './patient360.css';

const LIMIT = 25;
const MAX_DAYS = 366;
const FAMILIES = [
  ['immunotherapy', 'Immunotherapy'], ['kits', 'Kits'], ['lupin', 'Lupin'], ['spt', 'SPT'],
];
const TABS = [['overview', 'Overview'], ['results', 'Results & reports'], ['episodes', 'Episodes & trends'], ['orders', 'Orders']];
const SOURCE = /^\/api\/v1\/patient-360\/([0-9a-f-]{36})\/(reports\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/source)$/i;

const kolkataToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const shiftDay = (d, n) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const validDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(`${d}T00:00:00Z`))
  && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const daySpan = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;

function elapsed(from) {
  const s = new Date(from); const n = new Date();
  if (Number.isNaN(s.getTime()) || s > n) return '';
  let m = (n.getFullYear() - s.getFullYear()) * 12 + n.getMonth() - s.getMonth();
  if (n.getDate() < s.getDate()) m -= 1;
  if (m < 1) { const d = Math.floor((n - s) / 86400000); return `${d} ${d === 1 ? 'day' : 'days'}`; }
  const y = Math.floor(m / 12), r = m % 12;
  return [y && `${y} ${y === 1 ? 'year' : 'years'}`, r && `${r} ${r === 1 ? 'month' : 'months'}`].filter(Boolean).join(' ');
}

function classify(e) {
  const s = e?.status;
  if (s === 403 || s === 404) return 'restricted';
  if (s === 503) return 'prerequisite';
  return 'error';
}

/** One independently loaded section. Resets for every key change; never reuses prior data. */
function useSection(id, section, params, enabled) {
  const [st, setSt] = useState({ phase: 'idle', data: null, error: null, key: '' });
  const [attempt, setAttempt] = useState(0);
  const pkey = JSON.stringify(params || {});
  const key = `${id}|${section}|${pkey}|${attempt}`;
  useEffect(() => {
    if (!enabled) { setSt({ phase: 'idle', data: null, error: null, key }); return undefined; }
    const ctrl = new AbortController();
    setSt({ phase: 'loading', data: null, error: null, key });
    patient360Request(id, section, { params: JSON.parse(pkey), signal: ctrl.signal })
      .then((data) => { if (!ctrl.signal.aborted) setSt({ phase: 'ready', data, error: null, key }); })
      .catch((e) => { if (!ctrl.signal.aborted && e?.name !== 'AbortError') setSt({ phase: classify(e), data: null, error: e, key }); });
    return () => ctrl.abort();
  }, [id, section, pkey, enabled, attempt, key]);
  const fresh = st.key === key ? st : { phase: enabled ? 'loading' : 'idle', data: null, error: null };
  return { ...fresh, retry: () => setAttempt((n) => n + 1) };
}

function Skeleton({ label, rows = 3 }) {
  return <div className="p360-skel" role="status" aria-label={label}>{Array.from({ length: rows }, (_, i) => <span key={i} />)}</div>;
}

function SectionState({ s, name, testId }) {
  if (s.phase === 'loading' || s.phase === 'idle') return <Skeleton label={`Loading ${name}`} />;
  if (s.phase === 'restricted') return <div className="p360-state" data-testid={`status-${testId}-restricted`}><strong>Not available for this account</strong><span>{name} cannot be shown here. This does not indicate whether records exist.</span><button type="button" className="admin-button admin-button--secondary" onClick={s.retry}>Retry access</button></div>;
  if (s.phase === 'prerequisite') return <div className="p360-state is-warn" role="alert" data-testid={`status-${testId}-unavailable`}><strong>Prerequisite unavailable</strong><span>A source required for {name.toLowerCase()} is currently unavailable.</span>
    <button type="button" className="admin-button admin-button--secondary" onClick={s.retry} data-testid={`button-retry-${testId}`}>Retry</button></div>;
  return <div className="p360-state is-error" role="alert" data-testid={`status-${testId}-error`}><strong>{name} could not load</strong>
    <span>{s.error?.message || 'Request failed.'}{s.error?.code ? ` (${s.error.code})` : ''}</span>
    <button type="button" className="admin-button admin-button--secondary" onClick={s.retry} data-testid={`button-retry-${testId}`}>Retry</button></div>;
}

function Restricted({ name, explanation, testId }) {
  return <div className="p360-state" data-testid={`status-${testId}-restricted`}><strong>{name} restricted</strong>
    <span>{explanation || `${name} are private to the treating doctor workflow and are not shown for this role.`}</span></div>;
}

function Pager({ total, offset, limit, onChange, testId, label }) {
  if (total == null) return <p className="p360-meta">Total not provided.</p>;
  if (total <= limit && offset === 0) return null;
  const pages = Math.max(1, Math.ceil(total / limit)), page = Math.floor(offset / limit) + 1;
  return <nav className="p360-pager" aria-label={`${label} pages`}>
    <button type="button" className="admin-button admin-button--secondary" disabled={page <= 1} onClick={() => onChange(Math.max(0, offset - limit))} data-testid={`button-${testId}-prev`}>Previous</button>
    <span data-testid={`text-${testId}-page`}>Page {page} / {pages} · {total}</span>
    <button type="button" className="admin-button admin-button--secondary" disabled={page >= pages || offset + limit > 1000000} onClick={() => onChange(offset + limit)} data-testid={`button-${testId}-next`}>Next</button>
  </nav>;
}

function SourcePdf({ report }) {
  const [open, setOpen] = useState(false);
  const [st, setSt] = useState({ blob: null, error: '' });
  const [attempt, setAttempt] = useState(0);
  const match = SOURCE.exec(report.sourcePath);
  const patientId = match?.[1];
  const path = match?.[2];
  useEffect(() => {
    if (!open || !path) return undefined;
    const ctrl = new AbortController();
    setSt({ blob: null, error: '' });
    patient360Request(patientId, path, { signal: ctrl.signal })
      .then((b) => { if (!ctrl.signal.aborted) setSt({ blob: b, error: '' }); })
      .catch((e) => { if (!ctrl.signal.aborted && e?.name !== 'AbortError') setSt({ blob: null, error: [403, 404].includes(e?.status) ? 'Source not available for this account.' : e?.message || 'Source could not load.' }); });
    return () => { ctrl.abort(); setSt({ blob: null, error: '' }); };
  }, [open, patientId, path, attempt]);
  if (!path) {
    return report.sourcePath.startsWith('/') && !report.sourcePath.startsWith('/api/')
      ? <Link href={report.sourcePath} className="p360-link" data-testid={`link-report-source-${report.id}`}>Open authorized order details</Link>
      : <span className="p360-meta">Source not viewable here.</span>;
  }
  return <details className="p360-source" onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary data-testid={`button-view-source-${report.id}`}>View original PDF (read-only)</summary>
    {open && (st.error ? <p className="p360-meta" role="alert">{st.error} <button type="button" className="p360-inline" onClick={() => setAttempt((n) => n + 1)}>Retry</button></p>
      : st.blob ? <AllergySourceViewer blob={st.blob} /> : <Skeleton label="Loading source" rows={2} />)}
  </details>;
}

function ReportRow({ r, fmt }) {
  return <li className="p360-report" data-testid={`row-report-${r.id}`}>
    <div className="p360-report__head"><strong>{r.type}</strong><span className="p360-tag">{r.source}</span></div>
    <p className="p360-meta">Recorded {r.recordedAt ? fmt.timestamp(r.recordedAt) : 'Not recorded'} · Source provenance: {r.source}</p>
    <SourcePdf report={r} />
  </li>;
}

function Overview({ identity, fmt, role }) {
  const rows = [
    ['Patient code', identity.code], ['Name', identity.name], ['Gender', identity.gender || 'Not recorded'],
    ['Status', identity.status || 'Not recorded'], ['Date of birth', identity.dateOfBirth ? fmt.date(identity.dateOfBirth) : 'Not recorded'],
    ['Registered (Patient Master)', fmt.timestamp(identity.registeredAt)], ['Registration basis', identity.registrationBasis],
    ['Care start', identity.careStartedAt ? fmt.date(identity.careStartedAt) : 'Not recorded'],
  ];
  return <section className="p360-card" aria-labelledby="p360-ov">
    <h2 id="p360-ov">Overview</h2>
    <dl className="p360-facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className={v === 'Not recorded' ? 'is-missing' : ''}>{v}</dd></div>)}</dl>
    <p className="p360-meta">Factual record summary only. Other sections load separately; {role === 'admin' ? 'private clinical sections are restricted for Admin.' : 'access follows your existing doctor scope.'}</p>
  </section>;
}

function Results({ id, role, fmt }) {
  const admin = role === 'admin';
  const [fo, setFo] = useState(0);
  const [ro, setRo] = useState(0);
  const findings = useSection(id, 'results', { limit: LIMIT, offset: fo }, !admin);
  const reports = useSection(id, 'reports', { limit: LIMIT, offset: ro }, true);
  const f = findings.data, r = reports.data;
  return <div className="p360-stack">
    <section className="p360-card" aria-labelledby="p360-res">
      <h2 id="p360-res">Saved allergy results</h2>
      <p className="p360-meta">Latest saved results per appointment. No revision history is presented.</p>
      {admin ? <Restricted name="Results" testId="results" />
        : findings.phase !== 'ready' ? <SectionState s={findings} name="Results" testId="results" />
        : f.state === 'restricted' ? <Restricted name="Results" testId="results" />
        : !f.items.length ? <div className="p360-state" data-testid="status-results-empty"><strong>No saved results on this page</strong><span>No authorized saved allergy results are present here.</span><Pager total={f.total} offset={f.offset} limit={f.limit} onChange={setFo} testId="results" label="Results" /></div>
        : <><ol className="p360-findings">{f.items.map((x) => <li key={x.appointmentId} className="p360-finding" data-testid={`card-finding-${x.appointmentId}`}>
            <dl className="p360-times">
              <div><dt>Actual clinical test date</dt><dd>Not recorded separately</dd></div>
              <div><dt>Conducted status saved</dt><dd>{x.testRecordedAt ? fmt.timestamp(x.testRecordedAt) : 'Date not recorded'}</dd></div>
              <div><dt>Appointment scheduled (not actual test)</dt><dd>{fmt.timestamp(x.scheduledAt)}</dd></div>
              <div><dt>Results saved</dt><dd>{x.resultsRecordedAt ? fmt.timestamp(x.resultsRecordedAt) : 'Not recorded'}</dd></div>
            </dl>
            <AllergyFindings results={x} />
            <Link href={`/doctor/allergy-tests/${x.appointmentId}/insights`} className="p360-link" data-testid={`link-insights-${x.appointmentId}`}>Source insights</Link>
            {x.reports.length > 0 && <ul className="p360-reports">{x.reports.map((rp) => <ReportRow key={rp.id} r={rp} fmt={fmt} />)}</ul>}
          </li>)}</ol>
          <Pager total={f.total} offset={f.offset} limit={f.limit} onChange={setFo} testId="results" label="Results" /></>}
    </section>
    <section className="p360-card" aria-labelledby="p360-rep">
      <h2 id="p360-rep">Reports</h2>
      {reports.phase !== 'ready' ? <SectionState s={reports} name="Reports" testId="reports" />
        : r.state === 'restricted' ? <Restricted name="Reports" explanation={r.explanation} testId="reports" />
        : <>{r.explanation && <p className="p360-meta">{r.explanation}</p>}
          {!r.items.length ? <div className="p360-state" data-testid="status-reports-empty"><strong>No reports</strong><span>No permitted source reports are recorded.</span></div>
            : <ul className="p360-reports">{r.items.map((rp) => <ReportRow key={rp.id} r={rp} fmt={fmt} />)}</ul>}
          <Pager total={r.total} offset={r.offset} limit={r.limit} onChange={setRo} testId="reports" label="Reports" /></>}
    </section>
  </div>;
}

function FrequencyChart({ data, start, end, fmt }) {
  const days = useMemo(() => {
    const map = new Map(data.map((d) => [d.date, d.count]));
    const n = Math.max(1, daySpan(start, end));
    return Array.from({ length: n }, (_, i) => { const d = shiftDay(start, i); return { date: d, count: map.get(d) || 0 }; });
  }, [data, start, end]);
  const max = Math.max(1, ...days.map((d) => d.count));
  const W = 720, H = 180, bw = W / days.length;
  const ticks = max <= 4 ? Array.from({ length: max + 1 }, (_, i) => i) : [0, Math.round(max / 2), max];
  return <figure className="p360-chart">
    <svg viewBox={`0 0 ${W + 30} ${H + 20}`} role="img" aria-label={`Episode frequency per day, ${fmt.date(start)} to ${fmt.date(end)}, maximum ${max}`}>
      {ticks.map((t) => <g key={t}><line x1="30" x2={W + 30} y1={H - (t / max) * H + 4} y2={H - (t / max) * H + 4} className="p360-grid" />
        <text x="24" y={H - (t / max) * H + 8} textAnchor="end">{t}</text></g>)}
      {days.map((d, i) => d.count > 0 && <rect key={d.date} x={30 + i * bw + bw * 0.1} width={Math.max(1, bw * 0.8)} y={H - (d.count / max) * H + 4} height={(d.count / max) * H} className="p360-bar"><title>{`${fmt.date(d.date)}: ${d.count}`}</title></rect>)}
      <text x="30" y={H + 18}>{fmt.date(start)}</text><text x={W + 30} y={H + 18} textAnchor="end">{fmt.date(end)}</text>
    </svg>
    <details className="p360-alt"><summary>Frequency as table</summary>
      <table className="atr-table"><thead><tr><th scope="col">Date</th><th scope="col">Episodes</th></tr></thead>
        <tbody>{data.length ? data.map((d) => <tr key={d.date}><td>{fmt.date(d.date)}</td><td>{d.count}</td></tr>) : <tr><td colSpan={2}>No episodes in range.</td></tr>}</tbody></table>
    </details>
  </figure>;
}

function SymptomTimeline({ symptoms, fmt }) {
  const [page, setPage] = useState(0);
  const max = Math.max(1, ...symptoms.map((s) => s.count));
  if (!symptoms.length) return <p className="p360-meta">No symptoms recorded in range.</p>;
  return <div className="p360-timeline">
    <p className="p360-meta">Complete-period counts by exact saved symptom wording and occurrence date. No causal relationship is implied.</p>
    <div className="atr-table-scroll" role="region" aria-label="Symptom timeline" tabIndex={0}>
      <table className="atr-table p360-tl"><thead><tr><th scope="col">Occurrence date</th><th scope="col">Saved symptom</th><th scope="col">Episodes</th></tr></thead>
        <tbody>{symptoms.slice(page * LIMIT, (page + 1) * LIMIT).map((s) => <tr key={`${s.date}/${s.name}`}><td>{fmt.date(s.date)}</td><th scope="row">{s.name}</th><td><span className="p360-symptom-count"><span className="p360-symptom-track" aria-hidden="true"><span className="p360-symptom-bar" style={{ width: `${s.count / max * 100}%` }} /></span><span>{s.count}</span></span></td></tr>)}</tbody></table>
    </div>
    <Pager total={symptoms.length} offset={page * LIMIT} limit={LIMIT} onChange={(offset) => setPage(offset / LIMIT)} testId="symptoms" label="Full-period symptom timeline" />
  </div>;
}

function Episodes({ id, role, fmt }) {
  const admin = role === 'admin';
  const today = kolkataToday();
  const [range, setRange] = useState({ start: shiftDay(today, -89), end: today });
  const [draft, setDraft] = useState(range);
  const [offset, setOffset] = useState(0);
  const [err, setErr] = useState('');
  const s = useSection(id, 'episodes', { start: range.start, end: range.end, limit: LIMIT, offset }, !admin);
  function apply(e) {
    e.preventDefault();
    if (!validDay(draft.start) || !validDay(draft.end)) return setErr('Enter valid dates.');
    if (draft.start > draft.end) return setErr('Start must be on or before end.');
    if (daySpan(draft.start, draft.end) > MAX_DAYS) return setErr(`Range is limited to ${MAX_DAYS} days.`);
    setErr(''); setOffset(0); setRange({ ...draft });
  }
  const d = s.data;
  return <section className="p360-card" aria-labelledby="p360-epi">
    <div className="p360-card__head"><h2 id="p360-epi">Episodes & trends</h2>
      {!admin && <Link href="/doctor/episodes" className="p360-link" data-testid="link-episodes">Open Episodes</Link>}</div>
    {admin ? <Restricted name="Episodes" testId="episodes" /> : <>
      <form className="p360-range" onSubmit={apply} noValidate>
        <label>Start<input type="date" value={draft.start} max={today} onChange={(e) => setDraft((x) => ({ ...x, start: e.target.value }))} data-testid="input-episodes-start" /></label>
        <label>End<input type="date" value={draft.end} max={today} onChange={(e) => setDraft((x) => ({ ...x, end: e.target.value }))} data-testid="input-episodes-end" /></label>
        <button type="submit" className="admin-button" data-testid="button-apply-range">Apply</button>
        <button type="button" className="admin-button admin-button--secondary" onClick={() => { const r = { start: shiftDay(today, -89), end: today }; setDraft(r); setRange(r); setOffset(0); setErr(''); }} data-testid="button-reset-range">Past 90 days</button>
        {err && <p className="p360-err" role="alert">{err}</p>}
      </form>
      <p className="p360-meta">Showing {fmt.date(range.start)} – {fmt.date(range.end)} (Asia/Kolkata days). Changes apply only after Apply.</p>
      {s.phase !== 'ready' ? <SectionState s={s} name="Episodes" testId="episodes" />
        : d.state === 'restricted' ? <Restricted name="Episodes" testId="episodes" />
        : <>
          <p className="p360-coverage" data-testid="text-episodes-coverage">{d.coverage}</p>
          <h3 className="p360-h3">Episode frequency (full period)</h3>
          <FrequencyChart data={d.frequency} start={d.start} end={d.end} fmt={fmt} />
          <h3 className="p360-h3">Symptom timeline (full period)</h3>
          <SymptomTimeline key={`${d.start}/${d.end}/${d.total}`} symptoms={d.symptoms} fmt={fmt} />
          <p className="p360-meta">Structured triggers are not recorded. No inferred correlations or diagnoses are shown.</p>
          <h3 className="p360-h3">Saved entries</h3>
          {!d.items.length ? <div className="p360-state" data-testid="status-episodes-empty"><strong>{d.total ? 'No entries on this page' : 'No authorized episodes in range'}</strong><span>Only your own saved observations are included.</span></div>
            : <ol className="p360-entries" start={d.offset + 1}>{d.items.map((e) => <li key={e.id}><details data-testid={`row-episode-${e.id}`}>
              <summary><strong>{fmt.date(e.date)}</strong> <span className="p360-tag">{e.severity}</span> <span>{e.symptoms.map((x) => x.name).join(', ')}</span></summary>
              <dl className="p360-facts">
                <div><dt>Saved</dt><dd>{fmt.timestamp(e.createdAt)}</dd></div>
                <div><dt>Severity</dt><dd>{e.severity}</dd></div>
                <div><dt>Symptoms</dt><dd>{e.symptoms.map((x) => x.name).join(', ')}</dd></div>
                <div><dt>IT reference</dt><dd>{e.itSuborder ? [e.itSuborder.orderNumber, e.itSuborder.suborderId].filter(Boolean).join(' · ') || 'Saved order' : 'None'}</dd></div>
                <div><dt>Notes</dt><dd className={e.notes ? '' : 'is-missing'}>{e.notes || 'None'}</dd></div>
                <div><dt>Triggers</dt><dd className="is-missing">Not recorded</dd></div>
                {e.imageIds?.length > 0 && <div><dt>Photos</dt><dd>{e.imageIds.length} private {e.imageIds.length === 1 ? 'photo' : 'photos'}, viewable in Episodes</dd></div>}
              </dl></details></li>)}</ol>}
          <Pager total={d.total} offset={d.offset} limit={d.limit} onChange={setOffset} testId="episodes" label="Episodes" />
        </>}
    </>}
  </section>;
}

function OrderFamily({ id, family, label, role, fmt }) {
  const [offset, setOffset] = useState(0);
  const s = useSection(id, 'orders', { family, limit: LIMIT, offset }, true);
  const d = s.data;
  return <section className="p360-card" aria-labelledby={`p360-o-${family}`}>
    <div className="p360-card__head"><h3 id={`p360-o-${family}`}>{label}</h3>
      {offset > 0 && <button type="button" className="p360-inline" onClick={() => setOffset(0)} data-testid={`button-reset-${family}`}>First page</button>}</div>
    {s.phase !== 'ready' ? <SectionState s={s} name={`${label} orders`} testId={`orders-${family}`} />
      : d.state === 'restricted' ? <Restricted name={`${label} orders`} explanation={d.explanation} testId={`orders-${family}`} />
      : d.state === 'unavailable' ? <div className="p360-state is-warn" data-testid={`status-orders-${family}-unavailable`}><strong>Unavailable</strong><span>{d.explanation}</span></div>
      : <>{d.explanation && <p className="p360-meta">{d.explanation}</p>}
        {!d.items.length ? <div className="p360-state" data-testid={`status-orders-${family}-empty`}><strong>No orders</strong><span>No saved {label} orders include this patient.</span></div>
          : <div className="atr-table-scroll" role="region" aria-label={`${label} orders`} tabIndex={0}><table className="atr-table">
            <thead><tr><th scope="col">Order</th><th scope="col">Order date</th><th scope="col">Status</th><th scope="col">Patient membership / SUBs</th><th scope="col">Delivery facts</th><th scope="col">Report</th>{role === 'admin' && <th scope="col">Details</th>}</tr></thead>
            <tbody>{d.items.map((o) => <tr key={`${o.id}/${o.identifiers.join('|')}`} data-testid={`row-order-${o.id}`}>
              <td>{o.number}</td><td>{o.date ? fmt.date(o.date) : 'Date not recorded'}</td><td>{o.status}</td>
              <td>{o.identifiers.length ? o.identifiers.join(', ') : 'None'}</td>
              <td>{o.deliveryState === 'restricted' ? 'Detailed delivery dates are not available to this account.'
                : <><span>Actual delivery: {o.actualDeliveryDate ? fmt.date(o.actualDeliveryDate) : 'Date not recorded'}</span><br /><span>Shipped: {o.shippedAt ? fmt.timestamp(o.shippedAt) : 'Date not recorded'}</span></>}</td>
              <td>{o.reportAssociation}</td>
              {role === 'admin' && <td>{o.detailPath ? <Link href={o.detailPath} className="p360-link" data-testid={`link-order-${o.id}`}>Open</Link> : '—'}</td>}
            </tr>)}</tbody></table></div>}
        <p className="p360-meta">Delivery recorded is not administration. No financial details shown.</p>
        <Pager total={d.total} offset={d.offset} limit={d.limit} onChange={setOffset} testId={`orders-${family}`} label={`${label} orders`} /></>}
  </section>;
}

function Body({ id, role }) {
  const fmt = useAdminDateFormatters();
  const [tab, setTab] = useState('overview');
  const identity = useSection(id, 'identity', {}, true);
  const heading = useRef(null);
  useEffect(() => { if (identity.phase === 'ready') heading.current?.focus(); }, [identity.phase]);
  useEffect(() => {
    const previous = document.title;
    document.title = 'Patient 360 | EVEXIA Portal';
    return () => { document.title = previous; };
  }, []);
  if (identity.phase !== 'ready') return <div className="p360"><SectionState s={identity} name="Patient" testId="identity" /></div>;
  const p = identity.data;
  const since = elapsed(p.registeredAt);
  return <div className="p360">
    <header className="p360-id" data-testid="header-patient">
      <div><p className="p360-eyebrow">Patient 360 · read-only</p>
        <h1 ref={heading} tabIndex={-1}>{p.name}</h1>
        <p className="p360-id__meta"><span data-testid="text-patient-code">{p.code}</span><span>{p.gender || 'Gender not recorded'}</span><span className="p360-tag">{p.status}</span></p></div>
      <dl className="p360-id__since">
        <div><dt>Patient since</dt><dd data-testid="text-patient-since">{fmt.timestamp(p.registeredAt)}{since && ` · ${since}`}</dd></div>
        <div><dt>System registration basis</dt><dd>{p.registrationBasis}</dd></div>
        <div><dt>Care start</dt><dd className="is-missing">{p.careStartedAt ? fmt.date(p.careStartedAt) : 'Not recorded'}</dd></div>
      </dl>
    </header>
    <nav className="p360-tabs" aria-label="Patient 360 sections">{TABS.map(([k, l]) => <button key={k} type="button" aria-current={tab === k ? 'page' : undefined} className={tab === k ? 'is-active' : ''} onClick={() => setTab(k)} data-testid={`tab-${k}`}>{l}</button>)}</nav>
    {tab === 'overview' && <Overview identity={p} fmt={fmt} role={role} />}
    {tab === 'results' && <Results id={id} role={role} fmt={fmt} />}
    {tab === 'episodes' && <Episodes id={id} role={role} fmt={fmt} />}
    {tab === 'orders' && <div className="p360-stack">
      {role === 'doctor' && <p className="p360-meta">Doctor view: delivered immunotherapy projection within your existing episode scope only.</p>}
      {FAMILIES.map(([f, l]) => <OrderFamily key={f} id={id} family={f} label={l} role={role} fmt={fmt} />)}
    </div>}
  </div>;
}

export default function Patient360({ id, role }) {
  const session = useSyncExternalStore(subscribeSession, getSession, getSession);
  const actor = session?.user?.id ?? '';
  const kind = session?.user?.identity_kind;
  const correctRole = role === 'doctor' ? kind === 'doctor' : ['super_admin', 'staff'].includes(kind);
  if (session?.status !== 'authenticated' || !correctRole) {
    return <div className="p360"><Skeleton label="Checking session" /></div>;
  }
  if (!id || !actor || (role !== 'doctor' && role !== 'admin')) return <div className="p360"><Skeleton label="Checking session" /></div>;
  return <Body key={`${role}|${id}|${actor}|${session.user?.doctor_id || ''}`} id={id} role={role} />;
}
