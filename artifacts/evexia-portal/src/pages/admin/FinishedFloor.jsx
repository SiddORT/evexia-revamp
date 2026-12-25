import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { ChevronDown, Filter, History, RefreshCw, Search, Trash2 } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import MasterFilterReset from '../../components/admin/MasterFilterReset.jsx';
import FinishedDisposalAction from '../../components/admin/FinishedDisposalAction.jsx';
import FinishedHistoryDrawer from '../../components/admin/FinishedHistoryDrawer.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { useOrderListFreshness } from '../../services/orderFreshness.js';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import InHouseAccessDenied from './InHouseAccessDenied.jsx';
import { EXPIRY_PENDING_EVENT, listFinished, pendingExpiry, expiryRequestOutcome, forgetExpiry } from '../../services/serverInventory.js';
import { displayQuantity } from '../../services/quantities.js';
import { allergenText, daysLeftText, moneyText, STATE_LABELS } from '../../services/finishedFloorText.js';
import '../../stockStatus.css';
import '../../inventoryServer.css';
import './FinishedFloor.css';

const OLDER = 'unavailable';
const EMPTY = { query: '', status: '', arrived: '', expiry_from: '', expiry_to: '' };
const STATE_OPTIONS = [
  { value: '', label: 'All bottles' },
  ...Object.entries(STATE_LABELS).map(([value, label]) => ({ value, label })),
  { value: OLDER, label: 'Older returns without bottle record' },
];
const ARRIVED_OPTIONS = [
  { value: '', label: 'Any way' },
  { value: 'return', label: 'Returned order' },
  { value: 'cancellation', label: 'Cancelled order' },
];
const ARRIVED_LABELS = { return: 'Returned order', cancellation: 'Cancelled order' };

export default function FinishedFloor() {
  const can = useResourceActions('finished_floor');
  return can.mountedRead ? <Floor /> : <InHouseAccessDenied />;
}

