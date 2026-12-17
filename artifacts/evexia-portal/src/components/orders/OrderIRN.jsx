import { useEffect, useRef, useState } from 'react';
import { FileKey, X } from 'lucide-react';
import ImmDialog from '../immunotherapy/ImmDialog.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { getSession } from '../../auth/adminSession.js';
import { setNavigationGuard } from '../../auth/navigationGuard.js';
import { useOrderActions, useOrderPortal } from './OrderPortalContext.jsx';
import './orderIRN.css';
import { inlineRowAction } from '../admin/RowActions.jsx';

const invalidNumber = (value) => {
  const number = value.trim();
  return !number || [...number].length > 256 || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>]/u.test(number);
};

export function OrderIRNSummary({ order }) {
  return order?.irn ? <p className="order-irn-summary" data-testid="text-order-irn"><strong>IRN Number:</strong> {order.irn.number}</p> : null;
}

// One dialog at listing scope: background list refreshes may replace row
// buttons but must never discard a pending operation or its entered text.
export function useOrderIRN(kind, request, onSaved) {
  const can = useOrderActions(kind);
  const { portal } = useOrderPortal();
  const { user } = useAdminSession();
  const [selected, setSelected] = useState(null);
  const focus = useRef(null), fallback = useRef(null);
  const permitted = portal !== 'mr' && (['kits', 'lupin'].includes(kind) ? can.protected : can.edit);
  const describeAction = (order) => permitted && (order.irn || order.irnCanRecord === true) ? {
    key: 'irn', label: `${order.irn ? 'View IRN' : 'Add IRN number'} for ${order.number}`, menuLabel: order.irn ? 'View IRN' : 'Add IRN', icon: FileKey,
    title: order.irn ? 'View IRN' : 'Add IRN number', className: 'admin-icon-button order-view-action',
    testId: `button-order-irn-${kind}-${order.id}`,
    onSelect: (event) => {
      focus.current = event.currentTarget;
      fallback.current = event.currentTarget.closest('section[aria-label]');
      setSelected({ order, owner: user?.id });
    },
  } : null;
  return {
    describeAction,
    action: (order) => inlineRowAction(describeAction(order)),
    dialog: <>
      {selected && <IRNDialog key={`${selected.owner}/${selected.order.id}`} {...selected} kind={kind} request={request}
        returnFocusRef={{ get current() { return focus.current?.isConnected ? focus.current : fallback.current; } }}
        onClose={() => setSelected(null)} onSaved={onSaved} />}</>,
  };
}

