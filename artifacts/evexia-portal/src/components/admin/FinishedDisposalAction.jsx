import { useState } from 'react';
import { businessTextError } from '../../services/masterValidation.js';
import Dialog from './Dialog.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import { inr, newKey, journaledExpiry, reviewFinishedDisposal, saveFinishedDisposal } from '../../services/serverInventory.js';
import { moneyText } from '../../services/finishedFloorText.js';

/** Uses the same owner-bound expiry request journal and recovery UI as raw disposal. */
export default function FinishedDisposalAction({ row, operation, blocked, onClose, onDone, onUncertain }) {
  const can = useResourceActions(operation === 'push' ? 'finished_floor' : 'disposal');
  blocked = blocked || !can[operation === 'push' ? 'separate' : 'dispose'];
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirm = usePlatformConfirm();
  async function submit(e) {
    e.preventDefault();
    if (busy || blocked) return;
    if (businessTextError(reason)) { setError(businessTextError(reason)); document.getElementById('finished-reason')?.focus(); return; }
    if (reason.trim().length < 3) { setError('Enter a reason of at least three characters.'); return; }
    setBusy(true); setError('');
    const body = { sourceKind: 'finished', batchId: row.batchId || row.id,
      expectedVersion: row.finishedVersion || row.version, reason: reason.trim(), operation };
    try {
      const review = await reviewFinishedDisposal(body);
      const b = review.batch;
      const ok = await confirm(operation === 'push'
        ? `Move expired bottle ${row.bottleNumber} of order ${row.orderNumber} to Disposal? Actual cost: ${moneyText(row.actualCost)}. Reason: ${b.reason}. It stays on the Disposal list until it is disposed.`
        : `Confirm physical disposal of one expired finished IT bottle, ${b.batchNo}. Saved actual cost: ${inr(b.expiredValue)}. Reason: ${b.reason}. No raw ingredients will be restored. This is permanent.`,
        { title: operation === 'push' ? 'Push to Disposal' : 'Flush finished bottle', actionLabel: operation === 'push' ? 'Push to Disposal' : 'Confirm physical disposal', destructive: true });
      if (!ok) { setBusy(false); return; }
      const key = newKey();
      await journaledExpiry(key, 'finished', () => saveFinishedDisposal({ ...body, reviewToken: review.reviewToken, idempotencyKey: key }));
      onDone();
    } catch (e) {
      setBusy(false);
      if (e.uncertain) { onUncertain(); return; }
      setError(e.message || 'Nothing changed. Retry the review.');
    }
  }
  return <Dialog title={operation === 'push' ? 'Push to Disposal' : 'Flush finished bottle'} eyebrow="Inventory / Disposal"
    description={operation === 'push' ? 'Say why this expired bottle is going to Disposal.' : 'Review one exact expired physical unit. Used units cannot be disposed. Actual valuation is retained without counting loss twice.'}
    onClose={busy ? () => {} : onClose} dismissDisabled={busy}
    footer={<><button type="button" className="admin-button admin-button--secondary" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="submit" form="finished-disposal" className="admin-button admin-button--danger" disabled={busy || blocked}>{busy ? 'Working…' : 'Review'}</button></>}>
    {error && <p id="finished-reason-error" role="alert" className="admin-feedback admin-feedback--error">{error}</p>}
    <form id="finished-disposal" onSubmit={submit}><label className="imm-field">Reason<textarea id="finished-reason" aria-invalid={Boolean(error)} aria-describedby={error ? 'finished-reason-error' : undefined} value={reason} maxLength={1000} disabled={busy || blocked} onChange={(e) => setReason(e.target.value)} /></label></form>
  </Dialog>;
}