function Floor() {
  const can = useResourceActions('finished_floor');
  const { date, timestamp } = useAdminDateFormatters();
  const [filters, setFilters] = useState(EMPTY);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState(null);
  const [action, setAction] = useState(null);
  const [pending, setPending] = useState(null);
  const [journalError, setJournalError] = useState('');
  const [message, setMessage] = useState('');
  const refresh = () => setRevision((n) => n + 1);
  useOrderListFreshness('immunotherapy', refresh);
  useEffect(() => {
    const read = () => { try { setPending(pendingExpiry()); setJournalError(''); } catch (e) { setJournalError(e.message); } };
    read(); window.addEventListener('storage', read); window.addEventListener(EXPIRY_PENDING_EVENT, read);
    return () => { window.removeEventListener('storage', read); window.removeEventListener(EXPIRY_PENDING_EVENT, read); };
  }, []);
  useEffect(() => {
    const t = setTimeout(() => setQuery(filters.query.trim()), 300);
    return () => clearTimeout(t);
  }, [filters.query]);

  const { status, arrived, expiry_from: from, expiry_to: to } = filters;
  const dateError = from && to && from > to ? 'Expiry from must be on or before Expiry to.' : '';
  const searchPending = filters.query.trim() !== query;
  const requestKey = JSON.stringify([query, status, arrived, from, to, page, pageSize, revision]);
  useEffect(() => {
    if (dateError || searchPending) return undefined;
    const c = new AbortController();
    listFinished({ query, status, arrived, expiry_from: from, expiry_to: to, offset: (page - 1) * pageSize, limit: pageSize }, c.signal)
      .then((data) => { if (!c.signal.aborted) setResult({ key: requestKey, data }); })
      .catch((e) => { if (!c.signal.aborted) setResult({ key: requestKey, error: e.message || 'Try again.' }); });
    return () => c.abort();
  }, [requestKey, dateError, searchPending]);

  const current = !searchPending && result?.key === requestKey ? result : null;
  const loading = !dateError && !current;
  const error = dateError || current?.error || '';
  const data = current?.data;
  const older = status === OLDER;
  const rows = (older ? data?.olderReturns : data?.items) || [];
  const filtered = data?.filtered ?? 0;
  const pageCount = Math.max(1, Math.ceil(filtered / pageSize));
  useEffect(() => { if (data && page > pageCount) setPage(pageCount); }, [data, page, pageCount]);

  const hasFilters = Object.values(filters).some(Boolean);
  const activeCount = [status, arrived, from, to].filter(Boolean).length;
  const change = (key, value) => {
    setFilters((f) => ({
      ...f,
      [key]: value,
      // Older returns have no recorded expiry and are never cancellations.
      ...(key === 'status' && value === OLDER ? { arrived: '', expiry_from: '', expiry_to: '' } : {}),
    }));
    setPage(1);
  };
  const reset = () => { setFilters(EMPTY); setQuery(''); setPage(1); };
  const blocked = Boolean(pending || journalError || loading || error);

  async function recover() {
    try {
      const outcome = await expiryRequestOutcome(pending.key);
      await forgetExpiry(pending.key);
      setMessage(outcome.state === 'committed' ? 'Your earlier action was saved. The list is refreshed.' : 'Your earlier action was not saved. You can try again.');
      refresh();
    } catch (e) { setMessage(e.message); }
  }

  const serial = { key: 'sr', label: 'Sr. No.', render: (_r, i) => i + 1 };
  const columns = older ? [
    serial,
    { key: 'order', label: 'Order', render: (r) => <strong className="admin-table__name">{r.orderNumber}</strong> },
    { key: 'bottles', label: 'Bottles and allergens', render: (r) => <ul className="finished-floor-list">{r.bottles.map((b) => (
      <li key={b.bottleNumber}><strong>{b.bottleNumber}</strong><span className="stock-sub">{b.allergens.map(allergenText).join(', ') || 'Not recorded'}</span></li>
    ))}</ul> },
    { key: 'returned', label: 'Returned on', render: (r) => (r.returnedAt ? timestamp(r.returnedAt) : 'Not recorded') },
  ] : [
    serial,
    { key: 'bottle', label: 'Bottle', render: (r) => <><strong className="admin-table__name">{r.bottleNumber}</strong><span className="stock-sub">Order {r.orderNumber}</span></> },
    { key: 'allergens', label: 'Allergens', render: (r) => (r.allergens.length
      ? <ul className="finished-floor-list">{r.allergens.map((a, i) => <li key={i}>{allergenText(a)}</li>)}</ul> : 'Not recorded') },
    { key: 'volume', label: 'Volume', render: (r) => (r.volumeMl ? `${displayQuantity(r.volumeMl)} ml` : 'Not recorded') },
    { key: 'arrived', label: 'Arrived', render: (r) => <>{ARRIVED_LABELS[r.arrivedBy]}<span className="stock-sub">{r.arrivedAt ? timestamp(r.arrivedAt) : 'Date not recorded'}</span></> },
    { key: 'expiry', label: 'Expiry', render: (r) => <>{date(r.expiryDate)}<span className={`stock-sub${r.daysLeft <= 0 ? ' finished-floor-expired' : ''}`}>{daysLeftText(r.daysLeft)}</span></> },
    { key: 'state', label: 'State', render: (r) => <span className={`admin-badge ${r.state === 'available' ? 'admin-badge--active' : 'admin-badge--inactive'}`}>{STATE_LABELS[r.state]}</span> },
    { key: 'used', label: 'Used in', render: (r) => {
      if (!r.usedOrderNumber) return 'Not used';
      return <>{r.state !== 'used' && <span className="stock-sub">Used before, then came back:</span>}Order {r.usedOrderNumber}<span className="stock-sub">Bottle {r.usedBottleNumber}</span></>;
    } },
    { key: 'mrp', label: 'MRP', render: (r) => moneyText(r.mrp) },
    { key: 'cost', label: 'Actual cost', render: (r) => moneyText(r.actualCost) },
    { key: 'actions', label: 'Actions', render: (r) => <div className="stock-row-actions">
      <button type="button" id={`finished-history-${r.id}`} className="admin-button admin-button--secondary" aria-label={`History of bottle ${r.bottleNumber}`} onClick={() => setHistory(r)}><History size={14} aria-hidden="true" /> History</button>
      {can.separate && r.state === 'expired' && <button type="button" className="admin-button admin-button--secondary" disabled={blocked} onClick={() => setAction(r)}><Trash2 size={14} aria-hidden="true" /> Push to Disposal</button>}
    </div> },
  ];
  const noun = older ? 'older returns' : 'finished bottles';

  return <AdminLayout title="Finished Floor"><div className="stock-page finished-floor-page">
    <div className="admin-page-head">
      <div><h1>Finished Floor</h1></div>
      <div className="stock-actions">
        <Link className="admin-button admin-button--secondary" href="/admin/inventory/disposal?product_type=finished"><Trash2 size={15} aria-hidden="true" /> Disposal</Link>
      </div>
    </div>
    {message && <p role="status" className="admin-feedback">{message}</p>}
    {journalError && <p role="alert" className="admin-feedback admin-feedback--error">{journalError}</p>}
    {pending && <div role="alert" className="admin-feedback admin-feedback--error inv-banner"><p>An earlier inventory action is not confirmed yet.</p><button type="button" className="admin-button admin-button--secondary" onClick={recover}>Check outcome</button></div>}
    {data?.olderReturnCount > 0 && <div className="admin-feedback inv-banner" data-testid="status-finished-older">
      <p>{data.olderReturnCount === 1 ? '1 older return has no bottle record.' : `${data.olderReturnCount} older returns have no bottle record.`}</p>
      <button type="button" className="admin-button admin-button--secondary" onClick={() => change('status', OLDER)}>Show them</button>
    </div>}
    <section className="admin-panel stock-panel">
      <div className="stock-toolbar stock-toolbar--listing">
        <div className="master-filter-toolbar">
          <div className="stock-search-group">
            <button type="button" className="admin-button admin-button--secondary" onClick={refresh} disabled={loading}><RefreshCw size={15} aria-hidden="true" /> Refresh</button>
            <div className="admin-filter stock-search"><div className="admin-search"><Search size={16} aria-hidden="true" />
              <input type="search" aria-label="Search finished bottles" maxLength={200} value={filters.query} placeholder="Bottle number, order number or allergen" onChange={(e) => change('query', e.target.value)} data-testid="input-finished-search" />
            </div></div>
          </div>
          <div className="stock-toolbar-actions stock-toolbar-actions--compact">
            <MasterFilterReset disabled={!hasFilters} onClick={reset} testId="button-reset-finished-filters" />
          </div>
        </div>
        <details className="stock-filter-disclosure">
          <summary><Filter size={15} aria-hidden="true" /> Filter records{activeCount > 0 && ` · ${activeCount} active`}<ChevronDown size={15} aria-hidden="true" /></summary>
          <div className="stock-record-filters finished-floor-filters">
            <div className="admin-filter"><label htmlFor="finished-filter-state">State</label>
              <SearchableSelect viewportMenu id="finished-filter-state" label="State" value={status} options={STATE_OPTIONS} placeholder="All bottles" clearable={Boolean(status)} onChange={(value) => change('status', value || '')} /></div>
            <div className="admin-filter"><label htmlFor="finished-filter-arrived">How it arrived</label>
              <SearchableSelect viewportMenu id="finished-filter-arrived" label="How it arrived" value={arrived} options={ARRIVED_OPTIONS} placeholder="Any way" disabled={older} clearable={Boolean(arrived)} onChange={(value) => change('arrived', value || '')} /></div>
            <div className="admin-filter"><label htmlFor="finished-filter-from">Expiry from</label>
              <input id="finished-filter-from" type="date" className="stock-record-filters__control" value={from} max={to || undefined} disabled={older} aria-invalid={Boolean(dateError)} onChange={(e) => change('expiry_from', e.target.value)} /></div>
            <div className="admin-filter"><label htmlFor="finished-filter-to">Expiry to</label>
              <input id="finished-filter-to" type="date" className="stock-record-filters__control" value={to} min={from || undefined} disabled={older} aria-invalid={Boolean(dateError)} onChange={(e) => change('expiry_to', e.target.value)} /></div>
          </div>
        </details>
      </div>
      {error ? (
        <div className="admin-empty" role="alert">
          <strong>Finished bottles could not be loaded</strong>
          <p>{error}</p>
          {!dateError && <button type="button" className="admin-button" onClick={refresh}>Try again</button>}
        </div>
      ) : loading ? (
        <div className="admin-empty" role="status" aria-live="polite"><strong>Loading {noun}…</strong></div>
      ) : !rows.length ? (
        <div className="admin-empty" role="status">
          <strong>{hasFilters ? `No ${noun} match these filters` : 'No finished bottles yet'}</strong>
          {hasFilters && <button type="button" className="admin-button admin-button--secondary" onClick={reset}>Reset filters</button>}
        </div>
      ) : (
        <div className={`finished-floor-table finished-floor-table--${older ? 'older' : 'bottles'}`}>
          <DataTable columns={columns} rows={rows} rowOffset={(page - 1) * pageSize} rowKey={(r) => (older ? r.key : r.id)} label={older ? 'Older returns without bottle record' : 'Finished bottles'} testIdPrefix="finished" />
        </div>
      )}
      {!error && data && <TablePagination page={page} pageSize={pageSize} pageCount={pageCount} filtered={filtered} total={filtered} label={noun}
        onPageChange={setPage} onPageSizeChange={(n) => { setPageSize(n); setPage(1); }} testId="text-finished-count" />}
    </section>
    {action && <FinishedDisposalAction row={action} operation="push" blocked={blocked} onClose={() => setAction(null)}
      onDone={() => { setAction(null); refresh(); setMessage('Bottle moved to Disposal.'); }}
      onUncertain={() => { setAction(null); setMessage('We could not confirm the action was saved. Check it before doing anything else.'); }} />}
    {history && <FinishedHistoryDrawer bottle={history} revision={revision} onClose={() => setHistory(null)} />}
  </div></AdminLayout>;
}
