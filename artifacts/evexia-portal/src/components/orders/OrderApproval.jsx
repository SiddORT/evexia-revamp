import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useOrderActions, useOrderPortal } from './OrderPortalContext.jsx';
import { useAdminDateFormatters } from '../admin/adminPreferences.js';
import ImmDialog from '../immunotherapy/ImmDialog.jsx';
import { getSession, sessionEpoch, subscribeSession } from '../../auth/adminSession.js';
import { setNavigationGuard } from '../../auth/navigationGuard.js';
import './orderApproval.css';
import { businessTextError } from '../../services/masterValidation.js';
import OrderReviewStatus from './OrderReviewStatus.jsx';
import FinancialReview from './FinancialReview.jsx';
import { useOrderCancellation } from './OrderCancellation.jsx';
import { OrderIRNSummary } from './OrderIRN.jsx';
import BatchAllocationReview, { SavedBatchConsumption, SavedBatchConsumptionDialog } from '../immunotherapy/BatchAllocationReview.jsx';

export default function OrderApproval({ kind, order, request, onApproved, dirty = false, blocked: externallyBlocked = false, onLockChange, proposedValues, editing = false, showReviewHistory = true, showSavedViewLink = true, pendingReviewLabel, savedConsumptionPresentation = 'inline', statusCapsule = false }) {
  const can = useOrderActions(kind);
  const { portal } = useOrderPortal();
  const { timestamp } = useAdminDateFormatters();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [cancelLocked, setCancelLocked] = useState(false);
  const blocked = externallyBlocked || cancelLocked;
  const [confirmReject, setConfirmReject] = useState(false);
  const [reason, setReason] = useState(''), [ignoreDraft, setIgnoreDraft] = useState(false);
  const [conflict, setConflict] = useState('');
  const [financial, setFinancial] = useState(null), [approvalReason, setApprovalReason] = useState('');
  const [financialRevision, setFinancialRevision] = useState(0);
  const [batchReview, setBatchReview] = useState(null), [batchRevision, setBatchRevision] = useState(0);
  const [savedBatchesOpen, setSavedBatchesOpen] = useState(false);
  const savedBatchesTrigger = useRef(null);
  const session = useSyncExternalStore(subscribeSession, getSession);
  const accountKey = `${session.user?.id || ''}:${sessionEpoch()}`;
  const batchesRequired = kind === 'immunotherapy';
  const adminImmunotherapy = batchesRequired && portal !== 'mr';
  const savedBatchesInDialog = adminImmunotherapy && savedConsumptionPresentation === 'dialog';
  const currentBatches = batchReview?.orderId === order.id && batchReview?.version === order.version
    && batchReview?.accountKey === accountKey ? batchReview : null;
  const batchesReady = !batchesRequired || Boolean(currentBatches && ['ready', 'not_applicable'].includes(currentBatches.state));
  const compact = kind === 'kits' && portal !== 'mr';
  const deferred = ['kits', 'spt', 'lupin'].includes(kind);
  const freeKit = kind === 'kits' && order.freeKit?.classification === 'Free kit';
  const reviewRequired = deferred && Boolean(order.mrId) && !freeKit;
  const submission = useRef(null), sending = useRef(false);
  const decisionFocus = useRef(null);
  // Kits/Lupin decisions are protected operations, not assignable Edit grants.
  const permitted = portal !== 'mr' && (['kits', 'lupin'].includes(kind) ? can.protected : can.edit);
  const eligibility = order.decisionEligibility;
  const eligible = Boolean(eligibility?.canReject);
  const pendingReview = Boolean(pendingReviewLabel && order.status === 'Confirmed' && !order.approval && !order.rejection);
  const pricingReady = freeKit || !compact || Boolean(order.pricing && eligibility?.canApprove);
  const currentFinancial = !compact ? financial
    : financial?.orderId === order.id && financial?.version === order.version
      && financial.reviewValues === '' ? financial : null;
  const owner = useRef(getSession().user?.id).current;
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    onLockChange?.(busy || uncertain || cancelLocked);
    return () => onLockChange?.(false);
  }, [busy, uncertain, cancelLocked, onLockChange]);
  const resubmittable = portal === 'mr' && order.status === 'Rejected' && order.mrEditable && order.correctionSaved;
  useEffect(() => {
    if (!busy && !uncertain) return undefined;
    const release = onLockChange ? () => {} : setNavigationGuard(() => {
      setError('Keep this saved view open and retry the unchanged decision until its outcome is confirmed.');
      return true;
    });
    const unload = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', unload);
    return () => { release(); window.removeEventListener('beforeunload', unload); };
  }, [busy, uncertain, onLockChange]);
  const cancellation = useOrderCancellation(kind, () => {
    request(`/${order.id}`).then(onApproved).catch(() => setError('Cancellation committed. Reopen the saved view to load its latest history.'));
  }, { blocked: externallyBlocked || busy || uncertain || dirty, onLockChange: setCancelLocked });
  const cancellationAction = cancellation.action(order);
  const renderActions = (batchAction = null) => (cancellationAction || permitted) && <div className="order-approval__actions order-approval__toolbar" role="group" aria-label="Saved order actions">
    {cancellationAction}
    {permitted && savedBatchesInDialog && order.materialConsumption && <button type="button"
      className="admin-button admin-button--secondary" ref={savedBatchesTrigger}
      aria-haspopup="dialog" aria-expanded={savedBatchesOpen}
      onClick={() => setSavedBatchesOpen(true)}>Review batches</button>}
    {batchAction}
    {permitted && <>
      <button type="button" className="admin-button" disabled={busy || blocked || dirty || Boolean(conflict) || (uncertain ? submission.current?.decision !== 'approve' : !eligibility?.canApprove || !pricingReady || !batchesReady || (deferred && approvalReason.length > 2000) || (reviewRequired && !currentFinancial))} onClick={() => decide('approve')}>{busy && submission.current?.decision === 'approve' ? 'Approving…' : uncertain && submission.current?.decision === 'approve' ? 'Retry unchanged approval' : 'Approve order'}</button>
      <button type="button" className="admin-button admin-button--danger" disabled={busy || blocked || uncertain || !eligible || Boolean(conflict)} onClick={() => { setReason(''); setIgnoreDraft(false); setConfirmReject(true); }}>Reject order</button>
    </>}
  </div>;
  async function decide(decision) {
    if (sending.current || blocked || (!permitted && decision !== 'resubmit') || (conflict && !uncertain)) return;
    if (!submission.current && decision !== 'resubmit') {
      const problem = businessTextError(decision === 'reject' ? reason : deferred ? approvalReason : '');
      if (problem) {
        setError(problem);
        document.getElementById(decision === 'reject' ? 'order-rejection-reason' : 'order-approval-reason')?.focus();
        return;
      }
    }
    if (!owner || getSession().user?.id !== owner) {
      setError('The signed-in account changed. This account cannot send or recover the original operation.'); return;
    }
    if (!submission.current && (decision === 'resubmit' ? !resubmittable || dirty
      : decision === 'approve' ? !eligibility?.canApprove || !pricingReady || !batchesReady || dirty || (deferred && approvalReason.length > 2000) || (reviewRequired && !currentFinancial)
        : !eligibility?.canReject || !reason.trim() || reason.length > 2000 || (dirty && !ignoreDraft))) return;
    if (submission.current && submission.current.owner !== owner) {
      setError('Only the original signed-in account can recover this decision. Keep this page open.'); return;
    }
    sending.current = true; setBusy(true); onLockChange?.(true); setError('');
    if (!submission.current) submission.current = { owner, decision, body: {
      expected_version: order.version, idempotencyKey: crypto.randomUUID(),
      ...(decision === 'approve' && batchesRequired ? { batchReviewToken: currentBatches.token } : {}),
      ...(decision === 'reject' ? { reason: reason.trim() } : decision === 'approve' && deferred
        ? { ...(approvalReason.trim() ? { reason: approvalReason.trim() } : {}), ...(reviewRequired ? { financialReviewToken: currentFinancial.token } : {}) } : {}),
    } };
    const operation = submission.current;
    try {
      const saved = await request(`/${order.id}/${submission.current.decision}`, { body: submission.current.body });
      if (!alive.current || getSession().user?.id !== operation.owner) return;
      if (saved?.id !== order.id || !Number.isSafeInteger(saved.version) || saved.version <= operation.body.expected_version) {
        const failure = new Error('The decision response could not be confirmed. Retry the identical operation.');
        failure.ambiguous = true; throw failure;
      }
      submission.current = null; setUncertain(false); setConfirmReject(false); onApproved(saved);
    } catch (cause) {
      if (!alive.current || getSession().user?.id !== operation.owner) return;
      // Only a serialized, persisted IT-approval rejection can resolve an
      // already uncertain attempt without a successful replay. A plain 4xx
      // (including a failed authentication/read) is not absence evidence.
      const terminalBatchRejection = batchesRequired && operation.decision === 'approve' && cause.terminal;
      const keep = (uncertain || Boolean(cause.ambiguous)) && !terminalBatchRejection;
      setUncertain(keep);
      if (!keep) submission.current = null;
      setError(cause.message || 'Decision was not confirmed.');
      if (cause.code === 'order_financial_review_stale') { setFinancial(null); setFinancialRevision((n) => n + 1); }
      if (!keep && ['imm_batch_review_stale', 'imm_stock_insufficient'].includes(cause.code)) {
        setBatchReview(null); setBatchRevision((n) => n + 1);
      }
      if (!keep && cause.status === 409 && !['order_financial_review_stale', 'imm_batch_review_stale', 'imm_stock_insufficient'].includes(cause.code) && !/^mr_(?:payment_limit|doctor_days_limit|eligibility_)/.test(cause.code || '')) {
        setConflict('The saved order changed. Reopen its saved view separately before making a decision.');
        try {
          const current = await request(`/${order.id}`);
          if (!alive.current || getSession().user?.id !== owner) return;
          setConflict(compact ? `Saved status: ${current.status}. Open the latest saved view before deciding. Your displayed values have not been replaced.`
            : `Saved state: ${current.status} · version ${current.version}. Reopen the saved view before deciding; this page has not replaced your displayed values.`);
        } catch { /* Keep the explicit conflict when the saved read is unavailable. */ }
      }
    } finally { sending.current = false; if (alive.current) setBusy(false); }
  }
  return <section className={`order-approval${compact ? ' order-approval--kits' : ''}${batchesRequired && portal !== 'mr' ? ' order-approval--immunotherapy' : ''}${statusCapsule ? ' order-approval--capsule' : ''}`} aria-label="Admin order decision" ref={decisionFocus} tabIndex={-1}>
    <OrderIRNSummary order={order} />
    <OrderReviewStatus order={order} compact={compact} statusCapsule={statusCapsule} showReviewHistory={showReviewHistory && !adminImmunotherapy}
      statusLabel={pendingReview ? pendingReviewLabel : undefined} />
    {cancellation.dialog}
    {!pendingReview && (!compact || order.approval || order.rejection)
      && (!statusCapsule || order.approval || order.rejection)
      && (kind !== 'immunotherapy' || order.approval || order.rejection || order.status === 'Draft' || !eligible) && <p>{order.approval
      ? <>Approved{order.approval.approvedAt ? ` · ${timestamp(order.approval.approvedAt)}` : ''}{order.approval.approvedBy ? ` · ${order.approval.approvedBy}` : ''}</>
      : order.rejection ? <>Rejected{order.rejection.rejectedAt ? ` · ${timestamp(order.rejection.rejectedAt)}` : ''}{order.rejection.rejectedBy ? ` · ${order.rejection.rejectedBy}` : ''}</>
        : order.status === 'Draft' ? 'Draft · not submitted'
          : eligible ? 'Submitted · awaiting Admin decision' : 'No recorded approval evidence'}</p>}
    {permitted && <>
      {batchesRequired && order.materialConsumption && (savedBatchesInDialog
        ? savedBatchesOpen && <SavedBatchConsumptionDialog order={order}
          onClose={() => setSavedBatchesOpen(false)} returnFocusRef={savedBatchesTrigger} />
        : <SavedBatchConsumption consumption={order.materialConsumption} />)}
      {reviewRequired && eligible && (pricingReady || (compact && dirty)) && <FinancialReview order={order} request={request}
        compact={compact} refreshKey={financialRevision}
        proposedValues={dirty ? proposedValues : null} onEvidence={setFinancial} disabled={busy || uncertain || blocked} />}
      {!eligibility && <p role="status">{compact ? 'Decision availability could not be loaded. Reopen the saved order.' : 'Decision availability is unavailable. Refresh the saved view; a compatible server/schema is required.'}</p>}
      {eligibility?.approvalUnavailable && !(compact && dirty && eligible)
        && !(adminImmunotherapy && eligibility.approvalUnavailable === 'This order has already been decided or is closed.') && <p role="status">{compact
        ? eligible ? editing || order.pricing ? 'Save valid pricing before approval.' : 'Use Edit order and pricing before approval.' : 'This order is already decided or closed.'
        : eligibility.approvalUnavailable}</p>}
      {dirty && <p role="status">{compact ? 'Save changes before approval. Rejection applies only to the saved order; your edits stay here.' : 'Save changes first, then approve the resulting saved version. Rejection can target the saved submission while keeping your unsaved draft here.'}</p>}
      {deferred && eligible && pricingReady && <label className="order-approval__reason">{compact ? 'Approval reason (optional)' : 'Approval reason (optional, up to 2,000 characters)'}
        <textarea id="order-approval-reason" aria-invalid={Boolean(businessTextError(approvalReason))} aria-describedby={businessTextError(approvalReason) ? 'order-approval-text-error' : undefined} value={approvalReason} maxLength={2000} disabled={busy || uncertain || blocked}
          onChange={(event) => setApprovalReason(event.target.value)} />
        {businessTextError(approvalReason) && <span id="order-approval-text-error" role="alert">{businessTextError(approvalReason)}</span>}
      </label>}
    </>}
    {permitted && batchesRequired && eligible ? <BatchAllocationReview key={`${order.id}:${order.version}:${accountKey}`}
      order={order} request={request} accountKey={accountKey} refreshKey={batchRevision}
      onEvidence={setBatchReview} disabled={busy || uncertain || blocked} renderActions={renderActions} />
      : renderActions()}
    {kind !== 'immunotherapy' && showSavedViewLink && !busy && !uncertain && (!compact || conflict || error) && <a className="admin-button admin-button--secondary" href={`/${portal}/orders/${kind === 'kits' ? 'kits-consumables' : kind}/${order.id}`} target="_blank" rel="noopener noreferrer">
      Open latest saved view separately
    </a>}
    {portal === 'mr' && order.status === 'Rejected' && !freeKit && <>
      {!order.correctionSaved && <p>Open Edit order and save your corrections before resubmitting.</p>}
      {dirty && <p>Save corrections before resubmitting. Unsaved changes are not submitted.</p>}
      <button type="button" className="admin-button" disabled={busy || blocked || dirty || Boolean(conflict) || !resubmittable}
        onClick={() => decide('resubmit')}>{busy ? 'Resubmitting…' : uncertain ? 'Retry unchanged resubmission' : 'Resubmit for review'}</button>
    </>}
    {error && <p role="alert">{error}{uncertain && ' Keep this page open and retry the unchanged decision. Do not start a different decision.'}</p>}
    {conflict && <p role="status">{conflict}</p>}
    {confirmReject && <ImmDialog title="Reject order?" eyebrow={order.number}
      description={freeKit ? 'Reject this saved Free kit with a reason. It remains permanently locked and its quota slots are not refunded. Nothing changes until you confirm.' : 'Reject the saved submission and return it to its owning MR for corrections. Pricing is not required. Nothing changes until you confirm.'}
      onClose={() => { if (!busy && !uncertain) setConfirmReject(false); }} className="order-approval__dialog" returnFocusRef={decisionFocus}>
      {error && <p role="alert">{error}</p>}
      {conflict && <p role="status">{conflict}</p>}
      <label>Rejection reason (required, up to 2,000 characters)
        <textarea id="order-rejection-reason" aria-invalid={Boolean(businessTextError(reason))} aria-describedby={businessTextError(reason) ? 'order-rejection-text-error' : undefined} value={reason} maxLength={2000} required disabled={busy || uncertain} onChange={(event) => setReason(event.target.value)} />
        {businessTextError(reason) && <span id="order-rejection-text-error" role="alert">{businessTextError(reason)}</span>}
      </label>
      {dirty && <label><input type="checkbox" checked={ignoreDraft} disabled={busy || uncertain} onChange={(event) => setIgnoreDraft(event.target.checked)} />
        Reject the saved version only. Keep my unsaved edits in this editor; do not save or discard them.
      </label>}
      <div className="order-approval__actions">
        <button type="button" className="admin-button admin-button--secondary" disabled={busy || uncertain} onClick={() => setConfirmReject(false)}>Cancel</button>
        <button type="button" className="admin-button admin-button--danger" disabled={busy || blocked || Boolean(conflict) || (!uncertain && (!reason.trim() || (dirty && !ignoreDraft)))} onClick={() => decide('reject')}>{busy ? 'Rejecting…' : uncertain ? 'Retry unchanged rejection' : 'Reject order'}</button>
      </div>
    </ImmDialog>}
  </section>;
}
