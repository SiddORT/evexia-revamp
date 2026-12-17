import { useEffect, useRef, useState } from 'react';
import { Ban } from 'lucide-react';
import { useOrderActions, useOrderPortal } from './OrderPortalContext.jsx';
import ImmDialog from '../immunotherapy/ImmDialog.jsx';
import { getSession, purchaseOrderRequest } from '../../auth/adminSession.js';
import { setNavigationGuard } from '../../auth/navigationGuard.js';
import { announceOrderChange } from '../../services/orderFreshness.js';
import { useAdminDateFormatters } from '../admin/adminPreferences.js';
import './orderCancellation.css';

const journalKey = owner => `evexia:order-cancellation:v1:${owner}`;
const eligibleStatus = order => !order.cancellation && ['Confirmed', 'Saved', 'Approved', 'In process', 'Rejected'].includes(order.status);
const send = (kind, id, action, body) => purchaseOrderRequest(`/${kind}/${id}/${action}`, { body }, 'order-cancellations');
function read(owner) {
  const raw = window.localStorage.getItem(journalKey(owner));
  if (raw === null) return null;
  const value = JSON.parse(raw);
  if (value.owner !== owner || !['immunotherapy', 'kits', 'spt', 'lupin'].includes(value.kind)
      || !/^[0-9a-f-]{36}$/i.test(value.order?.id || '') || typeof value.order.number !== 'string'
      || !/^[0-9a-f-]{36}$/i.test(value.body?.idempotencyKey || '') || !Number.isSafeInteger(value.body.expected_version)
      || !/^[0-9a-f]{64}$/.test(value.body.reviewToken || '')
      || ![null, 'restore', 'finished'].includes(value.body.disposition)) {
    throw new Error('The saved cancellation request is unreadable. Do not clear browser storage or start a replacement; request an authorized reconciliation.');
  }
  return value;
}

