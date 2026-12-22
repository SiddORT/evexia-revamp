import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import Dialog from '../admin/Dialog.jsx';
import SearchableSelect from '../admin/SearchableSelect.jsx';
import TablePagination from '../admin/TablePagination.jsx';
import { reportingIdentityGuard } from '../../auth/adminSession.js';
import { KINDS, inr, listSettlements } from '../../services/serverSettlements.js';
import CreditNoteDialog from './CreditNoteDialog.jsx';

// Every type uses the Create Credit candidate view, so no Settlements access is needed.
// Lupin is never part of the cash listing.
const TYPE_OPTIONS = [...KINDS.filter(([value]) => value !== 'All'), ['Lupin', 'Lupin']].map(([value, label]) => ({ value, label }));

/** Finds a saved order that can take a credit, then opens the credit note form. */
export default function CreditOrderPicker({ date, onClose, onCommitted }) {
  const [kind, setKind] = useState('IT');
  const [draft, setDraft] = useState(''), [search, setSearch] = useState('');
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(25);
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState(null);
  const [chosen, setChosen] = useState(null);
  const key = JSON.stringify([kind, search, page, pageSize, revision]);
  const current = response?.key === key ? response : null;

  useEffect(() => {
    const timer = setTimeout(() => { if (draft.trim() !== search) { setSearch(draft.trim()); setPage(1); } }, 300);
    return () => clearTimeout(timer);
  }, [draft, search]);

  useEffect(() => {
    const controller = new AbortController();
    const guard = reportingIdentityGuard();
    listSettlements({ kind, search, payable_only: true, credit_candidates: true },
      { offset: (page - 1) * pageSize, limit: pageSize, signal: controller.signal })
      .then((data) => { guard(); if (!controller.signal.aborted) setResponse({ key, items: data.items, total: data.total }); })
      .catch((err) => {
        if (controller.signal.aborted) return;
        try { guard(); } catch { return; }
        setResponse({ key, items: [], total: 0, error: err.message || 'Orders could not be loaded.' });
      });
    return () => controller.abort();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (chosen) {
    return <CreditNoteDialog row={chosen} onClose={() => { setChosen(null); setRevision((n) => n + 1); }} onCommitted={onCommitted} />;
  }

  const total = current?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return <Dialog eyebrow="Credit note" title="Add credit note" className="settle-dialog--wide" onClose={onClose}
    footer={<button type="button" className="admin-button admin-button--secondary" onClick={onClose} data-testid="button-cancel-credit-picker">Cancel</button>}>
    <div className="credit-picker">
      <div className="credit-picker__filters">
        <div className="kits-field"><span>Order type</span>
          <SearchableSelect id="credit-order-kind" label="Order type" value={kind} options={TYPE_OPTIONS} clearable={false} viewportMenu
            onChange={(v) => { if (v) { setKind(v); setPage(1); } }} /></div>
        <div className="kits-field"><span>Search orders</span><div className="settle-search"><Search size={15} aria-hidden="true" />
          <input type="search" maxLength={100} value={draft} placeholder="Order number, doctor or patient" aria-label="Search orders"
            onChange={(e) => setDraft(e.target.value)} data-testid="input-search-credit-orders" /></div></div>
      </div>
      {current?.error ? <div className="settle-state settle-state--error" role="alert"><p>{current.error}</p>
        <button type="button" className="admin-button admin-button--secondary" onClick={() => setRevision((n) => n + 1)}>Retry</button></div>
        : !current ? <div className="settle-skeleton" aria-busy="true" aria-label="Loading orders">{[0, 1, 2].map((i) => <div key={i}><span /><span /><span /><span /></div>)}</div>
          : !current.items.length ? <div className="settle-state"><strong>No eligible orders</strong></div>
            : <div className="settle-table-wrap" tabIndex={0} role="region" aria-label="Eligible orders table, scrolls horizontally">
              <table className="settle-table settle-table--compact">
                <caption className="sr-only">Orders eligible for a credit note</caption>
                <thead><tr><th scope="col">Order</th><th scope="col">Doctor</th><th scope="col">MR</th><th scope="col">Balance</th><th scope="col">Actions</th></tr></thead>
                <tbody>{current.items.map((row) => <tr key={row.key} data-testid={`row-credit-order-${row.key}`}>
                  <td><strong className="settle-mono">{row.number}</strong><span className="settle-sub">{date(row.date)} · {row.status}</span></td>
                  <td>{row.doctor?.name || <span className="settle-na">Not recorded</span>}</td>
                  <td>{row.mr?.name || <span className="settle-na">Not recorded</span>}</td>
                  <td className="settle-mono">{inr(row.balance)}</td>
                  <td><button type="button" className="admin-button admin-button--secondary settle-action" aria-label={`Add credit note for ${row.number}`}
                    onClick={() => setChosen(row)} data-testid={`button-pick-credit-${row.key}`}>Select</button></td>
                </tr>)}</tbody>
              </table>
            </div>}
      <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label="orders" testId="credit-orders-count"
        onPageChange={(n) => { if (current && n >= 1 && n <= pageCount) setPage(n); }} onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />
    </div>
  </Dialog>;
}
