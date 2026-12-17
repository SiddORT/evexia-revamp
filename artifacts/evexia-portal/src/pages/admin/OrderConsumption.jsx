import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { ArrowLeft, ChevronDown, Download, Filter, LayoutGrid, RefreshCw, Search, Table2, X } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import MasterFilterReset from '../../components/admin/MasterFilterReset.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { canReadResource } from '../../auth/capabilities.js';
import { exportOrderConsumption, listOrderConsumption } from '../../services/serverInventory.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { displayQuantity } from '../../services/quantities.js';
import { STOCK_PRODUCT_ID, STOCK_STATUS_PATH, stockListContext } from '../../services/stockStatusNavigation.js';
import '../../stockStatus.css';
import '../../inventoryServer.css';

const EMPTY = { query: '', suborder: '', allergen: '', batch: '', location: '', from_date: '', to_date: '' };
const FILTER_FIELDS = [
  ['suborder', 'Suborder', 'Suborder reference', 100],
  ['allergen', 'Allergen (name or ID)', 'Allergen name or ID', 200],
  ['batch', 'Batch', 'Batch number', 200],
  ['location', 'Location', 'Storage location', 200],
];

function urlAllergenId() {
  return new URLSearchParams(window.location.search).get('allergen_id') || '';
}

export default function OrderConsumption() {
  const can = useResourceActions('stock_status', 'consumption');
  const { user } = useAdminSession();
  if (!can.mountedRead) {
    return (
      <AdminLayout title="Consumption">
        <div className="admin-empty" role="alert" data-testid="status-consumption-denied">
          <strong>Access restricted</strong>
          <p>Order use permission is required.</p>
        </div>
      </AdminLayout>
    );
  }
  return <OrderConsumptionInner key={user?.id} />;
}

