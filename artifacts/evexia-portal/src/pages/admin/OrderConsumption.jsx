import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { ArrowLeft, ChevronDown, Download, Filter, LayoutGrid, Pencil, Plus, RefreshCw, Search, Table2 } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import Dialog from '../../components/admin/Dialog.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import MasterFilterReset from '../../components/admin/MasterFilterReset.jsx';
import ManualConsumptionDialog from '../../components/admin/ManualConsumptionDialog.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { canReadResource, hasCapability } from '../../auth/capabilities.js';
import { exportOrderConsumption, listOrderConsumption, orderConsumptionFilters } from '../../services/serverInventory.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { displayQuantity } from '../../services/quantities.js';
import { STOCK_STATUS_PATH, stockListContext } from '../../services/stockStatusNavigation.js';
import '../../stockStatus.css';
import '../../inventoryServer.css';

const EMPTY = { query: '', suborder: '', category: '', allergen: '', batch: '', location: '', from_date: '', to_date: '' };
const EMPTY_OPTIONS = { suborders: [], categories: [], allergens: [], batches: [], locations: [] };
const FILTER_FIELDS = [
  ['suborder', 'Suborder', 'All suborders', 'suborders'],
  ['category', 'Allergen Category', 'All categories', 'categories'],
  ['allergen', 'Allergen', 'All allergens', 'allergens'],
  ['batch', 'Batch', 'All batches', 'batches'],
  ['location', 'Location', 'All locations', 'locations'],
];

export default function OrderConsumption() {
  const { user } = useAdminSession();
  const canView = hasCapability(user, 'stock_status', 'consumption') || hasCapability(user, 'stock_status', 'consumption_edit');
  if (!canView) {
    return (
      <AdminLayout title="Consumption">
        <div className="admin-empty" role="alert" data-testid="status-consumption-denied">
          <strong>Access restricted</strong>
          <p>Order use or Edit manual consumption permission is required.</p>
        </div>
      </AdminLayout>
    );
  }
  return <OrderConsumptionInner key={user?.id} />;
}