function IRNDialog({ order: initial, owner, kind, request, onClose, onSaved, returnFocusRef }) {
  const { user } = useAdminSession();
  const [order, setOrder] = useState(initial), [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState(''), [conflict, setConflict] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [editing, setEditing] = useState(false);
  const input = useRef(null), editButton = useRef(null), closeButton = useRef(null);
  const focusAfterRefresh = useRef(false);
  const operation = useRef(null), sending = useRef(false), alive = useRef(true);
  const changedAccount = !owner || user?.id !== owner;
  const locked = busy || uncertain;
  const canCorrect = kind === 'immunotherapy' && order.irnCanCorrect === true;
  useEffect(() => {
    if (locked) return;
    if (editing) input.current?.focus();
    else if (savedNotice || focusAfterRefresh.current) (editButton.current || closeButton.current)?.focus();
    focusAfterRefresh.current = false;
  }, [editing, savedNotice, locked]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!locked) return undefined;
    const release = setNavigationGuard(() => {
      setError('Keep this IRN dialog open and retry the unchanged save until its outcome is confirmed.');
      return true;
    });
    const unload = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', unload);
    return () => { release(); window.removeEventListener('beforeunload', unload); };
  }, [locked]);
  const active = () => alive.current && getSession().user?.id === owner;
  async function save(event) {
    event.preventDefault();
    if (sending.current || changedAccount || conflict || (!uncertain && (
      invalidNumber(number) || (order.irn
        ? !editing || !canCorrect || number.trim() === order.irn.number
        : !order.irnCanRecord)))) return;
    sending.current = true; setBusy(true); setError('');
    if (!operation.current) operation.current = Object.freeze({
      correcting: editing,
      body: Object.freeze({ expected_version: order.version, number: number.trim(), idempotencyKey: crypto.randomUUID() }),
    });
    const { body, correcting } = operation.current;
    try {
      const saved = await request(`/${order.id}/irn${correcting ? '/correct' : ''}`, { body });
      if (!active()) return;
      const receipt = saved?.irnCorrection;
      const confirmed = correcting
        ? receipt?.operationId === body.idempotencyKey && receipt.number === body.number
          && receipt.correctedBy === owner && receipt.correctionVersion === body.expected_version + 1
          && typeof receipt.correctedAt === 'string'
          && saved?.irn && saved.version >= receipt.correctionVersion
        : saved?.irn?.number === body.number && saved.irn.recordedBy === owner
          && saved.irn.recordVersion === body.expected_version + 1 && saved.version >= saved.irn.recordVersion;
      if (saved?.id !== order.id || !confirmed || !Number.isSafeInteger(saved.version)) {
        const cause = new Error('The IRN save could not be confirmed. Retry the unchanged save.');
        cause.ambiguous = true; throw cause;
      }
      operation.current = null; setUncertain(false); setOrder(saved); setSavedNotice(true); setEditing(false);
      onSaved(saved);
    } catch (cause) {
      if (!active()) return;
      // Only the server's durable rejection marker can resolve an earlier
      // ambiguous correction as not committed; an ordinary 4xx cannot.
      const terminalCorrection = operation.current?.correcting && cause.terminal === true;
      const keep = !terminalCorrection && (uncertain || Boolean(cause.ambiguous));
      setUncertain(keep);
      if (!keep) operation.current = null;
      if (!keep && cause.status === 409) setConflict(true);
      setError(keep
        ? 'The save outcome is not confirmed. Keep this dialog open and retry the unchanged save; do not enter another IRN.'
        : cause.status === 409
          ? 'The saved order changed or no longer accepts this IRN. Refresh the saved order before continuing. Your entered text is preserved.'
          : cause.status === 422
            ? 'Enter 1–256 plain-text characters without controls or markup. Your entered text is preserved.'
            : 'The IRN was not accepted. Check your access or connection and retry. Your entered text is preserved.');
    } finally {
      sending.current = false;
      if (alive.current) {
        // A renewal/account boundary may prevent consumption of a successful
        // reply. Retain the original operation, never unlock it as a new save.
        if (operation.current) setUncertain(true);
        setBusy(false);
      }
    }
  }
  async function refresh() {
    if (sending.current || locked || changedAccount) return;
    sending.current = true; setBusy(true); setError('');
    try {
      const current = await request(`/${order.id}`);
      if (!active()) return;
      if (current?.id !== order.id || !Number.isSafeInteger(current.version)) throw new Error();
      focusAfterRefresh.current = true;
      setOrder(current); setConflict(false); onSaved(current);
    } catch {
      if (active()) setError('The latest saved order could not be loaded. Your entered text is preserved.');
    } finally { sending.current = false; if (alive.current) setBusy(false); }
  }
  const close = () => { if (!sending.current && !locked) onClose(); };
  return <ImmDialog title="IRN Number" eyebrow={order.number} className="order-irn-dialog"
    returnFocusRef={returnFocusRef} onClose={close} testId="dialog-order-irn">
    <button type="button" className="admin-icon-button order-irn-dialog__close" aria-label="Close IRN Number"
      disabled={locked} onClick={close} data-testid="button-irn-close-icon"><X size={18} aria-hidden="true" /></button>
    {changedAccount ? <p role="alert">The signed-in account changed. This account cannot view, send or recover the original IRN operation.</p>
      : <form onSubmit={save}>
        {order.irn && !editing ? <OrderIRNSummary order={order} /> : <label className="order-irn-dialog__field">
          <span className="order-irn-dialog__label">IRN Number <span aria-hidden="true">*</span></span>
          <input ref={input} name="irn-number" required value={number} disabled={locked} data-testid="input-order-irn"
            onChange={(event) => setNumber(event.target.value)} />
          {number && invalidNumber(number) && <small role="status">Enter 1–256 plain-text characters without controls, line breaks or markup.</small>}
        </label>}
        {savedNotice && <p role="status">IRN save confirmed. Showing the current saved value.</p>}
        {error && <p role="alert">{error}</p>}
        {!order.irn && !order.irnCanRecord && <p role="status">This saved order no longer accepts an IRN.</p>}
        {editing && !canCorrect && <p role="status">This order no longer permits IRN correction. Your entered text is preserved.</p>}
        <div className="admin-dialog__actions">
          {!editing && <button ref={closeButton} type="button" className="admin-button admin-button--secondary" disabled={locked} onClick={close} data-testid="button-irn-close">Close</button>}
          {conflict && !uncertain && <button type="button" className="admin-button admin-button--secondary" disabled={busy} onClick={refresh} data-testid="button-irn-refresh">Refresh saved order</button>}
          {order.irn && !editing && canCorrect && <button ref={editButton} type="button" className="admin-button"
            disabled={locked || conflict} data-testid="button-irn-edit" onClick={() => {
              setNumber(order.irn.number); setSavedNotice(false); setError(''); setEditing(true);
            }}>Edit</button>}
          {editing && <button type="button" className="admin-button admin-button--secondary"
            disabled={locked} data-testid="button-irn-cancel" onClick={() => {
              setEditing(false); setNumber(order.irn.number); setError('');
              requestAnimationFrame(() => (editButton.current || closeButton.current)?.focus());
            }}>Cancel</button>}
          {(!order.irn || editing) && <button type="submit" className="admin-button" data-testid="button-irn-save"
            disabled={busy || conflict || (!uncertain && (invalidNumber(number) || (editing
              ? !canCorrect || number.trim() === order.irn.number : !order.irnCanRecord)))}>
            {busy ? 'Saving…' : uncertain ? 'Retry unchanged save' : 'Save'}</button>}
        </div>
      </form>}
  </ImmDialog>;
}
