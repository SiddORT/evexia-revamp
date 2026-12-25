import { captureExportPreferences } from '../../services/exportPreferences.js';
import { downloadBlob } from '../../services/downloads.js';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOrderListFreshness } from '../../services/orderFreshness.js';
import { Link } from 'wouter';
import { AlertTriangle, Calendar, CalendarClock, BookOpen, SlidersHorizontal, ChevronDown, Eye, FileDown, FileText, Filter, History, RefreshCw, Search } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import RowActions from '../../components/admin/RowActions.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import StockAllergenSelect from '../../components/admin/StockAllergenSelect.jsx';
import StockBatchExpiryDialog from '../../components/admin/StockBatchExpiryDialog.jsx';
import StockLedger from '../../components/admin/StockLedger.jsx';
import StockAdjustment from '../../components/admin/StockAdjustment.jsx';
import StockStatusReport from '../../components/admin/StockStatusReport.jsx';
import MasterFilterReset from '../../components/admin/MasterFilterReset.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import { exportStockCSV, listStock, STOCK_STATUSES } from '../../services/serverInventory.js';
import { CONSUMPTION_PATH, MANUAL_ADJUSTMENTS_PATH, STOCK_STATUS_PATH, stockListContext } from '../../services/stockStatusNavigation.js';
import { hasRemainingQuantity, remainingBatchExpiries } from '../../services/stockLotPresentation.js';
import { isDilutionCategory } from '../../services/allergenChoices.js';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';
import '../../stockStatus.css';
import '../../inventoryServer.css';

const POLL_MS = 60000;

