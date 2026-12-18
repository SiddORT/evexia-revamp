import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { Plus, RefreshCw, Search } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import MasterFilterReset from '../../components/admin/MasterFilterReset.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { listLowStock } from '../../services/serverLowStock.js';
import '../../stockStatus.css';

const ITEM_TYPE_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'allergen', label: 'Allergens' },
  { value: 'combo', label: 'Combos' },
];

export default function LowStockAlerts() {
  const can = useResourceActions('low_stock');
  const po = useResourceActions('purchase_order');
  const { timestamp } = useAdminDateFormatters();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [itemKind, setItemKind] = useState('all');
  const [category, setCategory] = useState('');
  const [availableCategories, setAvailableCategories] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    const controller = new AbortController();
    setData(null); setLoading(true); setError('');
    if (!can.read) { setLoading(false); return () => controller.abort(); }
    listLowStock({ query, item_kind: itemKind, category, offset: (page - 1) * pageSize, limit: pageSize }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setAvailableCategories(result.categories);
        const last = Math.max(1, Math.ceil(result.filtered / pageSize));
        if (page > last) { setPage(last); return; }
        setData(result); setLoading(false);
      }).catch((cause) => { if (!controller.signal.aborted) { setError(cause.message || 'Low-stock inventory is unavailable.'); setLoading(false); } });
    return () => controller.abort();
  }, [can.read, query, itemKind, category, page, pageSize, refresh]);
  const categoryOptions = category && !availableCategories.includes(category)
    ? [category, ...availableCategories]
    : availableCategories;
  const hasFilters = Boolean(search.trim() || itemKind !== 'all' || category);
  const hasActiveFilters = Boolean(query || itemKind !== 'all' || category);
  function resetFilters() {
    setSearch('');
    setQuery('');
    setItemKind('all');
    setCategory('');
    setPage(1);
  }
  const columns = [
    { key: 'sr', label: 'Sr No', render: (_row, index) => index + 1 },
    { key: 'name', label: 'Material', render: (r) => r.itemKind === 'combo'
      ? <><strong className="admin-table__name">{r.name}</strong><span className="stock-sub">Assembled combo</span></>
      : <strong>{r.name}</strong> },
    { key: 'category', label: 'Category', render: (r) => r.category },
    { key: 'quantity', label: 'Usable stock', render: (r) => <>{Number(r.quantity).toFixed(2)} {r.unit}</> },
    { key: 'thresholdLimit', label: 'Configured threshold', render: (r) => r.thresholdLimit === null ? 'Not set' : `${Number(r.thresholdLimit).toFixed(2)} ${r.unit}` },
    { key: 'reason', label: 'Alert reason', render: (r) => r.reason },
    { key: 'action', label: 'Action', render: (r) => r.itemKind === 'combo'
      ? (can.protected
        ? <Link className="admin-button admin-button--secondary" aria-label={`Assemble ${r.name}`} href={`/admin/masters/products/assemble?product=${encodeURIComponent(r.productId)}`} data-testid={`link-low-stock-assemble-${r.productId}`}>Assemble</Link>
        : <span>Product assembly permission required</span>)
      : (po.add
        ? <Link className="admin-button admin-button--secondary" aria-label={`Create PO for ${r.name}`} href={`/admin/inventory/purchase-orders/new?material=${encodeURIComponent(r.productId)}`} data-testid={`link-low-stock-create-po-${r.productId}`}>Create PO</Link>
        : <span>PO add permission required</span>) },
  ];
  return <AdminLayout title="Low Stock Alerts"><div className="stock-page">
    <div className="admin-page-head">
      <div><h1>Low Stock Alerts</h1></div>
      {can.read && po.add && <div className="stock-actions">
        <Link className="admin-button" href="/admin/inventory/purchase-orders/new" data-testid="link-low-stock-create-po"><Plus size={16} aria-hidden="true" /> Create PO</Link>
      </div>}
    </div>
    {!can.read ? <p role="alert">Stock access is required to view low-stock alerts.</p> : <section className="admin-panel stock-panel" aria-busy={loading}>
      <div className="stock-toolbar stock-toolbar--low-stock">
        <div className="stock-search-group">
          <button type="button" className="admin-button admin-button--secondary" disabled={loading} onClick={() => setRefresh((n) => n + 1)}><RefreshCw size={16} aria-hidden="true" /> Refresh records</button>
          <div className="admin-filter stock-search"><div className="admin-search"><Search size={16} aria-hidden="true" /><input id="low-stock-search" aria-label="Search materials" type="search" maxLength={200} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Material, category or ID" /></div></div>
        </div>
        <div className="admin-filter low-stock-filter">
          <label htmlFor="low-stock-type">Type</label>
          <SearchableSelect
            viewportMenu
            id="low-stock-type"
            label="Type"
            value={itemKind}
            options={ITEM_TYPE_OPTIONS}
            placeholder="All"
            clearable={itemKind !== 'all'}
            onChange={(value) => { setItemKind(value || 'all'); setPage(1); }}
          />
        </div>
        <div className="admin-filter low-stock-filter">
          <label htmlFor="low-stock-category">Category</label>
          <SearchableSelect
            viewportMenu
            id="low-stock-category"
            label="Category"
            value={category}
            options={[{ value: '', label: 'All categories' }, ...categoryOptions.map((item) => ({ value: item, label: item }))]}
            placeholder="All categories"
            onChange={(value) => { setCategory(value); setPage(1); }}
          />
        </div>
        <MasterFilterReset disabled={!hasFilters} onClick={resetFilters} testId="button-reset-low-stock-filters" />
      </div>
      {loading ? <p className="admin-empty" role="status">Loading authoritative usable inventory…</p>
        : error ? <div className="admin-feedback admin-feedback--error" role="alert"><p>{error}</p><p>No stock quantities or empty alert result have been inferred.</p><button type="button" className="admin-button" onClick={() => setRefresh((n) => n + 1)}>Retry</button></div>
        : data && <><p className="stock-scope" role="status">Snapshot as of {timestamp(data.asOf)}. Refresh for current stock.</p>
          {data.items.length ? <DataTable columns={columns} rows={data.items} rowKey={(r) => r.productId} rowOffset={(page - 1) * pageSize} tableClassName="low-stock-table" label="Low stock alerts" testIdPrefix="low-stock" />
            : <div className="admin-empty" role="status"><strong>{hasActiveFilters ? 'No alerts match these filters' : 'No current low-stock alerts'}</strong>{hasActiveFilters && <button type="button" className="admin-button admin-button--secondary" onClick={resetFilters}>Clear filters</button>}</div>}
          <TablePagination page={page} pageCount={Math.max(1, Math.ceil(data.filtered / pageSize))} pageSize={pageSize} filtered={data.filtered} total={data.total} label="items" onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
        </>}
    </section>}
  </div></AdminLayout>;
}
