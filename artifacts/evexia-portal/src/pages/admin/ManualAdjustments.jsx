import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowLeft, ChevronDown, Download, FileUp, Filter, Plus, RefreshCw, Search, X } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import Dialog from '../../components/admin/Dialog.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import MasterFilterReset from '../../components/admin/MasterFilterReset.jsx';
import StockAdjustment from '../../components/admin/StockAdjustment.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { isSuperAdminIdentity } from '../../auth/capabilities.js';
import { adjustmentChoices, exportAdjustments, listAdjustments, listStock } from '../../services/serverInventory.js';
import { downloadServerBlob } from '../../services/downloads.js';
import { displayQuantity } from '../../services/quantities.js';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';
import { MANUAL_ADJUSTMENTS_PATH, STOCK_PRODUCT_ID, STOCK_STATUS_PATH, stockListContext } from '../../services/stockStatusNavigation.js';
import '../../stockStatus.css';
import '../../inventoryServer.css';

const EMPTY = { query: '', allergen: '', direction: 'all', location: '', batch: '', from_date: '', to_date: '' };

function urlAllergenId() {
  return new URLSearchParams(window.location.search).get('allergen_id') || '';
}

export default function ManualAdjustments() {
  const { user } = useAdminSession();
  if (!isSuperAdminIdentity(user)) {
    return (
      <AdminLayout title="Manual Adjustment">
        <div className="admin-empty" role="alert" data-testid="status-adjustments-denied">
          <strong>Access restricted</strong>
          <p>Manual stock adjustments require Super Admin access.</p>
        </div>
      </AdminLayout>
    );
  }
  return <ManualAdjustmentsInner key={user?.id} />;
}