function OrderConsumptionInner() {
  const { user } = useAdminSession();
  const canCreateOrExport = hasCapability(user, 'stock_status', 'consumption');
  const canEditManual = hasCapability(user, 'stock_status', 'consumption_edit');
  const owner = user?.id || '';
  const { timestamp } = useAdminDateFormatters();
  const [returnContext] = useState(() => stockListContext(window.history.state, owner));
  const [draft, setDraft] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [view, setView] = useState('table');
  const [tick, setTick] = useState(0);
  const [optionsTick, setOptionsTick] = useState(0);
  const [result, setResult] = useState(null);
  const [filterOptions, setFilterOptions] = useState(EMPTY_OPTIONS);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState('');
  const [exportError, setExportError] = useState('');
  const [showManualDialog, setShowManualDialog] = useState(false);
  const [remarkRecord, setRemarkRecord] = useState(null);
  const [editingManual, setEditingManual] = useState(null);
  const exportBusy = useRef(false);
  const showOrderLink = canReadResource(user, 'immunotherapy');

  useEffect(() => {
    const next = {
      ...draft,
      query: draft.query.trim(),
      suborder: draft.suborder.trim(),
      category: draft.category.trim(),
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

  const filtersPending = Object.keys(EMPTY).some((key) => draft[key].trim() !== applied[key]);
  const dateError = draft.from_date && draft.to_date && draft.from_date > draft.to_date ? 'From date must be on or before To date.' : '';
  const filterParams = applied;
  const params = useMemo(() => ({ ...filterParams, offset: (page - 1) * pageSize, limit: pageSize }), [filterParams, page, pageSize]);
  const requestKey = JSON.stringify([owner, params, tick, draft]);

  useEffect(() => {
    if (!owner || dateError || filtersPending) return undefined;
    const c = new AbortController();
    listOrderConsumption(params, c.signal)
      .then((data) => { if (!c.signal.aborted) setResult({ key: requestKey, data }); })
      .catch((e) => { if (!c.signal.aborted) setResult({ key: requestKey, error: e.message || 'Consumption could not be loaded.' }); });
    return () => c.abort();
  }, [requestKey, owner, params, dateError, filtersPending]);

  useEffect(() => {
    if (!owner || dateError) return undefined;
    const c = new AbortController();
    setOptionsLoading(true);
    setOptionsError('');
    orderConsumptionFilters({
      from_date: applied.from_date,
      to_date: applied.to_date,
      category: applied.category,
      allergen: applied.allergen,
    }, c.signal)
      .then((data) => {
        if (!c.signal.aborted) {
          const nextBatches = data?.batches || [];
          setFilterOptions({
            suborders: data?.suborders || [],
            categories: data?.categories || [],
            allergens: data?.allergens || [],
            batches: nextBatches,
            locations: data?.locations || [],
          });
          if (applied.allergen) {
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
  }, [owner, applied.from_date, applied.to_date, applied.category, applied.allergen, dateError, tick, optionsTick]);

  const current = result?.key === requestKey ? result : null;
  const loading = !dateError && !current;
  const error = dateError || current?.error || '';
  const items = current?.data?.items || [];
  const filtered = current?.data?.filtered ?? 0;
  const pageCount = Math.max(1, Math.ceil(filtered / pageSize));
  useEffect(() => { if (current?.data && page > pageCount) setPage(pageCount); }, [current, page, pageCount]);

  const hasFilters = Boolean(Object.values(draft).some(Boolean));
  const activeCount = Object.entries(draft).filter(([k, v]) => k !== 'query' && v).length;
  const change = (key, value) => { setDraft((d) => ({ ...d, [key]: value })); setPage(1); };
  const changeImmediate = (key, value) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setApplied((a) => ({ ...a, [key]: value.trim() }));
    setPage(1);
  };
  const reset = () => { setDraft(EMPTY); setApplied(EMPTY); setPage(1); };
  const retry = () => setTick((t) => t + 1);

  async function handleExport() {
    if (exportBusy.current || loading || Boolean(error) || filtersPending || !filtered) return;
    exportBusy.current = true;
    setExporting(true);
    setNotice('');
    setExportError('');
    try {
      const blob = await exportOrderConsumption(filterParams);
      downloadServerBlob(blob, 'evexia-consumption.xlsx');
      setNotice(`Excel export prepared for ${filtered} matching consumption record${filtered === 1 ? '' : 's'}.`);
    } catch (e) {
      setExportError(e.message || 'Consumption Excel export failed. Retry.');
    } finally {
      exportBusy.current = false;
      setExporting(false);
    }
  }

  function handleManualCreated(saved) {
    setShowManualDialog(false);
    setExportError('');
    setNotice(
      `Manual consumption recorded: ${displayQuantity(saved.quantity)} ${saved.unit} of ${saved.allergenName}`
      + (saved.orderNumber ? ` for ${saved.orderNumber}` : '')
      + `. Remaining lot/location balance: ${saved.after} ${saved.unit}.`,
    );
    setPage(1);
    setTick((t) => t + 1);
  }

  function handleManualEdited(saved) {
    setEditingManual(null);
    setExportError('');
    setNotice(
      `Manual consumption updated: ${displayQuantity(saved.quantity)} ${saved.unit} of ${saved.allergenName}`
      + (saved.orderNumber ? ` for ${saved.orderNumber}` : '')
      + `. Remaining lot/location balance: ${saved.after} ${saved.unit}.`,
    );
    setTick((t) => t + 1);
  }

  const fields = [
    { key: 'consumed', label: 'Consumed', render: (r) => timestamp(r.consumedAt) },
    {
      key: 'source',
      label: 'Source',
      render: (r) => (
        <span className={`admin-status ${r.source === 'manual' ? 'admin-status--warning' : 'admin-status--active'}`}>
          {r.source === 'manual' ? 'Manual' : 'Order'}
        </span>
      ),
    },
    {
      key: 'order',
      label: 'Order / Suborder',
      render: (r) => {
        const hasOrder = Boolean(r.orderNumber);
        const isManual = r.source === 'manual';
        const suborderText = isManual ? (r.suborder || '') : (r.suborder || 'Unavailable');
        const hasHistorical = !isManual && r.attribution === 'unique_historical';
        if (!hasOrder && !suborderText && !hasHistorical) {
          return <span className="stock-sub">—</span>;
        }
        return (
          <div className="consumption-order-cell">
            {hasOrder && (
              <span className="consumption-order-cell__order">
                {showOrderLink && r.orderId
                  ? <Link href={`/admin/orders/immunotherapy/${encodeURIComponent(r.orderId)}`} data-testid={`link-consumption-order-${r.id}`}>{r.orderNumber}</Link>
                  : <span className="inv-mono">{r.orderNumber}</span>}
              </span>
            )}
            {suborderText && <span className="consumption-order-cell__sub">{suborderText}</span>}
            {hasHistorical && <span className="stock-sub">Unique historical</span>}
          </div>
        );
      },
    },
    {
      key: 'allergen',
      label: 'Allergen',
      render: (r) => (
        <div className="stock-product-identity">
          <strong className="admin-table__name">{r.allergenName}</strong>
          {r.categoryName && (
            <span className="stock-sub" data-testid={`text-consumption-allergen-category-${r.id}`}>
              {r.categoryName}
            </span>
          )}
          {r.allergenCode && (
            <span className="stock-allergen-code" data-testid={`text-consumption-allergen-code-${r.id}`}>
              {r.allergenCode}
            </span>
          )}
        </div>
      ),
    },
    { key: 'batch', label: 'Batch', render: (r) => r.batchNo || 'Batch unavailable' },
    { key: 'location', label: 'Storage location', render: (r) => r.locationName },
    { key: 'qty', label: 'Consumed quantity', render: (r) => <span className="inv-mono" data-testid={`text-consumption-qty-${r.id}`}>{displayQuantity(r.quantity)} {r.unit}</span> },
    {
      key: 'remark',
      label: 'Remark',
      render: (r) => {
        const text = String(r.reason ?? '').trim();
        if (!text) return <span className="stock-sub">—</span>;
        return (
          <div className="consumption-remark">
            <span className="consumption-remark__text" title={text} data-testid={`text-consumption-remark-${r.id}`}>
              {text}
            </span>
            <button
              type="button"
              className="consumption-remark__trigger"
              onClick={() => setRemarkRecord(r)}
              aria-label={`View full remark for ${r.allergenName}`}
              data-testid={`button-view-remark-${r.id}`}
            >
              View full
            </button>
          </div>
        );
      },
    },
  ];
  const columns = [
    { key: 'sr', label: 'Sr No', render: (_r, i) => i + 1 },
    ...fields,
    ...(canEditManual ? [{
      key: 'actions',
      label: 'Actions',
      render: (r) => (
        r.source === 'manual' ? (
          <button
            type="button"
            className="admin-button admin-button--secondary admin-button--sm"
            onClick={() => setEditingManual(r)}
            data-testid={`button-edit-consumption-${r.id}`}
          >
            <Pencil size={14} aria-hidden="true" /> Edit
          </button>
        ) : <span className="stock-sub">—</span>
      ),
    }] : []),
  ];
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
            {canCreateOrExport && (
              <>
                <button
                  type="button"
                  className="admin-button"
                  onClick={() => setShowManualDialog(true)}
                  data-testid="button-add-manual-consumption"
                >
                  <Plus size={15} aria-hidden="true" /> Add manual consumption
                </button>
                <button
                  type="button"
                  className="admin-button admin-button--secondary"
                  onClick={() => void handleExport()}
                  disabled={exporting || loading || Boolean(error) || filtersPending || !filtered}
                  data-testid="button-export-consumption"
                >
                  <Download size={15} aria-hidden="true" /> {exporting ? 'Preparing…' : 'Export Excel'}
                </button>
              </>
            )}
          </div>
        </div>
        {notice && <div className="admin-feedback" role="status" data-testid="status-consumption-export">{notice}</div>}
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
                      aria-label="Search order, suborder, or reason"
                      maxLength={200}
                      value={draft.query}
                      placeholder="Order, suborder, or reason"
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
            <details className="stock-filter-disclosure">
              <summary>
                <Filter size={15} aria-hidden="true" /> Filter records{activeCount > 0 && ` · ${activeCount} active`}
                <ChevronDown size={15} aria-hidden="true" />
              </summary>
              <div className="stock-record-filters">
                {FILTER_FIELDS.map(([key, label, allLabel, optionKey]) => {
                  const list = filterOptions[optionKey] || [];
                  const currentValue = draft[key];
                  const hasSelected = currentValue && !list.some((o) => o.value === currentValue);
                  const selectOptions = [
                    { value: '', label: allLabel },
                    ...(hasSelected ? [{ value: currentValue, label: currentValue }] : []),
                    ...list,
                  ];
                  return (
                    <div key={key} className="admin-filter">
                      <label htmlFor={`consumption-filter-${key}`}>{label}</label>
                      <SearchableSelect
                        viewportMenu
                        id={`consumption-filter-${key}`}
                        label={label}
                        value={currentValue}
                        options={selectOptions}
                        placeholder={allLabel}
                        loading={optionsLoading}
                        onChange={(value) => changeImmediate(key, value)}
                      />
                    </div>
                  );
                })}
                <div className="admin-filter">
                  <label htmlFor="consumption-filter-from">From date (UTC)</label>
                  <input id="consumption-filter-from" type="date" className="stock-record-filters__control" value={draft.from_date} max={draft.to_date || undefined} aria-invalid={Boolean(dateError)} onChange={(e) => changeImmediate('from_date', e.target.value)} data-testid="input-consumption-from" />
                </div>
                <div className="admin-filter">
                  <label htmlFor="consumption-filter-to">To date (UTC)</label>
                  <input id="consumption-filter-to" type="date" className="stock-record-filters__control" value={draft.to_date} min={draft.from_date || undefined} aria-invalid={Boolean(dateError)} onChange={(e) => changeImmediate('to_date', e.target.value)} data-testid="input-consumption-to" />
                </div>
              </div>
              {optionsError && (
                <div className="admin-feedback admin-feedback--error inv-banner" role="alert" data-testid="status-consumption-filter-options-error">
                  <p>{optionsError}</p>
                  <button type="button" className="admin-button admin-button--secondary" onClick={() => setOptionsTick((t) => t + 1)} data-testid="button-retry-consumption-filter-options">Retry</button>
                </div>
              )}
            </details>
          </div>
          {error ? (
            <div className="admin-empty" role="alert" data-testid="status-consumption-error">
              <strong>Consumption could not be loaded</strong>
              <p>{error}</p>
              {!dateError && <button type="button" className="admin-button" onClick={retry} data-testid="button-retry-consumption">Try again</button>}
            </div>
          ) : loading ? (
            <div role="status" aria-live="polite" className="admin-empty" data-testid="status-consumption-loading">
              <strong>Loading consumption…</strong>
            </div>
          ) : !items.length ? (
            <div className="admin-empty" role="status" data-testid="status-consumption-empty">
              <strong>{hasFilters ? 'No consumption matches these filters' : 'No consumption recorded'}</strong>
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
                      {r.categoryName && (
                        <span className="stock-sub" data-testid={`text-consumption-allergen-category-${r.id}`}>
                          {r.categoryName}
                        </span>
                      )}
                      {r.allergenCode && (
                        <span className="stock-allergen-code" data-testid={`text-consumption-allergen-code-${r.id}`}>
                          {r.allergenCode}
                        </span>
                      )}
                    </div>
                    <span className="consumption-card__qty inv-mono" data-testid={`text-consumption-qty-${r.id}`}>
                      {displayQuantity(r.quantity)} {r.unit}
                    </span>
                  </div>
                  <dl className="consumption-card__meta">
                    {cardFields.map((f) => <div key={f.key}><dt>{f.label}</dt><dd>{f.render(r)}</dd></div>)}
                  </dl>
                  {canEditManual && r.source === 'manual' && (
                    <div className="consumption-card__actions">
                      <button
                        type="button"
                        className="admin-button admin-button--secondary admin-button--sm"
                        onClick={() => setEditingManual(r)}
                        data-testid={`button-edit-consumption-${r.id}`}
                      >
                        <Pencil size={14} aria-hidden="true" /> Edit
                      </button>
                    </div>
                  )}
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
      {showManualDialog && canCreateOrExport && (
        <ManualConsumptionDialog
          onClose={() => setShowManualDialog(false)}
          onCreated={handleManualCreated}
        />
      )}
      {remarkRecord && (
        <Dialog
          className="admin-dialog--scroll consumption-remark-dialog"
          eyebrow="Inventory / Consumption"
          title="Consumption remark"
          onClose={() => setRemarkRecord(null)}
          footer={
            <button
              type="button"
              className="admin-button admin-button--secondary"
              onClick={() => setRemarkRecord(null)}
              data-testid="button-close-remark-dialog"
            >
              Close
            </button>
          }
        >
          <div className="admin-dialog__body" role="region" aria-label="Consumption remark details" tabIndex={0}>
            <dl className="consumption-remark-dialog__meta">
              <div>
                <dt>Allergen</dt>
                <dd>
                  {remarkRecord.allergenName}
                  {remarkRecord.allergenCode ? ` (${remarkRecord.allergenCode})` : ''}
                </dd>
              </div>
              <div>
                <dt>Consumed</dt>
                <dd>{timestamp(remarkRecord.consumedAt)}</dd>
              </div>
              <div>
                <dt>Source</dt>
                <dd>{remarkRecord.source === 'manual' ? 'Manual' : 'Order'}</dd>
              </div>
              <div>
                <dt>Consumed quantity</dt>
                <dd className="inv-mono">{displayQuantity(remarkRecord.quantity)} {remarkRecord.unit}</dd>
              </div>
              {(remarkRecord.orderNumber || remarkRecord.suborder) && (
                <div>
                  <dt>Order / Suborder</dt>
                  <dd>
                    {[remarkRecord.orderNumber, remarkRecord.suborder].filter(Boolean).join(' · ')}
                  </dd>
                </div>
              )}
              <div>
                <dt>Batch / Location</dt>
                <dd>{remarkRecord.batchNo || 'Batch unavailable'} · {remarkRecord.locationName}</dd>
              </div>
            </dl>
            <div className="consumption-remark-dialog__section">
              <span className="consumption-remark-dialog__label">Remark</span>
              <p className="consumption-remark-dialog__text" data-testid="text-consumption-remark-full">
                {remarkRecord.reason}
              </p>
            </div>
          </div>
        </Dialog>
      )}
      {editingManual && canEditManual && (
        <ManualConsumptionDialog
          key={editingManual.id}
          editRecord={editingManual}
          onClose={() => setEditingManual(null)}
          onCreated={handleManualEdited}
        />
      )}
    </AdminLayout>
  );
}
