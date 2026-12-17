import { useEffect, useState } from 'react';
import Dialog from './Dialog.jsx';
import TablePagination from './TablePagination.jsx';
import StockSourceView from './StockSourceView.jsx';
import { dayEndExclusiveISO, dayStartISO, LEDGER_TYPES, stockLedger, typeLabel } from '../../services/serverInventory.js';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';
import { useAdminDateFormatters } from './adminPreferences.js';
import '../../stockLedger.css';

const dash = (value) => (value == null || String(value).trim() === '' ? '—' : value);
const isZeroQty = (value) => value == null || String(value).trim() === '' || /^0+(?:\.0+)?$/.test(String(value).trim());
const qtyInOut = (value) => (isZeroQty(value) ? '—' : value);
const procCell = (value) => {
  if (value == null) return '—';
  const text = String(value).trim();
  if (!text || text === 'Unavailable' || text === 'See related PO') return '—';
  return text;
};

function EntryDetails({ entry: r, unit, displayDate }) {
  const hasDocDate = Boolean(r.businessDate);
  const hasActor = Boolean(r.actor && String(r.actor).trim());
  const hasReason = Boolean(r.reason && String(r.reason).trim());
  const hasLegs = Boolean(r.legs?.length);
  if (!hasDocDate && !hasActor && !hasReason && !hasLegs) return null;

  return <details className="stock-ledger-entry__details" data-testid={`details-ledger-entry-${r.id}`}>
    <summary>Details</summary>
    {(hasDocDate || hasActor || hasReason) && <dl className="stock-ledger-meta">
      {hasDocDate && <div><dt>Document date</dt><dd>{displayDate(r.businessDate)}</dd></div>}
      {hasActor && <div><dt>Recorded by</dt><dd>{r.actor}</dd></div>}
      {hasReason && <div className="stock-ledger-meta__wide"><dt>Reason</dt><dd>{r.reason}</dd></div>}
    </dl>}
    {hasLegs && <>
      <h5>Transfer legs</h5>
      <ul className="stock-ledger-legs">{r.legs.map((leg, i) => <li key={i}>
        <strong>{dash(leg.location)}</strong>
        <span>{dash(leg.delta)} {unit}</span>
      </li>)}</ul>
    </>}
  </details>;
}

const When = ({ at, timestamp }) => (at ? <time dateTime={at}>{timestamp(at)}</time> : <span>—</span>);
const Source = ({ r }) => (
  <StockSourceView
    kind={r.sourceKind}
    id={r.sourceId}
    available={r.sourceAvailable}
    reference={r.reference?.length > 48 ? `${r.reference.slice(0, 45)}…` : r.reference || '—'}
    testId={`ledger-source-${r.id}`}
  />
);

function LedgerEntry({ entry: r, unit, displayDate, timestamp }) {
  const inZero = isZeroQty(r.quantityIn);
  const outZero = isZeroQty(r.quantityOut);
  const hasBalance = r.balance != null && String(r.balance).trim() !== '';

  return <li className="stock-ledger-entry" data-testid={`row-ledger-timeline-${r.id}`}>
    <article aria-label={`${typeLabel(r.type)} entry`}>
      <div className="stock-ledger-entry__main">
        <div className="stock-ledger-entry__heading">
          <h4>{typeLabel(r.type)}</h4>
          <p><When at={r.at} timestamp={timestamp} /></p>
        </div>
        <dl className="stock-ledger-entry__quantities">
          <div className={`stock-ledger-entry__in${inZero ? ' is-zero' : ''}`}><dt>In</dt><dd>{qtyInOut(r.quantityIn)}</dd></div>
          <div className={`stock-ledger-entry__out${outZero ? ' is-zero' : ''}`}><dt>Out</dt><dd>{qtyInOut(r.quantityOut)}</dd></div>
          <div className="stock-ledger-entry__bal"><dt>Balance</dt><dd>{hasBalance ? <>{r.balance} <small>{unit}</small></> : '—'}</dd></div>
        </dl>
      </div>
      <div className="stock-ledger-entry__facts">
        <span>Location: <strong>{dash(r.location)}</strong></span>
        <span>Batch: <strong>{dash(r.batchNo)}</strong></span>
      </div>
      <div className="stock-ledger-entry__source"><Source r={r} /></div>
      <EntryDetails entry={r} unit={unit} displayDate={displayDate} />
    </article>
  </li>;
}