function ManualAdjustmentsInner() {
  const { user } = useAdminSession();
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
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [exporting, setExporting] = useState(false);
  const exportBusy = useRef(false);

  const [adjustRow, setAdjustRow] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerError, setPickerError] = useState('');
  const [pickerOptions, setPickerOptions] = useState([]);
  const [pickerSelected, setPickerSelected] = useState('');
  const [pickerSearch, setPickerSearch] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setApplied({
      ...draft,
      query: draft.query.trim(),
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

  const filtersPending = ['query', 'allergen', 'location', 'batch'].some((k) => draft[k].trim() !== applied[k])
    || draft.direction !== applied.direction || draft.from_date !== applied.from_date || draft.to_date !== applied.to_date;
  const dateError = draft.from_date && draft.to_date && draft.from_date > draft.to_date ? 'From date must be on or before To date.' : '';
  const shortcutError = allergenId && !STOCK_PRODUCT_ID.test(allergenId) ? 'Invalid allergen reference. Reset the filters or return to Stock Status.' : '';
  const filterParams = useMemo(() => ({
    query: applied.query,
    allergen_id: allergenId,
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

  const current = result?.key === requestKey ? result : null;
  const loading = !dateError && !shortcutError && !current;
  const error = dateError || shortcutError || current?.error || '';
  const items = current?.data?.items || [];
  const filtered = current?.data?.filtered ?? 0;
  const pageCount = Math.max(1, Math.ceil(filtered / pageSize));
  useEffect(() => { if (current?.data && page > pageCount) setPage(pageCount); }, [current, page, pageCount]);

  const hasFilters = Boolean(
    allergenId
    || draft.query || draft.allergen || draft.direction !== 'all'
    || draft.location || draft.batch || draft.from_date || draft.to_date,
  );
  const activeCount = Number(Boolean(draft.allergen))
    + Number(draft.direction !== 'all')
    + Number(Boolean(draft.location))
    + Number(Boolean(draft.batch))
    + Number(Boolean(draft.from_date))
    + Number(Boolean(draft.to_date))
    + Number(Boolean(allergenId));

  const activeAllergenItem = allergenId ? items.find((r) => r.productId === allergenId) : null;
  const change = (key, value) => { setDraft((d) => ({ ...d, [key]: value })); setPage(1); };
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

  async function openNewAdjustment() {
    setActionError('');
    if (allergenId && STOCK_PRODUCT_ID.test(allergenId)) {
      if (activeAllergenItem) {
        setAdjustRow({
          productId: activeAllergenItem.productId,
          name: activeAllergenItem.productName,
          concentration: activeAllergenItem.concentration,
          unit: activeAllergenItem.unit || 'ml',
          itemKind: 'allergen',
        });
        return;
      }
      try {
        const data = await adjustmentChoices(allergenId);
        if (data?.product) {
          setAdjustRow({ ...data.product, itemKind: 'allergen' });
          return;
        }
      } catch (e) {
        setActionError(e.message || 'Selected allergen could not be loaded for adjustment.');
        return;
      }
    }
    setPickerOpen(true);
    setPickerSelected('');
    setPickerSearch('');
    setPickerError('');
    setPickerLoading(true);
    try {
      const data = await listStock({ snapshot: true, offset: 0, limit: 25 });
      const rows = (data.snapshot || data.items || []).filter((r) => r.itemKind !== 'combo');
      setPickerOptions(rows);
    } catch (e) {
      setPickerError(e.message || 'Active allergens could not be loaded.');
    } finally {
      setPickerLoading(false);
    }
  }

  const filteredPickerOptions = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return pickerOptions;
    return pickerOptions.filter((r) =>
      `${r.name} ${r.concentration} ${r.productId}`.toLowerCase().includes(q));
  }, [pickerOptions, pickerSearch]);

  function confirmPicker() {
    const picked = pickerOptions.find((r) => r.productId === pickerSelected);
    if (!picked) return;
    setPickerOpen(false);
    setAdjustRow(picked);
  }

  const columns = [
    { key: 'sr', label: 'Sr No', render: (_r, i) => i + 1 },
    { key: 'at', label: 'Recorded', render: (r) => <>{timestamp(r.createdAt)}<span className="stock-sub">{r.actor}</span></> },
    {
      key: 'allergen',
      label: 'Allergen',
      render: (r) => (
        <>
          <strong className="admin-table__name">{r.productName}</strong>
          <span className="stock-sub">{formatAllergenConcentration(r.concentration)}</span>
        </>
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
          {r.lotId && <span className="stock-sub inv-mono">{r.lotId}</span>}
        </>
      ),
    },
    { key: 'reason', label: 'Reason', render: (r) => r.reason },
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
            <button
              type="button"
              className="admin-button admin-button--secondary"
              onClick={() => navigate(`${MANUAL_ADJUSTMENTS_PATH}/import`)}
              data-testid="button-import-adjustments"
            >
              <FileUp size={15} aria-hidden="true" /> Import
            </button>
            <button
              type="button"
              className="admin-button admin-button--secondary"
              onClick={() => void handleExport()}
              disabled={exporting || loading || Boolean(error) || filtersPending || !filtered}
              data-testid="button-export-adjustments"
            >
              <Download size={15} aria-hidden="true" /> {exporting ? 'Preparing…' : 'Export Excel'}
            </button>
            <button
              type="button"
              className="admin-button"
              onClick={() => void openNewAdjustment()}
              data-testid="button-new-adjustment"
            >
              <Plus size={15} aria-hidden="true" /> New manual adjustment
            </button>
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
                Filtered allergen: {activeAllergenItem ? <strong>{activeAllergenItem.productName}</strong> : null}{' '}
                <span className="inv-mono">{allergenId}</span>{' '}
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
                  <select id="adjustments-filter-direction" className="admin-select" value={draft.direction} onChange={(e) => change('direction', e.target.value)} data-testid="select-adjustments-direction">
                    <option value="all">All directions</option>
                    <option value="add">Add</option>
                    <option value="reduce">Reduce</option>
                  </select>
                </div>
                <div className="admin-filter">
                  <label htmlFor="adjustments-filter-allergen">Allergen (name or ID)</label>
                  <input id="adjustments-filter-allergen" className="stock-record-filters__control" maxLength={200} value={draft.allergen} placeholder="Allergen name or ID" onChange={(e) => change('allergen', e.target.value)} data-testid="input-adjustments-allergen" />
                </div>
                <div className="admin-filter">
                  <label htmlFor="adjustments-filter-location">Location (name or ID)</label>
                  <input id="adjustments-filter-location" className="stock-record-filters__control" maxLength={200} value={draft.location} placeholder="Location name or ID" onChange={(e) => change('location', e.target.value)} data-testid="input-adjustments-location" />
                </div>
                <div className="admin-filter">
                  <label htmlFor="adjustments-filter-batch">Batch or lot ID</label>
                  <input id="adjustments-filter-batch" className="stock-record-filters__control" maxLength={200} value={draft.batch} placeholder="Batch number or lot ID" onChange={(e) => change('batch', e.target.value)} data-testid="input-adjustments-batch" />
                </div>
                <div className="admin-filter">
                  <label htmlFor="adjustments-filter-from">From date (UTC)</label>
                  <input id="adjustments-filter-from" type="date" className="stock-record-filters__control" value={draft.from_date} max={draft.to_date || undefined} aria-invalid={Boolean(dateError)} onChange={(e) => change('from_date', e.target.value)} data-testid="input-adjustments-from" />
                </div>
                <div className="admin-filter">
                  <label htmlFor="adjustments-filter-to">To date (UTC)</label>
                  <input id="adjustments-filter-to" type="date" className="stock-record-filters__control" value={draft.to_date} min={draft.from_date || undefined} aria-invalid={Boolean(dateError)} onChange={(e) => change('to_date', e.target.value)} data-testid="input-adjustments-to" />
                </div>
              </div>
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

        {pickerOpen && (
          <Dialog
            eyebrow="Super Admin only"
            title="Select allergen for manual adjustment"
            description="Choose an individual allergen to open the reviewed append-only adjustment dialog."
            onClose={() => setPickerOpen(false)}
            footer={
              <>
                <button type="button" className="admin-button admin-button--secondary" onClick={() => setPickerOpen(false)}>Cancel</button>
                <button type="button" className="admin-button" disabled={!pickerSelected} onClick={confirmPicker} data-testid="button-confirm-allergen-picker">Continue</button>
              </>
            }
          >
            {pickerError ? (
              <div className="admin-feedback admin-feedback--error" role="alert">{pickerError}</div>
            ) : pickerLoading ? (
              <div className="admin-empty" role="status"><strong>Loading allergens…</strong></div>
            ) : (
              <div className="adjust-form">
                <label className="adjust-field">
                  <span className="sa-label">Filter allergens</span>
                  <input
                    type="search"
                    className="admin-input"
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    placeholder="Search by allergen name or concentration"
                    data-testid="input-picker-allergen-search"
                  />
                </label>
                <label className="adjust-field">
                  <span className="sa-label">Individual allergen <em>(required)</em></span>
                  <select
                    className="admin-select"
                    value={pickerSelected}
                    onChange={(e) => setPickerSelected(e.target.value)}
                    data-testid="select-picker-allergen"
                  >
                    <option value="">Choose allergen</option>
                    {filteredPickerOptions.map((item) => (
                      <option key={item.productId} value={item.productId}>
                        {item.name} · {formatAllergenConcentration(item.concentration)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </Dialog>
        )}

        {adjustRow && (
          <StockAdjustment
            row={adjustRow}
            onClose={() => setAdjustRow(null)}
            onCommitted={() => {
              setNotice('Manual adjustment recorded.');
              setTick((t) => t + 1);
            }}
          />
        )}
      </div>
    </AdminLayout>
  );
}
