import { hasRecordUpdate } from '../../services/recordUpdate.js';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import AdminLayout from './AdminLayout.jsx';
import { useAdminDateFormatters } from './adminPreferences.js';
import { Editor, LineTable } from '../../pages/admin/PurchaseOrderFormPage.jsx';
import { TaxBasis } from './PurchaseOrderTaxSummary.jsx';
import POReceivingSection from './POReceivingSection.jsx';
import ProcurementDocumentActions from './ProcurementDocumentActions.jsx';
import { sourcePR } from '../../services/serverPurchaseReceived.js';
import { getPOBalances } from '../../services/purchaseReceived.js';
import { createPRState, rollupPOReceiving } from '../../services/poReceivingRollup.js';
import { useResourceActions } from '../../auth/useMasterActions.js';
import {
  describeError, getPurchaseOrder, isPermissionError, loadOrderMutation,
} from '../../services/serverPurchaseOrders.js';

const BASE = '/admin/inventory/purchase-orders';
const PR_BASE = '/admin/inventory/purchase-received';
const fulfilClass = (f) => f === 'Closed' ? 'pr-tag pr-tag--closed' : f === 'Open' ? 'pr-tag pr-tag--open' : 'pr-tag';

export default function PurchaseOrderDetail({ id }) {
  const can = useResourceActions('purchase_order');
  const receivingAccess = useResourceActions('purchase_received');
  const { date, timestamp } = useAdminDateFormatters();
  const [, navigate] = useLocation();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const [editing, setEditing] = useState(false);
  const enterEdit = useRef(new URLSearchParams(window.location.search).get('edit') === '1');
  const allOrdersButton = useRef(null);
  const [nonce, setNonce] = useState(0);
  const [retry, setRetry] = useState(() => loadOrderMutation(id));
  const [notice, setNotice] = useState('');
  const [receiving, setReceiving] = useState(null);
  const [receivingError, setReceivingError] = useState('');
  const pending = retry.status === 'found' ? retry.pending : null;
  const blocked = retry.status === 'blocked' ? retry.message : '';
  useEffect(() => {
    if (editing || pending || blocked) return undefined;
    const refresh = () => { if (!document.hidden) setNonce((n) => n + 1); };
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [editing, pending, blocked]);

  useEffect(() => {
    const controller = new AbortController();
    setOrder(null); setError(''); setDenied(false);
    getPurchaseOrder(id, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setOrder(result);
      setReceiving(null); setReceivingError('');
      if (receivingAccess.read) sourcePR(id, null, controller.signal).then((data) => {
        if (!controller.signal.aborted) setReceiving(data);
      }).catch((cause) => { if (!controller.signal.aborted) setReceivingError(cause.message); });
      // Reconcile an edit even if a later mutation changed/deleted the order.
      if (pending?.operation === 'edit') setEditing(true);
      else if (enterEdit.current && result.status === 'open' && !result.activeReceiptCount && !pending && !blocked) setEditing(true);
      enterEdit.current = false;
    }).catch((cause) => {
      if (controller.signal.aborted) return;
      setError(describeError(cause, 'The saved purchase order could not be loaded.'));
      setDenied(isPermissionError(cause));
    });
    return () => controller.abort();
    // Retry metadata is consumed on mount/reload, not after each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, nonce]);

  function reload() {
    const next = loadOrderMutation(id);
    setRetry(next); setEditing(false);
    setNonce((n) => n + 1);
  }

  let createPR = null;
  if (receivingAccess.read && receiving) {
    const linked = (receiving.receipts || []).filter((r) => r.poId === receiving.id);
    const balances = receiving.balances || getPOBalances(receiving, linked);
    try {
      const roll = rollupPOReceiving(receiving, linked, balances);
      createPR = createPRState(receiving, roll);
    } catch {
      createPR = null;
    }
  }

  return <AdminLayout title={order?.number || 'Purchase Order'} breadcrumb={{ label: order?.number, loading: !order && !error, editing }}><div className="po-page po-page--detail">
    <div className="admin-page-head"><div><h1>{order?.number || 'Purchase Order'}</h1></div>
      {!editing && <div className="po-head-actions">
        {order && !error && <>
          <ProcurementDocumentActions key={order.id} kind="po" record={order} renderActions={(actions) => (
            <span className="po-actions" role="group" aria-label={`${order.number} document actions`}>
              {actions.map((action) => (
                <button key={action.key} type="button" className="admin-button admin-button--secondary" aria-label={action.label} disabled={action.disabled} onClick={action.onSelect}>{action.inlineText}</button>
              ))}
            </span>
          )} />
          {order.status === 'open' && <button type="button" className="admin-button" disabled={!can.edit || Boolean(order.activeReceiptCount) || Boolean(blocked) || Boolean(pending)} onClick={() => { setRetry(loadOrderMutation(id)); setEditing(true); setNotice(''); }} data-testid="button-edit-po">Edit purchase order</button>}
          {createPR && (createPR.enabled
            ? <Link href={`${PR_BASE}/new?poId=${encodeURIComponent(receiving.id)}`} className="admin-button" data-testid="link-create-pr">Create PR</Link>
            : <button type="button" className="admin-button" disabled data-testid="button-create-pr-disabled">Create PR</button>)}
          <button type="button" className="admin-button admin-button--secondary" onClick={reload}>Reload latest order</button>
        </>}
        <button ref={allOrdersButton} type="button" className="admin-button admin-button--secondary" onClick={() => navigate(BASE)}>All orders</button>
      </div>}
    </div>
    {!editing && order && !error && createPR && !createPR.enabled && <p className="porx-reason po-detail-create-pr-reason" role="note" data-testid="text-create-pr-reason">{createPR.reason}</p>}
    {error ? <section className="admin-panel po-recovery" role="alert"><h2>{denied ? 'Access required' : 'Order unavailable'}</h2><p>{error}</p>{!denied && <button type="button" className="admin-button" onClick={reload}>Try again</button>}</section>
      : !order ? <p role="status">Loading saved purchase order…</p>
      : editing ? <Editor key={`${id}:${nonce}`} order={order} onCancel={() => setEditing(false)} onReload={reload} onSaved={(saved) => { setOrder(saved); setEditing(false); setRetry(loadOrderMutation(id)); setNotice('Purchase order changes saved.'); }} />
      : <section className="admin-panel">
        {notice && <p className="admin-feedback" role="status">{notice}</p>}
        {blocked && <p className="admin-feedback admin-feedback--error" role="alert">{blocked}</p>}
        <div className="po-review">
          <p><strong>Status: {order.status}</strong> · Version {order.version}</p>
          <dl className="po-detail-grid">
            <div><dt>Vendor</dt><dd>{order.vendorName}</dd></div><div><dt>Storage location</dt><dd>{order.locationName}</dd></div>
            <div><dt>PO date</dt><dd>{date(order.poDate)}</dd></div><div><dt>Expected delivery</dt><dd>{date(order.expectedDate)}</dd></div>
            <div><dt>Created</dt><dd>{timestamp(order.createdAt, true)}</dd></div>{hasRecordUpdate(order) && <div><dt>Last updated</dt><dd>{order.recordUpdate.by} · {timestamp(order.recordUpdate.at, true)}</dd></div>}
            {order.deletedAt && <div><dt>Deleted</dt><dd>{timestamp(order.deletedAt, true)}</dd></div>}
          </dl>
          <TaxBasis basis={order.taxBasis} />
        </div>
        <LineTable lines={order.lines} figures={order} />
        {!!order.activeReceiptCount && <p className="admin-feedback">Active receipts prevent editing this PO. <button type="button" className="po-link" onClick={() => navigate(`/admin/inventory/purchase-received?poId=${id}`)}>View linked receipts ({order.activeReceiptCount})</button></p>}
        {receivingError && <p className="admin-feedback admin-feedback--error" role="alert">Receiving is unavailable: {receivingError}</p>}
        {receivingAccess.read && receiving && <>
          <p className="admin-feedback porx-fulfillment-banner" data-testid="banner-po-fulfillment">
            <span>Fulfillment:</span>
            <span className={fulfilClass(receiving.fulfillment)}>{receiving.fulfillment}</span>
            <span aria-hidden="true">·</span>
            <span>separate from PO lifecycle</span>
            <span className={`po-status${order.status === 'deleted' ? ' po-status--draft' : ''}`}>{order.status}</span>
          </p>
          <POReceivingSection order={receiving} receipts={receiving.receipts} />
        </>}
      </section>}
  </div></AdminLayout>;
}