function LedgerTable({ items, unit, displayDate, timestamp }) {
  return <div className="stock-ledger-scroll" role="region" aria-label="Stock ledger table, scrollable" tabIndex={0} data-testid="region-ledger-table">
    <table className="stock-ledger-table">
      <caption className="stock-ledger-sr">Stock ledger entries, oldest first. Quantities in {unit}.</caption>
      <thead>
        <tr>
          <th scope="col">Recorded</th>
          <th scope="col">Type &amp; reference</th>
          <th scope="col">Location</th>
          <th scope="col">Batch</th>
          <th scope="col" className="num">In</th>
          <th scope="col" className="num">Out</th>
          <th scope="col" className="num">Balance</th>
        </tr>
      </thead>
      <tbody>{items.map((r) => {
        const inZero = isZeroQty(r.quantityIn);
        const outZero = isZeroQty(r.quantityOut);
        const hasBalance = r.balance != null && String(r.balance).trim() !== '';
        return <tr key={r.id} data-testid={`row-ledger-table-${r.id}`}>
          <td className="stock-ledger-table__time"><When at={r.at} timestamp={timestamp} /></td>
          <td className="stock-ledger-table__ref">
            <strong>{typeLabel(r.type)}</strong>
            <Source r={r} />
            <EntryDetails entry={r} unit={unit} displayDate={displayDate} />
          </td>
          <td className="stock-ledger-table__loc">{dash(r.location)}</td>
          <td className="stock-ledger-table__batch">{dash(r.batchNo)}</td>
          <td className={`num ${inZero ? 'is-zero' : 'in'}`}>{qtyInOut(r.quantityIn)}</td>
          <td className={`num ${outZero ? 'is-zero' : 'out'}`}>{qtyInOut(r.quantityOut)}</td>
          <td className="num bal">{hasBalance ? <>{r.balance} <small>{unit}</small></> : '—'}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

function ProcurementTable({ items, displayDate }) {
  return <div className="stock-ledger-scroll" role="region" aria-label="Related purchase activity table, scrollable" tabIndex={0}>
    <table className="stock-ledger-table stock-ledger-table--proc">
      <caption className="stock-ledger-sr">Related purchase activity. Reference only.</caption>
      <thead>
        <tr>
          <th scope="col">Document</th>
          <th scope="col">Date</th>
          <th scope="col">Status</th>
          <th scope="col" className="num">Ordered</th>
          <th scope="col" className="num">Received</th>
          <th scope="col" className="num">Accepted</th>
          <th scope="col" className="num">Rejected</th>
          <th scope="col">Stock effect</th>
        </tr>
      </thead>
      <tbody>{items.map((r) => <tr key={`${r.kind}-${r.id}`} data-testid={`row-ledger-procurement-${r.id}`}>
        <td className="stock-ledger-table__ref">
          <StockSourceView
            kind={r.kind === 'po' ? 'po' : 'receipt'}
            id={r.sourceId || r.id}
            available={r.sourceAvailable}
            reference={`${r.kind === 'po' ? 'Purchase order' : 'Purchase receipt'} ${r.number || '—'}`}
            testId={`ledger-procurement-${r.id}`}
          />
        </td>
        <td>{r.date ? displayDate(r.date) : '—'}</td>
        <td>{procCell(r.status)}</td>
        <td className="num">{procCell(r.ordered)}</td>
        <td className="num">{procCell(r.received)}</td>
        <td className="num">{procCell(r.accepted)}</td>
        <td className="num">{procCell(r.rejected)}</td>
        <td>{procCell(r.stockEffect)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export default function StockLedger({ row, onClose, returnFocusRef }) {
  const { date: displayDate, timestamp } = useAdminDateFormatters();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [location, setLocation] = useState('');
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [tick, setTick] = useState(0);
  const [view, setView] = useState('table');
  const [data, setData] = useState(null);
  const [locations, setLocations] = useState([]);
  const [state, setState] = useState({ loading: true, error: '' });
  const badRange = Boolean(from && to && from > to);

  useEffect(() => {
    if (badRange) return undefined;
    const c = new AbortController(); let live = true;
    setData(null); setState({ loading: true, error: '' });
    stockLedger(row.productId, { from_date: from ? dayStartISO(from) : '', to_date: to ? dayEndExclusiveISO(to) : '', location_id: location, transaction_type: type, offset: (page - 1) * pageSize, limit: pageSize }, c.signal)
      .then((d) => { if (live) { setData(d); if (d.locations?.length) setLocations(d.locations); setState({ loading: false, error: '' }); } })
      .catch((e) => { if (live && !c.signal.aborted) { setData(null); setState({ loading: false, error: e.message || 'The ledger could not be loaded.' }); } });
    return () => { live = false; c.abort(); };
  }, [row.productId, from, to, location, type, page, pageSize, tick, badRange]);

  const unit = data?.product?.unit || row.unit || '—';
  const allergenCode = data?.product?.allergenCode || row.allergenCode;
  const s = state.loading || state.error || badRange ? null : data?.summary;
  const items = state.loading || state.error ? [] : data?.items || [];
  const filtered = Number(data?.filtered || 0);
  const pageCount = Math.max(1, Math.ceil(filtered / pageSize));
  const reset = (fn) => (e) => { fn(e.target.value); setPage(1); };
  const proc = state.loading || state.error || badRange ? [] : data?.procurement?.items || [];
  const hasFilters = Boolean(from || to || location || type);

  return <Dialog
    className="stock-ledger"
    eyebrow={null}
    title="Stock ledger"
    onClose={onClose}
    returnFocusRef={returnFocusRef}
    description={<>
      <strong>{[row.name, formatAllergenConcentration(row.concentration)].filter(Boolean).join(' · ')}</strong>
      <span>{allergenCode ? `Allergen ID: ${allergenCode} · ` : ''}Unit: {unit}{data?.asOf ? ` · Updated ${timestamp(data.asOf)}` : ''}</span>
    </>}
  >
    <div className="stock-ledger__body" role="region" aria-label="Stock ledger content" tabIndex={0}>
      {!state.loading && !state.error && data?.coverage && !data.coverage.complete && (
        <div className="admin-feedback stock-ledger__coverage is-incomplete" role="alert" data-testid="text-ledger-coverage">
          <strong>History is incomplete.</strong>
          {data.coverage.earliestRecordedAt ? <> Earliest record {timestamp(data.coverage.earliestRecordedAt)}.</> : ''}
          {(data.coverage.limitations || []).map((l, i) => <span key={i}> {l}</span>)}
        </div>
      )}

      {s && <section className="stock-ledger__balances" aria-label="Stock balances" data-testid="section-ledger-summary">
        <div className="stock-ledger__current">
          <span>Current on hand</span>
          <strong className="inv-mono" data-testid="text-ledger-current">{dash(s.current)} <small>{unit}</small></strong>
        </div>
        <div className="stock-ledger__period">
          <h3>Period summary <small>({unit})</small></h3>
          <dl className="ledger-summary">
            <div><dt>Opening</dt><dd>{dash(s.opening)}</dd></div>
            <div><dt>In</dt><dd className="in">{dash(s.additions)}</dd></div>
            <div><dt>Out</dt><dd className="out">{dash(s.reductions)}</dd></div>
            <div><dt>Closing</dt><dd>{dash(s.closing)}</dd></div>
          </dl>
        </div>
      </section>}

      <section className="stock-ledger__filters" aria-label="Ledger filters">
        <div className="ledger-filters">
          <label className="stock-field">From <input type="date" className="admin-input" value={from} max={to || undefined} onChange={reset(setFrom)} data-testid="input-ledger-from" /></label>
          <label className="stock-field">To <input type="date" className="admin-input" value={to} min={from || undefined} onChange={reset(setTo)} data-testid="input-ledger-to" /></label>
          <label className="stock-field">Location <select className="admin-select" value={location} onChange={reset(setLocation)} data-testid="select-ledger-location"><option value="">All locations</option><option value="unallocated">Unallocated</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <label className="stock-field">Type <select className="admin-select" value={type} onChange={reset(setType)} data-testid="select-ledger-type">{LEDGER_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
          <button
            type="button"
            className="admin-button admin-button--secondary ledger-filters__reset"
            data-testid="button-ledger-reset"
            disabled={!hasFilters}
            onClick={() => { setFrom(''); setTo(''); setLocation(''); setType(''); setPage(1); }}
          >
            Reset
          </button>
        </div>
      </section>

      {badRange && <div className="admin-feedback admin-feedback--error" role="alert">The start date must not be after the end date.</div>}
      {state.error && <div className="admin-feedback admin-feedback--error inv-banner" role="alert"><p>{state.error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setTick((t) => t + 1)} data-testid="button-ledger-retry">Retry</button></div>}

      <section className="stock-ledger__history" aria-label="Ledger entries" aria-busy={state.loading}>
        <div className="stock-ledger__section-heading">
          <h3>Entries</h3>
          <div className="stock-ledger-switch" role="group" aria-label="Ledger view">
            {[['table', 'Table'], ['timeline', 'Timeline']].map(([v, l]) => (
              <button key={v} type="button" aria-pressed={view === v} className={view === v ? 'is-active' : ''} onClick={() => setView(v)} data-testid={`button-ledger-view-${v}`}>{l}</button>
            ))}
          </div>
        </div>
        {state.loading ? <div className="stock-ledger-skeleton" role="status" aria-label="Loading ledger"><span /><span /><span /><span className="stock-ledger-sr">Loading ledger…</span></div>
          : state.error || badRange ? null
          : !items.length ? <div className="admin-empty"><strong>No ledger entries match</strong><p>Clear the date, location or type filters to see all recorded history.</p></div>
          : view === 'table' ? <LedgerTable items={items} unit={unit} displayDate={displayDate} timestamp={timestamp} />
          : <ol className="stock-ledger-timeline" start={(page - 1) * pageSize + 1} aria-label={`Stock ledger entries, quantities in ${unit}`}>{items.map((r) => <LedgerEntry key={r.id} entry={r} unit={unit} displayDate={displayDate} timestamp={timestamp} />)}</ol>}
        {!state.error && !badRange && <TablePagination page={Math.min(page, pageCount)} pageCount={pageCount} pageSize={pageSize} filtered={filtered} total={filtered} label="entries" onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(n); setPage(1); }} testId="text-ledger-count" />}
      </section>

      <section className="stock-ledger-procurement" aria-label="Related purchase activity, reference only">
        <details className="stock-ledger-procurement__toggle" data-testid="details-ledger-procurement">
          <summary><span>Related purchase activity <em>(reference only)</em></span>{!state.loading && !state.error && !badRange && <span className="stock-ledger-count">{proc.length}</span>}</summary>
          <p className="stock-ledger__hint" data-testid="text-ledger-procurement-scope">Reference only — purchase orders do not change stock; received quantities are recorded in the ledger above.</p>
          {state.loading ? <div className="admin-empty" role="status"><strong>Loading purchase activity…</strong></div> : state.error || badRange ? null : proc.length ? <ProcurementTable items={proc} displayDate={displayDate} />
            : <div className="admin-empty"><strong>No related purchase activity</strong></div>}
        </details>
      </section>
    </div>
  </Dialog>;
}
