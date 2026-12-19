import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'wouter';
import { contactReadScope, getSession, reportingIdentityGuard, subscribeSession } from '../auth/adminSession.js';
import TablePagination from '../components/admin/TablePagination.jsx';
import { getDoctorOrders } from '../services/serverDoctors.js';
import { statusPill, useDate } from './common.jsx';

const TYPES = {
  immunotherapy: ['Immunotherapy', 'immunotherapy'],
  kits: ['Kits & Consumables', 'kits-consumables'],
  spt: ['SPT', 'spt'],
  lupin: ['Lupin', 'lupin'],
};
const STATUSES = new Set(['Confirmed', 'In process', 'Shipped', 'Delivered', 'Rejected', 'Returned', 'Saved']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEADERS = ['Sr No', 'Order number', 'Order type', 'Saved date', 'Status', 'Action'];

function readPage(value, expectedLimit) {
  if (!value || !Array.isArray(value.items) || value.items.length > expectedLimit || value.limit !== expectedLimit
      || !Number.isInteger(value.total) || value.total < 0
      || !Number.isInteger(value.filtered) || value.filtered < 0 || value.filtered > value.total
      || value.items.some((row) => !row || !Object.hasOwn(TYPES, row.kind)
        || !UUID.test(row.id) || typeof row.number !== 'string' || !row.number.trim()
        || !STATUSES.has(row.status)
        || !(row.date === null || (typeof row.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.date))))) {
    throw new Error('Saved order information could not be read. Please retry.');
  }
  return { items: value.items, total: value.total, filtered: value.filtered };
}

function OrderPages({ doctorId }) {
  const date = useDate();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === query) return undefined;
    const timer = setTimeout(() => {
      setQuery(trimmed);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search, query]);

  const offset = (page - 1) * pageSize;
  const requestKey = JSON.stringify([doctorId, query, pageSize, offset, revision]);
  // Tag state so a render after navigation cannot show the previous page.
  const current = result?.key === requestKey ? result : null;
  const loading = !current || current.loading;
  const total = current?.total ?? 0;
  const filtered = current?.filtered ?? 0;
  const pageCount = Math.max(1, Math.ceil(filtered / pageSize));

  useEffect(() => {
    const controller = new AbortController();
    const guard = reportingIdentityGuard();
    setResult({ key: requestKey, loading: true });
    (async () => {
      try {
        const value = readPage(
          await getDoctorOrders(doctorId, { limit: pageSize, offset, query }, controller.signal),
          pageSize,
        );
        guard();
        if (!controller.signal.aborted) setResult({ key: requestKey, loading: false, ...value });
      } catch (cause) {
        if (controller.signal.aborted) return;
        try { guard(); } catch { return; }
        setResult({ key: requestKey, loading: false, error: cause.message || 'Orders are unavailable. Please retry.' });
      }
    })();
    return () => controller.abort();
  }, [doctorId, query, pageSize, offset, requestKey]);

  useEffect(() => {
    if (!loading && !current?.error && page > pageCount) setPage(pageCount);
  }, [loading, current?.error, page, pageCount]);

  const refresh = () => setRevision((value) => value + 1);

  return <section className="mrw-card mrw-do-section mrw-do-orders" aria-labelledby="doctor-orders-heading" aria-busy={loading}>
    <div className="mrw-do-orders-head">
      <h2 id="doctor-orders-heading">Orders</h2>
      <div className="mrw-do-orders-tools">
        <input
          type="search"
          className="mrw-input mrw-do-orders-search"
          maxLength={200}
          aria-label="Search doctor orders"
          placeholder="Search order number, type, or status"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          data-testid="input-doctor-orders-search"
        />
        <button type="button" className="admin-button admin-button--secondary" onClick={refresh} disabled={loading}>Refresh orders</button>
      </div>
    </div>
    {loading ? <p role="status">Loading saved orders…</p>
      : current.error ? <div role="alert"><p>{current.error}</p><button type="button" className="admin-button" onClick={refresh}>Retry orders</button></div>
        : !current.items.length ? <p role="status">{query ? 'No saved orders match this search.' : 'No saved orders for this Doctor in your MR scope.'}</p>
          : <table className="mrw-table mrw-do-orders-table" role="table">
            <caption className="sr-only">Saved orders for this Doctor owned by your MR account.</caption>
            <thead role="rowgroup"><tr role="row">{HEADERS.map((label) => <th key={label} scope="col" role="columnheader">{label}</th>)}</tr></thead>
            <tbody role="rowgroup">{current.items.map((row, rowIndex) => {
              const fields = [
                offset + rowIndex + 1,
                <strong>{row.number}</strong>,
                TYPES[row.kind][0],
                row.date ? date(row.date) : 'Unavailable',
                statusPill(row.status),
                <Link className="admin-button admin-button--secondary" href={`/mr/orders/${TYPES[row.kind][1]}/${row.id}`}
                  aria-label={`View ${TYPES[row.kind][0]} order ${row.number}`}>View</Link>,
              ];
              return <tr key={`${row.kind}-${row.id}`} role="row">{fields.map((field, index) => <td key={HEADERS[index]} role="cell">
                <span className="mrw-do-order-label" aria-hidden="true">{HEADERS[index]}</span><div>{field}</div>
              </td>)}</tr>;
            })}</tbody>
          </table>}
    {!current?.error && <TablePagination
      page={page}
      pageSize={pageSize}
      pageCount={pageCount}
      filtered={filtered}
      total={total}
      label={filtered === 1 ? 'order' : 'orders'}
      onPageChange={setPage}
      onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
      disabled={loading}
      pending={loading}
      testId="text-doctor-orders-count"
    />}
  </section>;
}

export default function DoctorOrders({ doctorId }) {
  const session = useSyncExternalStore(subscribeSession, getSession, getSession);
  // Remount immediately on account/MR changes, before old promises can publish.
  const owner = contactReadScope(session.user);
  if (session.status !== 'authenticated') return <section className="mrw-card mrw-do-orders"><h2>Orders</h2><p role="status">Sign in to load saved orders.</p></section>;
  return <OrderPages key={`${owner}:${doctorId}`} doctorId={doctorId} />;
}
