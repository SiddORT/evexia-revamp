import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowLeft, ChevronDown, Download, FileUp, Filter, Pencil, Plus, RefreshCw, Search, X } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import MasterFilterReset from '../../components/admin/MasterFilterReset.jsx';
import StockAdjustment from '../../components/admin/StockAdjustment.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { hasCapability, isSuperAdminIdentity } from '../../auth/capabilities.js';
import { adjustmentFilters, exportAdjustments, listAdjustments } from '../../services/serverInventory.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { displayQuantity } from '../../services/quantities.js';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';
import { MANUAL_ADJUSTMENTS_PATH, STOCK_PRODUCT_ID, STOCK_STATUS_PATH, stockListContext } from '../../services/stockStatusNavigation.js';
import '../../stockStatus.css';
import '../../inventoryServer.css';

const EMPTY = { query: '', category: '', allergen: '', direction: 'all', location: '', batch: '', from_date: '', to_date: '' };
const EMPTY_OPTIONS = { categories: [], allergens: [], locations: [], batches: [] };
const DIRECTION_OPTIONS = [
  { value: 'all', label: 'All directions' },
  { value: 'add', label: 'Add' },
  { value: 'reduce', label: 'Reduce' },
];

function urlAllergenId() {
  return new URLSearchParams(window.location.search).get('allergen_id') || '';
}

export default function ManualAdjustments() {
  const { user } = useAdminSession();
  const canOpen = ['adjustment_edit', 'adjustment_create', 'adjustment_import']
    .some((action) => hasCapability(user, 'stock_status', action));
  if (!canOpen) {
    return (
      <AdminLayout title="Manual Adjustment">
        <div className="admin-empty" role="alert" data-testid="status-adjustments-denied">
          <strong>Access restricted</strong>
          <p>A manual adjustment permission is required.</p>
        </div>
      </AdminLayout>
    );
  }
  return <ManualAdjustmentsInner key={user?.id} />;
}

