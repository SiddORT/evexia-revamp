import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import Dialog from '../../components/admin/Dialog.jsx';
import FinishedDisposalAction from '../../components/admin/FinishedDisposalAction.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { useOrderListFreshness } from '../../services/orderFreshness.js';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import InHouseAccessDenied from './InHouseAccessDenied.jsx';
import { EXPIRY_PENDING_EVENT, listFinished, getFinished, pendingExpiry, expiryRequestOutcome, forgetExpiry, inr } from '../../services/serverInventory.js';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';
import '../../inventoryServer.css';
import '../../stockStatus.css';
import './FinishedFloor.css';

const STATE_OPTIONS = [
  { value: '', label: 'All bottles' },
  { value: 'available', label: 'Available' },
  { value: 'expired', label: 'Expired unused' },
  { value: 'used', label: 'Used' },
  { value: 'disposal', label: 'Pending disposal' },
  { value: 'disposed', label: 'Disposed' },
  { value: 'unavailable', label: 'Unavailable return evidence' },
];

export default function FinishedFloor() {
  const can = useResourceActions('finished_floor');
  return can.mountedRead ? <Floor /> : <InHouseAccessDenied />;
}

function Floor() {
  const can = useResourceActions('finished_floor');
  const { date, timestamp } = useAdminDateFormatters();
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const [revision, refresh] = useState(0);
  const [state, setState] = useState({ loading: true });
  const [detail, setDetail] = useState(null);
  const [action, setAction] = useState(null);
  const [pending, setPending] = useState(null);
  const [journalError, setJournalError] = useState('');
  const [message, setMessage] = useState('');
  useOrderListFreshness('immunotherapy', () => { refresh((n) => n + 1); setDetail((current) => current ? { ...current, retry: (current.retry || 0) + 1 } : current); });
  useEffect(() => {
    const read = () => { try { setPending(pendingExpiry()); setJournalError(''); } catch (e) { setJournalError(e.message); } };
    read(); window.addEventListener('storage', read); window.addEventListener(EXPIRY_PENDING_EVENT, read);
    return () => { window.removeEventListener('storage', read); window.removeEventListener(EXPIRY_PENDING_EVENT, read); };
  }, []);
  useEffect(() => {
    const c = new AbortController(); setState({ loading: true });
    listFinished({ status, offset, limit: 25 }, c.signal).then((data) => {
      if (!c.signal.aborted) setState({ data, loading: false });
    }).catch((e) => { if (!c.signal.aborted) setState({ error: e.message, loading: false }); });
    return () => c.abort();
  }, [status, offset, revision]);
  useEffect(() => {
    if (!detail?.id) return undefined;
    const c = new AbortController();
    getFinished(detail.id, c.signal).then((data) => { if (!c.signal.aborted) setDetail({ id: detail.id, data }); })
      .catch((e) => { if (!c.signal.aborted) setDetail({ id: detail.id, error: e.message }); });
    return () => c.abort();
  }, [detail?.id, detail?.retry]);
  async function recover() {
    try {
      const outcome = await expiryRequestOutcome(pending.key);
      await forgetExpiry(pending.key);
      setMessage(outcome.state === 'committed' ? 'Earlier action was committed. Records refreshed.' : 'Earlier action was not committed. You may act again.');
      refresh((n) => n + 1);
    } catch (e) { setMessage(e.message); }
  }
  const blocked = Boolean(pending || journalError || state.loading || state.error);
  const cols = status === 'unavailable' ? [
    { key: 'source', label: 'Returned order', render: (r) => <>{r.orderNumber}<span className="stock-sub">{timestamp(r.returnedAt)}</span></> },
    { key: 'evidence', label: 'Reconciliation required', render: (r) => r.bottles.filter((b) => b.state === 'unavailable').map((b) => <p key={b.suborderId}><strong>{b.suborderId}</strong> — {b.reason}</p>) },
  ] : [
    { key: 'source', label: 'Original bottle', render: (r) => <>{r.sourceOrderNumber}<span className="stock-sub">{r.sourceSuborder}</span></> },
    { key: 'return', label: 'Source event', render: (r) => <>{r.origin === 'cancellation' ? 'Prepared cancellation' : 'Return'}<span className="stock-sub">{timestamp(r.registeredAt || r.returnedAt)}</span></> },
    { key: 'expiry', label: 'Eligibility cutoff', render: (r) => <>{date(r.expiryDate)}<span className="stock-sub">{r.expired ? 'Expired / unusable' : 'Earliest supplying allergen / explicit earlier expiry'}</span></> },
    { key: 'status', label: 'State', render: (r) => r.expired && r.status === 'available' ? 'Expired — not available' : r.status },
    { key: 'destination', label: 'Last committed destination', render: (r) => r.destinationSuborder ? <>{r.destinationSuborder}{r.destinationOrderNumber && <span className="stock-sub">{r.destinationOrderNumber}</span>}</> : 'Not used' },
    { key: 'cost', label: 'Actual cost', render: (r) => <>{inr(r.actualValue)}<span className="stock-sub">{r.costState}</span></> },
    { key: 'actions', label: 'Actions', render: (r) => <div className="stock-row-actions">
      <button type="button" className="admin-button admin-button--secondary" onClick={() => setDetail({ id: r.id })}>Provenance & history</button>
      {can.separate && r.status === 'available' && r.expired && <button type="button" className="admin-button admin-button--secondary" disabled={blocked} onClick={() => setAction(r)}>Push to Disposal</button>}
    </div> },
  ];
  return <AdminLayout title="Finished Floor"><div className="stock-page finished-floor-page">
    <header className="admin-page-head"><div><h1>Finished Floor</h1>
      <p className="admin-page-head__description">Individual IT bottles from returns or explicitly confirmed prepared cancellations. Original ingredients remain provenance, never restored raw stock. A software match is not a clinical, sterility or storage certification.</p></div></header>
    {message && <p role="status" className="admin-feedback">{message}</p>}
    {journalError && <p role="alert" className="admin-feedback admin-feedback--error">{journalError}</p>}
    {pending && <div role="alert" className="admin-feedback admin-feedback--error">An earlier inventory action is unresolved. <button type="button" className="admin-button" onClick={recover}>Check outcome</button></div>}
    <section className="admin-panel stock-panel finished-floor-panel"><div className="finished-floor-toolbar">
      <button type="button" className="admin-button admin-button--secondary" disabled={state.loading} onClick={() => refresh((n) => n + 1)}>Refresh</button>
      <div className="admin-filter finished-floor-filter"><label htmlFor="finished-floor-state">State</label>
        <SearchableSelect viewportMenu id="finished-floor-state" label="State" value={status} options={STATE_OPTIONS} placeholder="All bottles" onChange={(value) => { setStatus(value); setOffset(0); }} /></div>
      <Link className="admin-button admin-button--secondary finished-floor-disposal" href="/admin/inventory/disposal?product_type=finished">Disposal</Link>
    </div>
      {state.loading ? <p role="status">Loading finished bottles…</p> : state.error ? <div role="alert"><p>{state.error}</p><button type="button" className="admin-button" onClick={() => refresh((n) => n + 1)}>Retry</button></div>
        : !state.data?.items.length ? <p className="admin-empty">No records in this scope. Historical returns are not silently backfilled.</p>
        : <div className={`finished-floor-table finished-floor-table--${status === 'unavailable' ? 'evidence' : 'bottles'}`}><DataTable columns={cols} rows={state.data.items} rowKey={(r) => r.id || `${r.orderId}:${r.returnVersion}`} rowOffset={offset} label={status === 'unavailable' ? 'Unavailable return evidence' : 'Finished bottles'} /></div>}
      {state.data && <footer className="finished-floor-footer"><span>{state.data.filtered} records</span><div className="finished-floor-pagination"><button type="button" className="admin-button admin-button--secondary" disabled={offset === 0} onClick={() => setOffset((n) => Math.max(0, n - 25))}>Previous</button>
        <button type="button" className="admin-button admin-button--secondary" disabled={offset + 25 >= state.data.filtered} onClick={() => setOffset((n) => n + 25)}>Next</button></div></footer>}
    </section>
    {action && <FinishedDisposalAction row={action} operation="push" blocked={blocked} onClose={() => setAction(null)}
      onDone={() => { setAction(null); refresh((n) => n + 1); setMessage('Bottle pushed to pending Disposal. Loss has not been counted a second time.'); }}
      onUncertain={() => { setAction(null); setMessage('Outcome uncertain. Check the saved request before another action.'); }} />}
    {detail && <Dialog title="Bottle provenance and lifecycle" eyebrow="Finished Floor" onClose={() => setDetail(null)}>
      {!detail.data ? <><p role={detail.error ? 'alert' : 'status'}>{detail.error || 'Loading saved provenance…'}</p>{detail.error && <button type="button" className="admin-button" onClick={() => setDetail((r) => ({ ...r, retry: (r.retry || 0) + 1 }))}>Retry</button>}</>
        : <><p>{detail.data.notice}</p><p>Source: {detail.data.sourceOrderNumber} / {detail.data.sourceSuborder}</p>
          <p>Volume: {detail.data.original.formulation.bottleVolumeMl} ml · Actual cost: {inr(detail.data.actualValue)} ({detail.data.costState})</p>
          <h3>Saved allergen descriptions</h3>{detail.data.original.group.items.map((i) => <p key={i.allergenId}>{i.allergen?.name || 'Saved allergen'} · {formatAllergenConcentration(i.allergen?.concentration)} · Extract {i.extract} ml · Dilution {i.dilution} ml</p>)}
          <h3>Actual supplying batches</h3>{detail.data.original.sources.map((s, i) => <p key={i}>{s.name} · {s.quantityMl} ml · Batch {s.batchNo || 'Unavailable'} · {s.locationName} · Expiry {date(s.expiryDate)} · Cost {inr(s.actualValue)}</p>)}
          <h3>Lifecycle</h3>{detail.data.history.map((e) => <p key={e.version}>{timestamp(e.at)} · {e.operation} · {e.destinationOrderNumber || e.returnOrderNumber || ''} / {e.destinationSuborder || e.returnSuborder || ''}</p>)}</>}
    </Dialog>}
  </div></AdminLayout>;
}