function OrderConsumptionInner() {
  const { user } = useAdminSession();
  const owner = user?.id || '';
  const { timestamp } = useAdminDateFormatters();
  const [returnContext] = useState(() => stockListContext(window.history.state, owner));
  const [allergenId, setAllergenId] = useState(urlAllergenId);
  const [draft, setDraft] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [view, setView] = useState('table');
  const [tick, setTick] = useState(0);
  const [result, setResult] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState('');
  const [exportError, setExportError] = useState('');
  const exportBusy = useRef(false);
  const showOrderLink = canReadResource(user, 'immunotherapy');

  useEffect(() => {
    const next = {
      ...draft,
      query: draft.query.trim(),
      suborder: draft.suborder.trim(),
      allergen: draft.allergen.trim(),
      batch: draft.batch.trim(),
      location: draft.location.trim(),
    };
    if (Object.keys(EMPTY).every((key) => next[key] === applied[key])) return undefined;
    const t = setTimeout(() => setApplied((prev) => (
      Object.keys(EMPTY).every((key) => next[key] === prev[key]) ? prev : next
    )), 300);
    return () => clearTimeout(t);
  }, [draft, applied]);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (allergenId) url.searchParams.set('allergen_id', allergenId);
    else url.searchParams.delete('allergen_id');
    window.history.replaceState(window.history.state, '', url.pathname + url.search);
  }, [allergenId]);

  useEffect(() => {
    const sync = () => { setAllergenId(urlAllergenId()); setPage(1); };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const filtersPending = Object.keys(EMPTY).some((key) => draft[key].trim() !== applied[key]);
  const dateError = draft.from_date && draft.to_date && draft.from_date > draft.to_date ? 'From date must be on or before To date.' : '';
  const shortcutError = allergenId && !STOCK_PRODUCT_ID.test(allergenId) ? 'Invalid allergen reference. Reset the filters or return to Stock Status.' : '';
  const filterParams = useMemo(() => ({ ...applied, allergen_id: allergenId }), [applied, allergenId]);
  const params = useMemo(() => ({ ...filterParams, offset: (page - 1) * pageSize, limit: pageSize }), [filterParams, page, pageSize]);
  const requestKey = JSON.stringify([owner, params, tick, draft]);

  useEffect(() => {
    if (!owner || dateError || shortcutError || filtersPending) return undefined;
    const c = new AbortController();
    listOrderConsumption(params, c.signal)
      .then((data) => { if (!c.signal.aborted) setResult({ key: requestKey, data }); })
      .catch((e) => { if (!c.signal.aborted) setResult({ key: requestKey, error: e.message || 'Consumption could not be loaded.' }); });
    return () => c.abort();
  }, [requestKey, owner, params, dateError, shortcutError, filtersPending]);

  const current = result?.key === requestKey ? result : null;
  const loading = !dateError && !shortcutError && !current;
  const error = dateError || shortcutError || current?.error || '';
  const items = current?.data?.items || [];
  const filtered = current?.data?.filtered ?? 0;
  const pageCount = Math.max(1, Math.ceil(filtered / pageSize));
  useEffect(() => { if (current?.data && page > pageCount) setPage(pageCount); }, [current, page, pageCount]);

  const hasFilters = Boolean(allergenId || Object.values(draft).some(Boolean));
  const activeCount = Object.entries(draft).filter(([k, v]) => k !== 'query' && v).length + (allergenId ? 1 : 0);
  const activeAllergenName = allergenId ? (items.find((r) => r.allergenId === allergenId)?.allergenName || '') : '';
  const change = (key, value) => { setDraft((d) => ({ ...d, [key]: value })); setPage(1); };
  const reset = () => { setDraft(EMPTY); setApplied(EMPTY); setAllergenId(''); setPage(1); };
  const retry = () => setTick((t) => t + 1);

  async function handleExport() {
    if (exportBusy.current || loading || Boolean(error) || filtersPending || !filtered) return;
    exportBusy.current = true;
    setExporting(true);
    setExportNotice('');
    setExportError('');
    try {
      const blob = await exportOrderConsumption(filterParams);
      downloadServerBlob(blob, 'evexia-consumption.xlsx');
      setExportNotice(`Excel export prepared for ${filtered} matching consumption record${filtered === 1 ? '' : 's'}.`);
    } catch (e) {
      setExportError(e.message || 'Consumption Excel export failed. Retry.');
    } finally {
      exportBusy.current = false;
      setExporting(false);
    }
  }

  const fields = [
    { key: 'consumed', label: 'Consumed', render: (r) => timestamp(r.consumedAt) },
    {
      key: 'order',
      label: 'Order',
      render: (r) => (
        <>
          {showOrderLink && r.orderId
            ? <Link href={`/admin/orders/immunotherapy/${encodeURIComponent(r.orderId)}`} data-testid={`link-consumption-order-${r.id}`}>{r.orderNumber}</Link>
            : <span className="inv-mono">{r.orderNumber}</span>}
        </>
      ),
    },
    { key: 'suborder', label: 'Suborder', render: (r) => <>{r.suborder || 'Unavailable'}{r.attribution === 'unique_historical' && <span className="stock-sub">Unique historical</span>}</> },
    { key: 'allergen', label: 'Allergen', render: (r) => <strong className="admin-table__name">{r.allergenName}</strong> },
    { key: 'batch', label: 'Batch', render: (r) => r.batchNo || 'Batch unavailable' },
    { key: 'location', label: 'Storage location', render: (r) => r.locationName },
    { key: 'qty', label: 'Consumed quantity', render: (r) => <span className="inv-mono" data-testid={`text-consumption-qty-${r.id}`}>{displayQuantity(r.quantity)} {r.unit}</span> },
  ];
  const columns = [{ key: 'sr', label: 'Sr No', render: (_r, i) => i + 1 }, ...fields];
  const cardFields = fields.filter((f) => f.key !== 'allergen' && f.key !== 'qty');
  const offset = (page - 1) * pageSize;

  return (
    <AdminLayout title="Consumption">
      <div className="stock-page">
        <div className="admin-page-head">
          <div><h1>Consumption</h1></div>
          <div className="stock-actions">
            {returnContext && (
              <Link href={STOCK_STATUS_PATH} state={{ stockStatusList: returnContext }} className="admin-button admin-button--secondary" data-testid="link-consumption-back">
                <ArrowLeft size={15} aria-hidden="true" /> Stock status
              </Link>
            )}
            <button
              type="button"
              className="admin-button admin-button--secondary"
              onClick={() => void handleExport()}
              disabled={exporting || loading || Boolean(error) || filtersPending || !filtered}
              data-testid="button-export-consumption"
            >
              <Download size={15} aria-hidden="true" /> {exporting ? 'Preparing…' : 'Export Excel'}
            </button>
          </div>
        </div>
        {exportNotice && <div className="admin-feedback" role="status" data-testid="status-consumption-export">{exportNotice}</div>}
        {exportError && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="status-consumption-export-error">{exportError}</div>}
        <section className="admin-panel stock-panel">
          <div className="stock-toolbar stock-toolbar--listing">
            <div className="master-filter-toolbar">
              <div className="stock-search-group">
                <button type="button" className="admin-button admin-button--secondary" onClick={retry} disabled={loading} data-testid="button-refresh-consumption">
                  <RefreshCw size={15} aria-hidden="true" /> Refresh
                </button>
                <div className="admin-filter stock-search">
                  <div className="admin-search">
                    <Search size={16} aria-hidden="true" />
                    <input
                      type="search"
                      aria-label="Search order or suborder reference"
                      maxLength={200}
                      value={draft.query}
                      placeholder="Order or suborder reference"
                      onChange={(e) => change('query', e.target.value)}
                      data-testid="input-consumption-search"
                    />
                  </div>
                </div>
              </div>
              <div className="stock-toolbar-actions stock-toolbar-actions--compact">
                <div role="group" aria-label="Layout" className="stock-view-toggle">
                  <button
                    type="button"
                    className={`admin-button admin-button--secondary${view === 'table' ? ' stock-view-toggle__active' : ''}`}
                    aria-pressed={view === 'table'}
                    onClick={() => setView('table')}
                    data-testid="button-consumption-table"
                  >
                    <Table2 size={15} aria-hidden="true" /> Table
                  </button>
                  <button
                    type="button"
                    className={`admin-button admin-button--secondary${view === 'grid' ? ' stock-view-toggle__active' : ''}`}
                    aria-pressed={view === 'grid'}
                    onClick={() => setView('grid')}
                    data-testid="button-consumption-grid"
                  >
                    <LayoutGrid size={15} aria-hidden="true" /> Grid
                  </button>
                </div>
                <MasterFilterReset disabled={!hasFilters} onClick={reset} testId="button-reset-consumption-filters" />
              </div>
            </div>
            {allergenId && (
              <p className="stock-sub" data-testid="text-consumption-allergen-id">
                Filtered allergen{activeAllergenName ? <>: <strong>{activeAllergenName}</strong></> : ''}{' '}
                <button type="button" className="admin-icon-button" aria-label="Clear allergen filter" onClick={() => { setAllergenId(''); setPage(1); }} data-testid="button-clear-consumption-allergen">
                  <X size={14} />
                </button>
              </p>
            )}
            <details className="stock-filter-disclosure">
              <summary>
                <Filter size={15} aria-hidden="true" /> Filter records{activeCount > 0 && ` · ${activeCount} active`}
                <ChevronDown size={15} aria-hidden="true" />
              </summary>
              <div className="stock-record-filters">
                {FILTER_FIELDS.map(([key, label, placeholder, maxLength]) => (
                  <div key={key} className="admin-filter">
                    <label htmlFor={`consumption-filter-${key}`}>{label}</label>
                    <input
                      id={`consumption-filter-${key}`}
                      className="stock-record-filters__control"
                      maxLength={maxLength}
                      value={draft[key]}
                      placeholder={placeholder}
                      onChange={(e) => change(key, e.target.value)}
                      data-testid={`input-consumption-${key}`}
                    />
                  </div>
                ))}
                <div className="admin-filter">
                  <label htmlFor="consumption-filter-from">From date (UTC)</label>
                  <input id="consumption-filter-from" type="date" className="stock-record-filters__control" value={draft.from_date} max={draft.to_date || undefined} aria-invalid={Boolean(dateError)} onChange={(e) => change('from_date', e.target.value)} data-testid="input-consumption-from" />
                </div>
                <div className="admin-filter">
                  <label htmlFor="consumption-filter-to">To date (UTC)</label>
                  <input id="consumption-filter-to" type="date" className="stock-record-filters__control" value={draft.to_date} min={draft.from_date || undefined} aria-invalid={Boolean(dateError)} onChange={(e) => change('to_date', e.target.value)} data-testid="input-consumption-to" />
                </div>
              </div>
            </details>
          </div>
          {error ? (
            <div className="admin-empty" role="alert" data-testid="status-consumption-error">
              <strong>Consumption could not be loaded</strong>
              <p>{error}</p>
              {shortcutError
                ? <button type="button" className="admin-button" onClick={reset}>Reset filters</button>
                : !dateError && <button type="button" className="admin-button" onClick={retry} data-testid="button-retry-consumption">Try again</button>}
            </div>
          ) : loading ? (
            <div role="status" aria-live="polite" className="admin-empty" data-testid="status-consumption-loading">
              <strong>Loading consumption…</strong>
            </div>
          ) : !items.length ? (
            <div className="admin-empty" role="status" data-testid="status-consumption-empty">
              <strong>{hasFilters ? 'No consumption matches these filters' : 'No order consumption recorded'}</strong>
              {hasFilters && <button type="button" className="admin-button admin-button--secondary" onClick={reset}>Reset filters</button>}
            </div>
          ) : view === 'table' ? (
            <DataTable columns={columns} rows={items} rowOffset={offset} rowKey={(r) => r.id} tableClassName="consumption-table" label="Consumption" testIdPrefix="consumption" />
          ) : (
            <div role="list" aria-label="Consumption" className="consumption-grid">
              {items.map((r, i) => (
                <article key={r.id} role="listitem" className="consumption-card" data-testid={`card-consumption-${r.id}`}>
                  <div className="consumption-card__head">
                    <div className="consumption-card__identity">
                      <span className="consumption-card__serial">#{offset + i + 1}</span>
                      <h2 className="consumption-card__title">{r.allergenName}</h2>
                    </div>
                    <span className="consumption-card__qty inv-mono" data-testid={`text-consumption-qty-${r.id}`}>
                      {displayQuantity(r.quantity)} {r.unit}
                    </span>
                  </div>
                  <dl className="consumption-card__meta">
                    {cardFields.map((f) => <div key={f.key}><dt>{f.label}</dt><dd>{f.render(r)}</dd></div>)}
                  </dl>
                </article>
              ))}
            </div>
          )}
          {!error && current?.data && (
            <TablePagination
              page={page}
              pageSize={pageSize}
              pageCount={pageCount}
              filtered={filtered}
              total={current.data.total ?? filtered}
              label="consumption records"
              onPageChange={setPage}
              onPageSizeChange={(n) => { setPageSize(Math.min(25, n)); setPage(1); }}
              testId="text-consumption-count"
            />
          )}
        </section>
      </div>
    </AdminLayout>
  );
}