// One shared owner journal survives reloads and serializes all four listings.
// It stores only frozen operation metadata, never attachments or clinical data.
export function useOrderCancellation(kind, onDone, { blocked = false, onLockChange } = {}) {
  const can = useOrderActions(kind);
  const { portal } = useOrderPortal();
  const { timestamp } = useAdminDateFormatters();
  const owner = getSession().user?.id;
  const permitted = portal !== 'mr' && can.cancel;
  const [order, setOrder] = useState(null), [disposition, setDisposition] = useState('');
  const [review, setReview] = useState(null), [error, setError] = useState('');
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null), [journalError, setJournalError] = useState('');
  const [outcome, setOutcome] = useState(null);
  const sending = useRef(false), trigger = useRef(null), frozen = useRef(null);
  const alive = useRef(true), sequence = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; sequence.current++; }; }, []);
  const sameOwner = () => alive.current && getSession().user?.id === owner;
  useEffect(() => {
    if (!permitted || !owner) return undefined;
    const sync = () => {
      try { const saved = read(owner); setPending(saved); frozen.current = saved; setJournalError(''); }
      catch (cause) { setJournalError(cause.message); }
    };
    sync(); window.addEventListener('storage', sync);
    window.addEventListener('evexia-cancellation-journal', sync);
    return () => { window.removeEventListener('storage', sync); window.removeEventListener('evexia-cancellation-journal', sync); };
  }, [owner, permitted]);
  const locked = busy || Boolean(pending) || Boolean(journalError);
  useEffect(() => { onLockChange?.(locked); return () => onLockChange?.(false); }, [locked, onLockChange]);
  useEffect(() => {
    if (!locked) return undefined;
    const release = setNavigationGuard(() => {
      setError('Resolve the frozen cancellation request before leaving or starting another action.'); return true;
    });
    const unload = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', unload);
    return () => { release(); window.removeEventListener('beforeunload', unload); };
  }, [locked]);
  useEffect(() => {
    if (!order || pending || outcome || !permitted) return undefined;
    const token = ++sequence.current;
    setLoading(true); setReview(null); setError('');
    send(kind, order.id, 'review', { expected_version: order.version, disposition: disposition || null })
      .then(value => { if (sameOwner() && token === sequence.current) setReview(value); })
      .catch(cause => { if (sameOwner() && token === sequence.current) setError(cause.message); })
      .finally(() => { if (sameOwner() && token === sequence.current) setLoading(false); });
    return () => { sequence.current++; };
  }, [order, disposition, pending, outcome, permitted]);
  function announce() {
    announceOrderChange(`${kind}-orders`);
    window.dispatchEvent(new Event('evexia-cancellation-journal'));
  }
  async function commit(recover = false) {
    if (sending.current || !permitted || !sameOwner()) return;
    if (!navigator.locks?.request) { setError('Browser request locking is unavailable. Cancellation cannot be safely submitted here.'); return; }
    sending.current = true; setBusy(true); setError('');
    try {
      await navigator.locks.request(`evexia:order-cancellation:${owner}`, async () => {
        if (!sameOwner()) throw new Error('The signed-in account changed. Only the original actor can recover this request.');
        let operation = read(owner);
        if (!recover) {
          if (operation || blocked || !review?.eligible || review.orderId !== order?.id
              || review.version !== order.version || review.disposition !== (disposition || null)) {
            throw new Error('Review this saved order again, or resolve the earlier request first.');
          }
          operation = { owner, kind, order: { id: order.id, number: order.number }, body: {
            expected_version: order.version, disposition: disposition || null,
            reviewToken: review.token, idempotencyKey: crypto.randomUUID(),
          } };
          window.localStorage.setItem(journalKey(owner), JSON.stringify(operation));
          if (JSON.stringify(read(owner)) !== JSON.stringify(operation)) throw new Error('The frozen request could not be retained safely.');
          frozen.current = operation; setPending(operation);
          window.dispatchEvent(new Event('evexia-cancellation-journal'));
        }
        if (!operation || operation.kind !== kind) throw new Error('Open the order family named in the pending request to reconcile it.');
        const value = await send(operation.kind, operation.order.id,
          recover ? `requests/${operation.body.idempotencyKey}` : 'cancel', operation.body);
        if (!sameOwner()) return;
        if (!['committed', 'rejected', 'absent'].includes(value?.state)
            || (value.state === 'committed' && (value.orderId !== operation.order.id
              || value.version !== operation.body.expected_version + 1 || !value.cancellation))) {
          throw new Error('The cancellation outcome could not be confirmed. Check the frozen request; do not submit another.');
        }
        window.localStorage.removeItem(journalKey(owner));
        if (read(owner)) throw new Error('The earlier outcome is known, but its request journal could not be cleared. Check outcome again.');
        frozen.current = null; setPending(null); setOutcome(value); setReview(null);
        announce();
        if (value.state === 'committed') onDone?.();
      });
    } catch (cause) {
      if (sameOwner()) {
        setError(cause.message || 'Outcome uncertain. Check the unchanged frozen request.');
        try { setPending(read(owner)); } catch (failure) { setJournalError(failure.message); }
      }
    } finally { sending.current = false; if (sameOwner()) setBusy(false); }
  }
  const close = () => { if (!busy && !pending && !journalError) {
    setOrder(null); setOutcome(null); setReview(null); setError('');
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected) return;
      const heading = document.querySelector('main h1, h1');
      if (heading) { if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1'); heading.focus(); }
    });
  } };
  const describeAction = (saved) => permitted && eligibleStatus(saved) ? {
    key: 'cancel', label: `Cancel order ${saved.number}`, menuLabel: 'Cancel order', icon: Ban, disabled: blocked || locked,
    onSelect: event => {
      trigger.current = event.currentTarget; setDisposition(''); setOrder(saved); setOutcome(null); setError('');
    },
  } : null;
  const action = (saved, { iconOnly = false } = {}) => permitted && eligibleStatus(saved) ? <button type="button"
    className={iconOnly ? 'admin-icon-button order-view-action order-cancellation-trigger--icon' : 'admin-button admin-button--secondary order-cancellation-trigger'}
    aria-label={iconOnly ? `Cancel order ${saved.number}` : undefined}
    title={iconOnly ? 'Cancel order' : undefined}
    disabled={blocked || locked} onClick={event => {
      trigger.current = event.currentTarget; setDisposition(''); setOrder(saved); setOutcome(null); setError('');
    }}>{iconOnly ? <Ban size={16} aria-hidden="true" focusable="false" /> : 'Cancel order'}</button> : null;
  const recovery = permitted && (pending || journalError) && !order ? <div role="alert" className="order-cancellation-notice">
    {journalError || <>Unresolved cancellation: {pending.order.number}. No replacement cancellation is allowed.</>}
    {pending?.kind === kind && <button type="button" className="admin-button admin-button--secondary" disabled={busy}
      onClick={() => { setOrder({ ...pending.order, version: pending.body.expected_version }); setDisposition(pending.body.disposition || ''); setOutcome(null); }}>Review pending outcome</button>}
    {pending && pending.kind !== kind && <p>Open {pending.kind === 'kits' ? 'Kits & Consumables' : pending.kind} orders to check the saved request.</p>}
    {error && <p>{error}</p>}
  </div> : null;
  const dialog = permitted && order ? <ImmDialog title={outcome?.state === 'committed' ? 'Order cancelled' : 'Cancel saved order?'}
    eyebrow={order.number} onClose={close} returnFocusRef={trigger} className="order-cancellation-dialog"
    description="Permanent cancellation before first shipment only. The order and its history are retained; external documents and sent messages are not recalled.">
    {outcome ? <>
      <p role="status">{outcome.state === 'committed' ? 'Cancelled. Active reporting will exclude this order; other orders are unchanged.' : outcome.error}</p>
      {outcome.cancellation && <p>Actor {outcome.cancellation.actorId} · {timestamp(outcome.cancellation.at)} · {outcome.cancellation.disposition === 'restore' ? 'Restore inventory' : outcome.cancellation.disposition === 'finished' ? 'Add to Finished Floor' : 'No inventory effect'}</p>}
      {outcome.cancellation?.inventoryChanged === false && <p>No stock posting or prepared bottle was created or released.</p>}
    </> : <>
      {kind === 'immunotherapy' && <fieldset disabled={busy || Boolean(pending)}><legend>Physical preparation confirmation (required)</legend>
        <label><input type="radio" name="it-cancellation-disposition" checked={disposition === 'restore'} onChange={() => setDisposition('restore')} />Restore inventory — not physically prepared</label>
        <label><input type="radio" name="it-cancellation-disposition" checked={disposition === 'finished'} onChange={() => setDisposition('finished')} />Add to Finished Floor — physically prepared</label>
        <p>Approval alone does not prove preparation. Reused bottles retain their physical identity and never become raw ingredients.</p>
      </fieldset>}
      {!pending && (loading ? <p role="status">Reviewing saved shipping, financial and inventory evidence…</p> : review && <>
        <p>{review.notice}</p>
        {review.reasons.length > 0 && <div role="status"><strong>Cancellation blocked</strong><ul>{review.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></div>}
        <ul>{review.effects.map((effect, index) => <li key={index}>
          {effect.suborderId && <strong>{effect.suborderId}: </strong>}{effect.message}
          {effect.quantityMl && <> {effect.quantityMl} ml · lot {effect.lotId} · original location {effect.locationId}.</>}
          {effect.expiryDate && <> Expiry: {effect.expiryDate}.</>}
        </li>)}</ul>
      </>)}
      {pending && <p role="status">The frozen request must be resolved before changing the disposition, closing, or submitting another request.</p>}
    </>}
    {(error || journalError) && <p role="alert">{journalError || error}</p>}
    {error && !pending && !outcome && !journalError && <button type="button" className="admin-button admin-button--secondary"
      disabled={busy || loading} onClick={async () => {
        setLoading(true); setError('');
        try {
          const latest = await purchaseOrderRequest(`/${order.id}`, {}, `${kind}-orders`);
          if (sameOwner()) { setDisposition(''); setReview(null); setOrder(latest); }
        } catch (cause) { if (sameOwner()) setError(cause.message); }
        finally { if (sameOwner()) setLoading(false); }
      }}>Reload saved cancellation review</button>}
    <div className="admin-dialog__actions">
      <button type="button" className="admin-button admin-button--secondary" disabled={locked} onClick={close}>{outcome ? 'Close' : 'Back'}</button>
      {!outcome && (pending ? <button type="button" className="admin-button" disabled={busy || Boolean(journalError)} onClick={() => commit(true)}>{busy ? 'Checking…' : 'Check frozen request outcome'}</button>
        : <button type="button" className="admin-button admin-button--danger" disabled={busy || blocked || loading || !review?.eligible || Boolean(journalError)} onClick={() => commit()}>{busy ? 'Cancelling…' : 'Confirm cancellation'}</button>)}
    </div>
  </ImmDialog> : null;
  return { action, describeAction, dialog: <>{recovery}{dialog}</> };
}

export default function OrderCancellation({ kind, order, onDone, blocked, onLockChange }) {
  const cancellation = useOrderCancellation(kind, onDone, { blocked, onLockChange });
  return <>{cancellation.action(order)}{cancellation.dialog}</>;
}