function ManualAdjustmentsInner() {
  const { user } = useAdminSession();
  const isSuper = isSuperAdminIdentity(user);
  const canEdit = isSuper || hasCapability(user, 'stock_status', 'adjustment_edit');
  const canCreate = hasCapability(user, 'stock_status', 'adjustment_create');
  const canImport = hasCapability(user, 'stock_status', 'adjustment_import');
  const [, navigate] = useLocation();
  const owner = user?.id || '';
  const { timestamp, date } = useAdminDateFormatters();
  const [returnContext] = useState(() => stockListContext(window.history.state, owner));
  const [allergenId, setAllergenId] = useState(urlAllergenId);
  const [draft, setDraft] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [tick, setTick] = useState(0);
  const [optionsTick, setOptionsTick] = useState(0);
  const [result, setResult] = useState(null);
  const [filterOptions, setFilterOptions] = useState(EMPTY_OPTIONS);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [exporting, setExporting] = useState(false);
  const exportBusy = useRef(false);

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setApplied({
      ...draft,
      query: draft.query.trim(),
      category: draft.category.trim(),
      allergen: draft.allergen.trim(),
      location: draft.location.trim(),
      batch: draft.batch.trim(),
    }), 300);
    return () => clearTimeout(t);
  }, [draft]);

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

  const filtersPending = ['query', 'category', 'allergen', 'location', 'batch'].some((k) => draft[k].trim() !== applied[k])
    || draft.direction !== applied.direction || draft.from_date !== applied.from_date || draft.to_date !== applied.to_date;
  const dateError = draft.from_date && draft.to_date && draft.from_date > draft.to_date ? 'From date must be on or before To date.' : '';
  const shortcutError = allergenId && !STOCK_PRODUCT_ID.test(allergenId) ? 'Invalid allergen reference. Reset the filters or return to Stock Status.' : '';
  const filterParams = useMemo(() => ({
    query: applied.query,
    allergen_id: allergenId,
    category: applied.category,
    allergen: applied.allergen,
    direction: applied.direction,
    location: applied.location,
    batch: applied.batch,
    from_date: applied.from_date,
    to_date: applied.to_date,
  }), [applied, allergenId]);
  const params = useMemo(() => ({ ...filterParams, offset: (page - 1) * pageSize, limit: pageSize }), [filterParams, page, pageSize]);
  const requestKey = JSON.stringify([owner, params, tick, draft]);

  useEffect(() => {
    if (!owner || dateError || shortcutError || filtersPending) return undefined;
    const c = new AbortController();
    listAdjustments(params, c.signal)
      .then((data) => { if (!c.signal.aborted) setResult({ key: requestKey, data }); })
      .catch((e) => { if (!c.signal.aborted) setResult({ key: requestKey, error: e.message || 'Manual adjustments could not be loaded.' }); });
    return () => c.abort();
  }, [requestKey, owner, params, dateError, shortcutError, filtersPending]);

  useEffect(() => {
    if (!owner || dateError || shortcutError) return undefined;
    const c = new AbortController();
    setOptionsLoading(true);
    setOptionsError('');
    adjustmentFilters({
      from_date: applied.from_date,
      to_date: applied.to_date,
      category: applied.category,
      allergen: applied.allergen,
      allergen_id: allergenId || undefined,
    }, c.signal)
      .then((data) => {
        if (!c.signal.aborted) {
          const nextBatches = data?.batches || [];
          setFilterOptions({
            categories: data?.categories || [],
            allergens: (data?.allergens || []).map((o) => {
              const conc = formatAllergenConcentration(o.concentration);
              return { value: o.value, label: `${o.label}${conc ? ` - ${conc}` : ''}` };
            }),
            locations: data?.locations || [],
            batches: nextBatches,
          });
          if (applied.allergen || allergenId) {
            const allowedBatches = new Set(nextBatches.map((o) => o.value));
            setDraft((d) => (d.batch && !allowedBatches.has(d.batch.trim()) ? { ...d, batch: '' } : d));
            setApplied((a) => (a.batch && !allowedBatches.has(a.batch) ? { ...a, batch: '' } : a));
          }
          setOptionsLoading(false);
          setOptionsError('');
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          setOptionsLoading(false);
          setOptionsError(e.message || 'Filter options could not be loaded.');
        }
      });
    return () => c.abort();
  }, [owner, applied.from_date, applied.to_date, applied.category, applied.allergen, allergenId, dateError, shortcutError, tick, optionsTick]);

  const current = result?.key === requestKey ? result : null;
  const loading = !dateError && !shortcutError && !current;
  const error = dateError || shortcutError || current?.error || '';
  const items = current?.data?.items || [];
  const filtered = current?.data?.filtered ?? 0;
  const pageCount = Math.max(1, Math.ceil(filtered / pageSize));
  useEffect(() => { if (current?.data && page > pageCount) setPage(pageCount); }, [current, page, pageCount]);

  const hasFilters = Boolean(
    allergenId
    || draft.query || draft.category || draft.allergen || draft.direction !== 'all'
    || draft.location || draft.batch || draft.from_date || draft.to_date,
  );
  const activeCount = Number(Boolean(draft.category))
    + Number(Boolean(draft.allergen))
    + Number(draft.direction !== 'all')
    + Number(Boolean(draft.location))
    + Number(Boolean(draft.batch))
    + Number(Boolean(draft.from_date))
    + Number(Boolean(draft.to_date))
    + Number(Boolean(allergenId));

  const activeAllergenItem = allergenId ? items.find((r) => r.productId === allergenId) : null;
  const activeAllergenOption = allergenId ? filterOptions.allergens.find((o) => o.value === allergenId) : null;
  const categorySelectOptions = useMemo(() => {
    const list = filterOptions.categories;
    const extra = draft.category && !list.some((o) => o.value === draft.category) ? [{ value: draft.category, label: draft.category }] : [];
    return [{ value: '', label: 'All categories' }, ...extra, ...list];
  }, [filterOptions.categories, draft.category]);
  const allergenSelectOptions = useMemo(() => {
    const list = filterOptions.allergens;
    const extra = draft.allergen && !list.some((o) => o.value === draft.allergen) ? [{ value: draft.allergen, label: draft.allergen }] : [];
    return [{ value: '', label: 'All allergens' }, ...extra, ...list];
  }, [filterOptions.allergens, draft.allergen]);
  const locationSelectOptions = useMemo(() => {
    const list = filterOptions.locations;
    const extra = draft.location && !list.some((o) => o.value === draft.location) ? [{ value: draft.location, label: draft.location }] : [];
    return [{ value: '', label: 'All locations' }, ...extra, ...list];
  }, [filterOptions.locations, draft.location]);
  const batchSelectOptions = useMemo(() => {
    const list = filterOptions.batches;
    const extra = draft.batch && !list.some((o) => o.value === draft.batch) ? [{ value: draft.batch, label: draft.batch }] : [];
    return [{ value: '', label: 'All batches / lots' }, ...extra, ...list];
  }, [filterOptions.batches, draft.batch]);
  const change = (key, value) => { setDraft((d) => ({ ...d, [key]: value })); setPage(1); };
  const changeImmediate = (key, value) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setApplied((a) => ({ ...a, [key]: typeof value === 'string' ? value.trim() : value }));
    setPage(1);
  };
  const reset = () => { setDraft(EMPTY); setApplied(EMPTY); setAllergenId(''); setPage(1); };
  const retry = () => setTick((t) => t + 1);

  async function handleExport() {
    if (exportBusy.current || loading || Boolean(error) || filtersPending || !filtered) return;
    exportBusy.current = true;
    setExporting(true);
    setNotice('');
    setActionError('');
    try {
      const blob = await exportAdjustments(filterParams);
      downloadServerBlob(blob, 'evexia-manual-adjustments.xlsx');
      setNotice(`Excel export prepared for ${filtered} matching adjustment record${filtered === 1 ? '' : 's'}.`);
    } catch (e) {
      setActionError(e.message || 'Manual adjustment Excel export failed. Retry.');
    } finally {
      exportBusy.current = false;
      setExporting(false);
    }
  }

  const initialAdjustRow = useMemo(() => {
    if (!allergenId || !STOCK_PRODUCT_ID.test(allergenId)) return null;
    if (activeAllergenItem) {
      return {
        productId: activeAllergenItem.productId,
        name: activeAllergenItem.productName,
        concentration: activeAllergenItem.concentration,
        unit: activeAllergenItem.unit || 'ml',
        itemKind: 'allergen',
      };
    }
    return { productId: allergenId, itemKind: 'allergen' };
  }, [allergenId, activeAllergenItem]);

  function openNewAdjustment() {
    setActionError('');
    setEditingRecord(null);
    setAdjustOpen(true);
  }

  function openEditAdjustment(record) {
    setActionError('');
    setAdjustOpen(false);
    setEditingRecord(record);
  }

  const columns = [
    { key: 'sr', label: 'Sr No', render: (_r, i) => i + 1 },
    { key: 'at', label: 'Recorded', render: (r) => <>{timestamp(r.createdAt)}<span className="stock-sub">{r.actor}{r.version > 1 ? ` · rev ${r.version}` : ''}</span></> },
    {
      key: 'allergen',
      label: 'Allergen',
      render: (r) => (
        <div className="stock-product-identity">
          <strong className="admin-table__name">{r.productName}</strong>
          {r.categoryName && (
            <span className="stock-sub" data-testid={`text-adjustment-allergen-category-${r.id}`}>
              {r.categoryName}
            </span>
          )}
          <span className="stock-sub">{formatAllergenConcentration(r.concentration)}</span>
        </div>
      ),
    },
    {
      key: 'direction',
      label: 'Direction',
      render: (r) => (
        <span className={`admin-badge ${r.direction === 'add' ? 'admin-badge--active' : 'admin-badge--inactive'}`}>
          {r.direction === 'add' ? 'Add' : 'Reduce'}
        </span>
      ),
    },
    { key: 'qty', label: 'Quantity', render: (r) => <span className="inv-mono">{displayQuantity(r.quantity)} {r.unit}</span> },
    {
      key: 'balance',
      label: 'Lot balance',
      render: (r) => (
        <>
          <span className="inv-mono">{displayQuantity(r.before)} → {displayQuantity(r.after)}</span>
          <span className="stock-sub inv-mono">Change {r.delta}</span>
        </>
      ),
    },
    { key: 'location', label: 'Storage location', render: (r) => r.locationName || 'Unallocated' },
    {
      key: 'batch',
      label: 'Batch / Lot',
      render: (r) => (
        <>
          {r.batchNo || (r.lotId ? 'Existing lot' : '—')}
          {r.expiryDate && <span className="stock-sub">Exp {date(r.expiryDate)}</span>}
        </>
      ),
    },
    { key: 'reason', label: 'Reason', render: (r) => r.reason },
    ...(canEdit ? [{
      key: 'actions',
      label: 'Actions',
      render: (r) => (
        <button
          type="button"
          className="admin-button admin-button--secondary admin-button--sm"
          onClick={() => openEditAdjustment(r)}
          data-testid={`button-edit-adjustment-${r.id}`}
        >
          <Pencil size={14} aria-hidden="true" /> Edit
        </button>
      ),
    }] : []),
  ];

  const offset = (page - 1) * pageSize;

  return (
    <AdminLayout title="Manual Adjustment">
      <div className="stock-page">
        <div className="admin-page-head">
          <div><h1>Manual Adjustment</h1></div>
          <div className="stock-actions">
            {returnContext && (
              <Link href={STOCK_STATUS_PATH} state={{ stockStatusList: returnContext }} className="admin-button admin-button--secondary" data-testid="link-adjustments-back">
                <ArrowLeft size={15} aria-hidden="true" /> Stock status
              </Link>
            )}
              <>
                {canImport && <button
                  type="button"
                  className="admin-button admin-button--secondary"
                  onClick={() => navigate(`${MANUAL_ADJUSTMENTS_PATH}/import`)}
                  data-testid="button-import-adjustments"
                >
                  <FileUp size={15} aria-hidden="true" /> Import
                </button>}
                {isSuper && <button
                  type="button"
                  className="admin-button admin-button--secondary"
                  onClick={() => void handleExport()}
                  disabled={exporting || loading || Boolean(error) || filtersPending || !filtered}
                  data-testid="button-export-adjustments"
                >
                  <Download size={15} aria-hidden="true" /> {exporting ? 'Preparing…' : 'Export Excel'}
                </button>}
                {canCreate && <button
                  type="button"
                  className="admin-button"
                  onClick={openNewAdjustment}
                  data-testid="button-new-adjustment"
                >
                  <Plus size={15} aria-hidden="true" /> New manual adjustment
                </button>}
              </>
          </div>
        </div>
        {notice && <div className="admin-feedback" role="status" data-testid="status-adjustments-notice">{notice}</div>}
        {actionError && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="status-adjustments-action-error">{actionError}</div>}
        <section className="admin-panel stock-panel">
          <div className="stock-toolbar stock-toolbar--listing">
            <div className="master-filter-toolbar">
              <div className="stock-search-group">
                <button type="button" className="admin-button admin-button--secondary" onClick={retry} disabled={loading} data-testid="button-refresh-adjustments">
                  <RefreshCw size={15} aria-hidden="true" /> Refresh
                </button>
                <div className="admin-filter stock-search">
                  <div className="admin-search">
                    <Search size={16} aria-hidden="true" />
                    <input
                      type="search"
                      aria-label="Search manual adjustments"
                      maxLength={200}
                      value={draft.query}
                      placeholder="Allergen, batch, location, reason or actor"
                      onChange={(e) => change('query', e.target.value)}
                      data-testid="input-adjustments-search"
                    />
                  </div>
                </div>
              </div>
              <div className="stock-toolbar-actions stock-toolbar-actions--compact">
                <MasterFilterReset disabled={!hasFilters} onClick={reset} testId="button-reset-adjustments-filters" />
              </div>
            </div>
            {allergenId && (
              <p className="stock-sub" data-testid="text-adjustments-allergen-id">
                Filtered allergen: <strong>{activeAllergenItem ? activeAllergenItem.productName : activeAllergenOption ? activeAllergenOption.label : 'Selected allergen'}</strong>{' '}
                <button type="button" className="admin-icon-button" aria-label="Clear allergen filter" onClick={() => { setAllergenId(''); setPage(1); }} data-testid="button-clear-adjustments-allergen">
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
                <div className="admin-filter">
                  <label htmlFor="adjustments-filter-direction">Direction</label>
                  <SearchableSelect
                    viewportMenu
                    id="adjustments-filter-direction"
                    label="Direction"
                    value={draft.direction}
                    options={DIRECTION_OPTIONS}
                    placeholder="All directions"
                    clearable={draft.direction !== 'all'}
                    onChange={(value) => changeImmediate('direction', value || 'all')}
                  />
                </div>
                <div className="admin-filter">
                  <label htmlFor="adjustments-filter-category">Allergen Category</label>
                  <SearchableSelect
                    viewportMenu
                    id="adjustments-filter-category"
                    label="Allergen Category"
                    value={draft.category}
                    options={categorySelectOptions}
                    placeholder="All categories"
                    loading={optionsLoading}
                    onChange={(value) => changeImmediate('category', value)}
                  />
                </div>
                <div className="admin-filter">
                  <label htmlFor="adjustments-filter-allergen">Allergen</label>
                  <SearchableSelect
                    viewportMenu
                    id="adjustments-filter-allergen"
                    label="Allergen"
                    value={draft.allergen}
                    options={allergenSelectOptions}
                    placeholder="All allergens"
                    loading={optionsLoading}
                    onChange={(value) => changeImmediate('allergen', value)}
                  />
                </div>
                <div className="admin-filter">
                  <label htmlFor="adjustments-filter-location">Location</label>
                  <SearchableSelect
                    viewportMenu
                    id="adjustments-filter-location"
                    label="Location"
                    value={draft.location}
                    options={locationSelectOptions}
                    placeholder="All locations"
                    loading={optionsLoading}
                    onChange={(value) => changeImmediate('location', value)}
                  />
                </div>
                <div className="admin-filter">
                  <label htmlFor="adjustments-filter-batch">Batch or lot ID</label>
                  <SearchableSelect
                    viewportMenu
                    id="adjustments-filter-batch"
                    label="Batch or lot ID"
                    value={draft.batch}
                    options={batchSelectOptions}
                    placeholder="All batches / lots"
                    loading={optionsLoading}
                    onChange={(value) => changeImmediate('batch', value)}
                  />
                </div>
                <div className="admin-filter">
                  <label htmlFor="adjustments-filter-from">From date (UTC)</label>
                  <input id="adjustments-filter-from" type="date" className="stock-record-filters__control" value={draft.from_date} max={draft.to_date || undefined} aria-invalid={Boolean(dateError)} onChange={(e) => changeImmediate('from_date', e.target.value)} data-testid="input-adjustments-from" />
                </div>
                <div className="admin-filter">
                  <label htmlFor="adjustments-filter-to">To date (UTC)</label>
                  <input id="adjustments-filter-to" type="date" className="stock-record-filters__control" value={draft.to_date} min={draft.from_date || undefined} aria-invalid={Boolean(dateError)} onChange={(e) => changeImmediate('to_date', e.target.value)} data-testid="input-adjustments-to" />
                </div>
              </div>
              {optionsError && (
                <div className="admin-feedback admin-feedback--error inv-banner" role="alert" data-testid="status-adjustments-filter-options-error">
                  <p>{optionsError}</p>
                  <button type="button" className="admin-button admin-button--secondary" onClick={() => setOptionsTick((t) => t + 1)} data-testid="button-retry-adjustments-filter-options">Retry</button>
                </div>
              )}
            </details>
          </div>
          {error ? (
            <div className="admin-empty" role="alert" data-testid="status-adjustments-error">
              <strong>Manual adjustments could not be loaded</strong>
              <p>{error}</p>
              {shortcutError
                ? <button type="button" className="admin-button" onClick={reset}>Reset filters</button>
                : !dateError && <button type="button" className="admin-button" onClick={retry} data-testid="button-retry-adjustments">Try again</button>}
            </div>
          ) : loading ? (
            <div role="status" aria-live="polite" className="admin-empty" data-testid="status-adjustments-loading">
              <strong>Loading manual adjustments…</strong>
            </div>
          ) : !items.length ? (
            <div className="admin-empty" role="status" data-testid="status-adjustments-empty">
              <strong>{hasFilters ? 'No manual adjustments match these filters' : 'No manual adjustments recorded'}</strong>
              {hasFilters && <button type="button" className="admin-button admin-button--secondary" onClick={reset}>Reset filters</button>}
            </div>
          ) : (
            <DataTable columns={columns} rows={items} rowOffset={offset} rowKey={(r) => r.id} label="Manual adjustments" testIdPrefix="adjustment" />
          )}
          {!error && current?.data && (
            <TablePagination
              page={page}
              pageSize={pageSize}
              pageCount={pageCount}
              filtered={filtered}
              total={current.data.total ?? filtered}
              label="manual adjustment records"
              onPageChange={setPage}
              onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
              testId="text-adjustments-count"
            />
          )}
        </section>

        {adjustOpen && canCreate && (
          <StockAdjustment
            row={initialAdjustRow}
            allowAllergenSelect
            onClose={() => setAdjustOpen(false)}
            onCommitted={() => {
              setNotice('Manual adjustment recorded.');
              setTick((t) => t + 1);
            }}
          />
        )}
        {editingRecord && canEdit && (
          <StockAdjustment
            key={editingRecord.id}
            editRecord={editingRecord}
            onClose={() => setEditingRecord(null)}
            onCommitted={() => {
              setNotice('Manual adjustment updated.');
              setTick((t) => t + 1);
            }}
          />
        )}
      </div>
    </AdminLayout>
  );
}