export default function StockStatus() {
  const can = useResourceActions('stock_status');
  const disposal = useResourceActions('disposal');
  const { user } = useAdminSession();
  const [initial] = useState(() => stockListContext(window.history.state, user?.id));
  const { timestamp } = useAdminDateFormatters();
  const [search, setSearch] = useState(initial?.search || '');
  const [category, setCategory] = useState(initial?.category || '');
  const [stockStatus, setStockStatus] = useState(initial?.stockStatus || 'all');
  const [productIds, setProductIds] = useState(initial?.productIds || []);
  const [appliedSearch, setAppliedSearch] = useState(initial?.search?.trim() || '');
  const [requestedPage, setPage] = useState(initial?.page || 1);
  const [pageSize, setPageSize] = useState(initial?.pageSize || 5);
  const [snap, setSnap] = useState(null);
  const [base, setBase] = useState(null);
  const [loading, setLoading] = useState(true);
  const [silent, setSilent] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [batchExpiry, setBatchExpiry] = useState(null);
  const [ledger, setLedger] = useState(null);
  const [adjust, setAdjust] = useState(null);
  const [report, setReport] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const seq = useRef(0);
  const filtersRef = useRef({});
  const filters = useMemo(() => ({ query: appliedSearch, stock_status: stockStatus, category_id: category, product_ids: productIds }), [appliedSearch, stockStatus, category, productIds]);
  filtersRef.current = filters;
  const activeFilters = [search.trim() && 'search', stockStatus !== 'all' && 'stock status', category && 'category', productIds.length > 0 && 'allergens'].filter(Boolean);
  const hasFilters = Boolean(search || stockStatus !== 'all' || category || productIds.length);

  useEffect(() => { const t = setTimeout(() => setAppliedSearch(search.trim()), 300); return () => clearTimeout(t); }, [search]);

  const load = useCallback(async ({ silent = false, signal } = {}) => {
    const id = ++seq.current;
    const f = filtersRef.current;
    if (!silent) { setLoading(true); setLoadError(''); } else setSilent(true);
    try {
      const data = await listStock({ ...f, snapshot: true, offset: 0, limit: 25 }, signal);
      if (id !== seq.current || f !== filtersRef.current || signal?.aborted) return;
      setSnap({ rows: data.snapshot || data.items || [], asOf: data.asOf, coverage: data.coverage, filtered: data.filtered, total: data.total, filters: f });
      if (data.coverage?.complete) setBase(data.filterOptions);
      setLoadError(''); setLoading(false); setSilent(false);
    } catch (e) {
      if (id !== seq.current || f !== filtersRef.current || signal?.aborted) return;
      setSilent(false);
      if (!silent) { setLoadError(e.message || 'Stock could not be loaded.'); setLoading(false); }
    }
  }, []);
  useOrderListFreshness('immunotherapy', () => load({ silent: true }));

  useEffect(() => { const c = new AbortController(); load({ signal: c.signal }); return () => { c.abort(); seq.current++; }; }, [filters, load]);
  useEffect(() => {
    const fresh = () => { if (document.visibilityState === 'visible') load({ silent: true }); };
    const timer = setInterval(fresh, POLL_MS);
    window.addEventListener('focus', fresh); document.addEventListener('visibilitychange', fresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', fresh); document.removeEventListener('visibilitychange', fresh); };
  }, [load]);

  async function refresh() {
    setNotice(''); setError('');
    await load();
  }

  const options = useMemo(() => {
    const cats = new Map(); const allergens = [];
    (base || []).forEach((r) => {
      if (r.categoryId && !isDilutionCategory(r.category)) cats.set(r.categoryId, r.category);
      const conc = formatAllergenConcentration(r.concentration);
      const reserveSuffix = r.itemKind === 'in_house_reserve' ? ' · In-house reserve' : '';
      allergens.push({ value: r.productId, label: `${r.name}${conc ? ` - ${conc}` : ''}${reserveSuffix}` });
    });
    return { categories: [...cats].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)), allergens };
  }, [base]);
  const rows = useMemo(() => snap?.rows || [], [snap]);
  const unavailable = snap && snap.coverage && !snap.coverage.complete;
  // Keep the requested page while the fresh response is loading after Back.
  // No stock snapshot is retained across navigation.
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const startIndex = (page - 1) * pageSize;
  const pg = { page, pageSize, pageCount, startIndex, pageRows: rows.slice(startIndex, startIndex + pageSize),
    setPage, resetPage: () => setPage(1), setPageSize: (size) => { setPageSize(size); setPage(1); } };
  const listContext = useMemo(() => ({ owner: user?.id, search, category, stockStatus, productIds, page: requestedPage, pageSize }),
    [user?.id, search, category, stockStatus, productIds, requestedPage, pageSize]);
  useEffect(() => {
    window.history.replaceState({ ...window.history.state, stockStatusList: listContext }, '');
  }, [listContext]);
  function changeFilter(setter, value) { setter(value); pg.resetPage(); setNotice(''); setError(''); }
  function resetFilters() {
    setSearch(''); setAppliedSearch(''); setStockStatus('all'); setCategory(''); setProductIds([]);
    pg.resetPage(); setNotice(''); setError('');
  }

  async function exportCsv() {
    const preferences = captureExportPreferences();
    setNotice(''); setError('');
    if (disabled || !rows.length) { setError('There are no rows to export. Change the filters and try again.'); return; }
    try {
      const blob = new Blob([exportStockCSV(rows, { asOf: snap.asOf, coverage: snap.coverage }, preferences)], { type: 'text/csv;charset=utf-8' });
      await downloadBlob(blob, `stock-status-${snap.asOf.slice(0, 10)}.csv`, { source: 'stock_status', kind: 'export', format: 'CSV' });
      setNotice(`Initiated download of ${rows.length} row${rows.length === 1 ? '' : 's'} from the snapshot as of ${timestamp(snap.asOf)}.`);
    } catch (e) { setError(e.message || 'The CSV could not be downloaded.'); }
  }
  function openReport() {
    setNotice(''); setError('');
    if (disabled) return;
    const f = snap.filters;
    setReport({ rows: [...snap.rows], asOf: snap.asOf, coverage: snap.coverage, search: f.query, stockStatus: f.stock_status, category: options.categories.find((c) => c.value === f.category_id)?.label || '',
      allergenLabels: options.allergens.filter((o) => f.product_ids.includes(o.value)).map((o) => o.label), generatedAt: new Date() });
  }
  const columns = [
    { key: 'sr', label: 'Sr No', render: (_row, index) => index + 1 },
    {
      key: 'p',
      label: 'Product',
      render: (r) => (
        <div className="stock-product-identity">
          <strong className="admin-table__name">{r.name}</strong>
          {r.itemKind !== 'combo' && r.category && (
            <span className="stock-sub" data-testid={`text-stock-allergen-category-${r.productId}`}>
              {r.category}
            </span>
          )}
          {r.itemKind === 'combo' ? (
            <span className="stock-sub">Assembled combo</span>
          ) : r.itemKind === 'in_house_reserve' ? (
            <>
              <span className="stock-pill stock-pill--reserve" data-testid={`badge-stock-reserve-${r.productId}`}>In-house reserve</span>
              {r.code && <span className="stock-allergen-code" data-testid={`text-stock-allergen-code-${r.productId}`}>{r.code}</span>}
            </>
          ) : (
            <span className="stock-allergen-code" data-testid={`text-stock-allergen-code-${r.productId}`}>{r.code || 'Not assigned'}</span>
          )}
        </div>
      ),
    },
    { key: 'c', label: 'Concentration', render: (r) => formatAllergenConcentration(r.concentration) },
    { key: 'k', label: 'Category', render: (r) => r.category },
    { key: 'q', label: 'Displayed physical quantity', render: (r) => <><strong className="inv-mono stock-quantity"><span className="stock-quantity__number">{r.physicalQuantity}</span> {r.unit}</strong><span className="stock-sub">Usable: {r.quantity} {r.unit}{r.itemKind === 'in_house_reserve' ? ' (reserve only)' : ''}</span>{hasRemainingQuantity(r.unknownExpiryOpeningQuantity) && <span className="stock-sub">Unknown-expiry opening (not usable): {r.unknownExpiryOpeningQuantity} {r.unit}</span>}{r.state === 'catalogue_zero' && <span className="stock-sub">No displayed physical stock</span>}{Number(r.physicalUnallocatedQuantity) > 0 && <span className="stock-sub">Unallocated (included above): {r.physicalUnallocatedQuantity} {r.unit}</span>}{r.state === 'retained_product' && <span className="stock-sub">Retained product</span>}</> },
    { key: 'v', label: 'Actions', render: (r) => {
      const conc = formatAllergenConcentration(r.concentration);
      const batchCount = remainingBatchExpiries(r.physicalLots).length;
      const batchExpiryLabel = batchCount >= 2 ? `Batch expiry (${batchCount})` : 'Batch expiry';
      return <RowActions recordLabel={`${r.name} ${conc}`} className="stock-row-actions" inlineIconSize={14} actions={[
        { key: 'view', label: `View ${r.name} ${conc}`, menuLabel: 'View', icon: Eye, className: 'admin-button admin-button--secondary stock-view', inlineText: ' View', href: `${STOCK_STATUS_PATH}/${encodeURIComponent(r.productId)}`, state: { stockStatusList: listContext }, testId: `button-view-stock-${r.productId}` },
        batchCount > 0 && { key: 'batch-expiry', label: `${batchExpiryLabel} for ${r.name} ${conc}`, menuLabel: batchExpiryLabel, icon: Calendar, className: 'admin-button admin-button--secondary stock-view', inlineText: ` ${batchExpiryLabel}`, onSelect: (event, triggerRef) => setBatchExpiry({ row: r, returnFocusRef: triggerRef || (event?.currentTarget ? { current: event.currentTarget } : undefined) }), testId: `button-batch-expiry-stock-${r.productId}` },
        can.ledger && r.itemKind === 'allergen' && { key: 'ledger', label: `Ledger for ${r.name} ${conc}`, menuLabel: 'Ledger', icon: BookOpen, className: 'admin-button admin-button--secondary stock-view', inlineText: ' Ledger', onSelect: () => setLedger(r), testId: `button-ledger-stock-${r.productId}` },
        can.consumption && r.itemKind === 'allergen' && { key: 'consumption', label: `Consumption for ${r.name} ${conc}`, menuLabel: 'Consumption', icon: History, className: 'admin-button admin-button--secondary stock-view', inlineText: ' Consumption', href: CONSUMPTION_PATH, state: { stockStatusList: listContext }, testId: `link-consumption-stock-${r.productId}` },
        r.itemKind === 'allergen' && can.adjustment_create && { key: 'adjust', label: `Manual adjustment for ${r.name} ${conc}`, menuLabel: 'Manual adjustment', icon: SlidersHorizontal, className: 'admin-button admin-button--secondary stock-view', inlineText: ' Manual adjustment', onSelect: () => setAdjust(r), testId: `button-adjust-stock-${r.productId}` },
      ]} />;
    } },
  ];
  const filtersCurrent = Boolean(snap) && search.trim() === appliedSearch && snap.filters === filters;
  const disabled = loading || silent || Boolean(loadError) || !snap || unavailable || !filtersCurrent;
  return <AdminLayout title="Stock Status"><div className="stock-page">
    <div className="admin-page-head"><div><h1>Stock Status</h1></div>
    </div>
    {notice && <div className="admin-feedback" role="status" data-testid="status-stock-notice">{notice}</div>}
    {error && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="status-stock-error">{error}</div>}
    {loadError && <div className="admin-feedback admin-feedback--error inv-banner" role="alert"><p>{loadError}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => load()}>Retry</button></div>}
    {unavailable && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="status-stock-unavailable"><strong>Inventory unavailable.</strong> {snap.coverage.pendingReceipts} server receipt{snap.coverage.pendingReceipts === 1 ? ' has' : 's have'} not been initialized into inventory. No quantity is shown, because zero would be misleading.</div>}
    <section className="admin-panel stock-panel">
      <div className="stock-toolbar stock-toolbar--status">
        <div className="stock-status-toolbar__actions">
          {(disposal.read || can.consumption || can.consumption_edit || can.adjustment_create || can.adjustment_import || can.adjustment_edit) && <div className="stock-status-toolbar__links">
            {disposal.read && <><Link href="/admin/inventory/expiring" className="admin-button admin-button--secondary" data-testid="link-expiring-stock"><CalendarClock size={15} /> Expiring soon</Link>
            <Link href="/admin/inventory/disposal?product_type=allergens" state={{ stockStatusList: listContext }} className="admin-button admin-button--secondary" data-testid="link-expired-stock"><AlertTriangle size={15} /> Disposal</Link></>}
            {(can.consumption || can.consumption_edit) && <Link href={CONSUMPTION_PATH} state={{ stockStatusList: listContext }} className="admin-button admin-button--secondary" data-testid="link-order-consumption"><History size={15} /> Consumption</Link>}
            {(can.adjustment_create || can.adjustment_import || can.adjustment_edit) && <Link href={MANUAL_ADJUSTMENTS_PATH} state={{ stockStatusList: listContext }} className="admin-button admin-button--secondary" data-testid="link-manual-adjustments"><SlidersHorizontal size={15} /> Manual Adjustment</Link>}
          </div>}
          <div className="stock-status-toolbar__exports">
            <button type="button" className="admin-button admin-button--secondary" onClick={exportCsv} disabled={!can.export || disabled} data-testid="button-export-stock"><FileDown size={15} /> Export</button>
            <button type="button" className="admin-button" onClick={openReport} disabled={!can.export || disabled} data-testid="button-inventory-report"><FileText size={15} /> Inventory Report</button>
          </div>
        </div>
        <div className="master-filter-toolbar stock-status-toolbar__search-row">
          <div className="stock-search-group">
            <button type="button" className="admin-button admin-button--secondary" onClick={refresh} disabled={loading || silent} data-testid="button-refresh-stock"><RefreshCw size={15} aria-hidden="true" /> Refresh</button>
            <div className="admin-filter stock-search"><div className="admin-search"><Search size={16} aria-hidden="true" />
              <input id="stock-search" type="search" aria-label="Search stock" maxLength={200} value={search} placeholder="Name, concentration, ID or category"
                onChange={(event) => changeFilter(setSearch, event.target.value)} /></div></div>
          </div>
          <MasterFilterReset disabled={!hasFilters} onClick={resetFilters} testId="button-reset-stock-filters" />
        </div>
        <details className="stock-filter-disclosure">
          <summary><Filter size={15} aria-hidden="true" /> Filter records{activeFilters.length > 0 && ` · ${activeFilters.length} active`}<ChevronDown size={15} aria-hidden="true" /></summary>
          <div className="stock-filters">
        <div className="admin-filter"><label htmlFor="stock-status">Stock Status</label>
          <SearchableSelect viewportMenu id="stock-status" label="Stock Status" value={stockStatus} options={STOCK_STATUSES} placeholder="All statuses" clearable={stockStatus !== 'all'} onChange={(value) => changeFilter(setStockStatus, value || 'all')} /></div>
        <div className="admin-filter"><label htmlFor="stock-category">Allergen Category</label>
          <SearchableSelect viewportMenu id="stock-category" label="Allergen Category" value={category} options={[{ value: '', label: 'All categories' }, ...options.categories]} placeholder="All categories" onChange={(value) => changeFilter(setCategory, value)} /></div>
        <div className="admin-filter stock-product"><label htmlFor="stock-product">Allergens</label>
          <StockAllergenSelect values={productIds} options={options.allergens} onChange={(values) => changeFilter(setProductIds, values)} /></div>
          </div>
        </details>
      </div>
      {snap && !unavailable && <div className="stock-scope" id="stock-snapshot-context" data-testid="text-stock-scope">
        <p><strong>Server snapshot</strong> · As of {timestamp(snap.asOf)}</p>
        <p>Includes usable stock, Unallocated stock, non-usable unknown-expiry openings, and unexpired in-house reserves (reserve only; 0.00 usable). Allergens expire at 00:00 IST on their expiry date.</p>
      </div>}
      {loading ? <div role="status" aria-live="polite" className="admin-empty"><strong>Loading stock snapshot…</strong></div>
        : unavailable || loadError ? null
        : rows.length ? <div className="stock-list-table" aria-describedby="stock-snapshot-context"><DataTable columns={columns} rows={pg.pageRows} rowOffset={pg.startIndex} rowKey={(r) => r.productId} label="Stock status" testIdPrefix="stock" /></div>
        : <div className="admin-empty" role="status"><strong>No products match these filters</strong><p>Change the search, stock status, category or selected allergens. All filters apply together.</p>
          <button type="button" className="admin-button admin-button--secondary" onClick={resetFilters}>Reset filters</button></div>}
      {!unavailable && !loadError && snap && <TablePagination {...pg} filtered={rows.length} total={snap.total ?? rows.length} label={rows.length === 1 ? 'product' : 'products'} onPageChange={pg.setPage} onPageSizeChange={pg.setPageSize} testId="text-stock-count" />}
    </section>
    {batchExpiry && <StockBatchExpiryDialog row={rows.find((r) => r.productId === batchExpiry.row.productId) || batchExpiry.row} returnFocusRef={batchExpiry.returnFocusRef} onClose={() => setBatchExpiry(null)} />}
    {ledger && <StockLedger row={ledger} onClose={() => setLedger(null)} />}
    {adjust && <StockAdjustment row={adjust} onClose={() => setAdjust(null)} onCommitted={() => { setLedger(null); setNotice('Adjustment recorded. Reloading current stock.'); load(); }} />}
    {report && <StockStatusReport {...report} onClose={() => setReport(null)} />}
  </div></AdminLayout>;
}
