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
import BatchAllocationReview, { SavedBatchConsumption, SavedBatchConsumptionDialog, fetchBatchReview } from '../immunotherapy/BatchAllocationReview.jsx';
import { ReturnedBottleMatchList, finishedSelectionsEqual, hasAvailableFinishedMatches } from '../immunotherapy/ReturnedBottleChoices.jsx';
import { finishedMatchInput, fromOrder, prepareOrderSave, submitOrderSave } from '../../services/serverImmunotherapy.js';

export default function OrderApproval({ kind, order, request, onApproved, onOrderUpdated, dirty = false, blocked: externallyBlocked = false, onLockChange, proposedValues, editing = false, showReviewHistory = true, showReviewStatus = true, onShortages, reviewHistoryDetails = false, pendingReviewLabel, savedConsumptionPresentation = 'inline', statusCapsule = false, presentation = 'inline', returnFocusRef }) {
  const can = useOrderActions(kind);
  const { portal } = useOrderPortal();
  const { timestamp } = useAdminDateFormatters();
  const [busy, setBusy] = useState(false), [checkingMatches, setCheckingMatches] = useState(false), [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [cancelLocked, setCancelLocked] = useState(false);
  const blocked = externallyBlocked || cancelLocked;
  const [confirmReject, setConfirmReject] = useState(false);
  const [confirmApprove, setConfirmApprove] = useState(null);
  const [confirmKitsApprove, setConfirmKitsApprove] = useState(false);
  const [reason, setReason] = useState(''), [ignoreDraft, setIgnoreDraft] = useState(false);
  const [conflict, setConflict] = useState('');
  const [financial, setFinancial] = useState(null);
  const [financialRevision, setFinancialRevision] = useState(0);
  const [batchReview, setBatchReview] = useState(null), [batchRevision, setBatchRevision] = useState(0);
  const [batchFailed, setBatchFailed] = useState(false);
  const [savedBatchesOpen, setSavedBatchesOpen] = useState(false);
  const savedBatchesTrigger = useRef(null);
  const approveTrigger = useRef(null);
  const rejectTrigger = useRef(null);
  const session = useSyncExternalStore(subscribeSession, getSession);
  const accountKey = `${session.user?.id || ''}:${sessionEpoch()}`;
  const batchesRequired = kind === 'immunotherapy';
  const adminImmunotherapy = batchesRequired && portal !== 'mr';
  const savedBatchesInDialog = adminImmunotherapy && savedConsumptionPresentation === 'dialog';
  const currentBatches = batchReview?.orderId === order.id && batchReview?.version === order.version
    && batchReview?.accountKey === accountKey ? batchReview : null;
  const batchesReady = !batchesRequired || Boolean(currentBatches && ['ready', 'not_applicable'].includes(currentBatches.state));
  const headerActions = presentation === 'header-actions';
  const compact = kind === 'kits' && portal !== 'mr';
  const adminLupin = kind === 'lupin' && portal !== 'mr';
  const deferred = ['kits', 'spt', 'lupin'].includes(kind);
  const freeKit = kind === 'kits' && order.freeKit?.classification === 'Free kit';
  const reviewRequired = deferred && Boolean(order.mrId) && !freeKit;
  const submission = useRef(null), sending = useRef(false);
  const decisionFocus = useRef(null);
  // Kits/Lupin decisions have their own Approve / Reject grant; Edit does not include it.
  const permitted = portal !== 'mr' && (['kits', 'lupin'].includes(kind) ? can.decide : can.edit);
  const eligibility = order.decisionEligibility;
  const eligible = Boolean(eligibility?.canReject);
  const pendingReview = Boolean(pendingReviewLabel && order.status === 'Confirmed' && !order.approval && !order.rejection);
  const pricingReady = freeKit || !(compact || headerActions || adminLupin)
    || (kind === 'kits' ? Boolean(order.pricing && eligibility?.canApprove) : Boolean(eligibility?.canApprove));
  const currentFinancial = !(compact || headerActions || adminLupin) ? financial
    : financial?.orderId === order.id && financial?.version === order.version
      && financial.reviewValues === '' ? financial : null;
  const shortageReview = adminImmunotherapy && permitted && eligible;
  const shortages = shortageReview && currentBatches?.state === 'insufficient' ? currentBatches.shortages : null;
  useEffect(() => { onShortages?.(shortages ? Object.fromEntries(shortages.map((s) => [s.materialId, s.quantityMl])) : null); }, [shortages, onShortages]);
  const owner = useRef(getSession().user?.id).current;
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    onLockChange?.(busy || checkingMatches || uncertain || cancelLocked);
    return () => onLockChange?.(false);
  }, [busy, checkingMatches, uncertain, cancelLocked, onLockChange]);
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
      <button type="button" className="admin-button" ref={approveTrigger} disabled={busy || checkingMatches || blocked || dirty || Boolean(conflict) || (uncertain ? submission.current?.decision !== 'approve' : !eligibility?.canApprove || !pricingReady || !batchesReady || (!adminLupin && reviewRequired && !currentFinancial))} aria-describedby={shortages ? `order-shortage-${order.id}` : undefined} onClick={() => startApprove()}>{checkingMatches ? 'Checking matches…' : busy && submission.current?.decision === 'approve' ? 'Approving…' : uncertain && submission.current?.decision === 'approve' ? 'Retry unchanged approval' : 'Approve order'}</button>
      {shortages && <span className="order-approval__shortage-reason">Approve is disabled: {shortages.map((s) => s.name).join(', ')} out of stock.</span>}
      <button type="button" className="admin-button admin-button--danger" disabled={busy || checkingMatches || blocked || uncertain || !eligible || Boolean(conflict)} onClick={() => { setReason(''); setIgnoreDraft(false); setConfirmReject(true); }}>Reject order</button>
    </>}
  </div>;
  async function startApprove() {
    if (adminLupin) {
      if (!uncertain) setError('');
      setConfirmKitsApprove(true);
      return;
    }
    if (!adminImmunotherapy || uncertain || submission.current) {
      return decide('approve');
    }
    if (sending.current || blocked || !permitted || conflict) return;
    if (!owner || getSession().user?.id !== owner) {
      setError('The signed-in account changed. This account cannot send or recover the original operation.'); return;
    }
    if (!eligibility?.canApprove || !batchesReady || dirty) return;
    sending.current = true; setCheckingMatches(true); onLockChange?.(true); setError('');
    try {
      const data = await request('/finished-matches', {
        body: { values: finishedMatchInput(fromOrder(order)), orderId: order.id, expected_version: order.version },
        params: { offset: 0, limit: 10 },
      });
      if (!alive.current || getSession().user?.id !== owner) return;
      if (!hasAvailableFinishedMatches(data)) {
        sending.current = false;
        setCheckingMatches(false);
        return decide('approve');
      }
      setConfirmApprove({
        data,
        offset: 0,
        selections: structuredClone(order.finishedSelections || []),
        loading: false,
        error: '',
      });
    } catch (cause) {
      if (!alive.current || getSession().user?.id !== owner) return;
      setError(cause.message || 'Could not check matching returned finished products. Try again.');
      if (cause.status === 409) {
        setConflict('The saved order changed. Reopen its saved view separately before making a decision.');
        try {
          const current = await request(`/${order.id}`);
          if (!alive.current || getSession().user?.id !== owner) return;
          setConflict(`Saved state: ${current.status} · version ${current.version}. Reopen the saved view before deciding; this page has not replaced your displayed values.`);
        } catch { /* Keep the explicit conflict when the saved read is unavailable. */ }
      }
    } finally {
      sending.current = false;
      if (alive.current) setCheckingMatches(false);
    }
  }
  async function loadApproveMatches(nextOffset) {
    if (!confirmApprove || busy || uncertain || confirmApprove.loading) return;
    if (!owner || getSession().user?.id !== owner) {
      setError('The signed-in account changed. This account cannot send or recover the original operation.'); return;
    }
    setConfirmApprove((cur) => cur ? { ...cur, loading: true, error: '' } : cur);
    try {
      const data = await request('/finished-matches', {
        body: { values: finishedMatchInput(fromOrder(order)), orderId: order.id, expected_version: order.version },
        params: { offset: nextOffset, limit: 10 },
      });
      if (!alive.current || getSession().user?.id !== owner) return;
      setConfirmApprove((cur) => cur ? { ...cur, data, offset: nextOffset, loading: false, error: '' } : cur);
    } catch (cause) {
      if (!alive.current || getSession().user?.id !== owner) return;
      setConfirmApprove((cur) => cur ? { ...cur, loading: false, error: cause.message || 'Returned-product matching unavailable.' } : cur);
    }
  }
  const chooseApproveBottle = (group, unitId) => {
    setConfirmApprove((cur) => {
      if (!cur) return cur;
      const others = cur.selections.filter((s) => s.groupIndex !== group.groupIndex);
      return {
        ...cur,
        selections: unitId ? [...others, { groupIndex: group.groupIndex, unitId, recipeToken: group.recipeToken }] : others,
      };
    });
    setError('');
  };
  async function confirmApproveOrder() {
    if (!confirmApprove) return;
    if (uncertain && submission.current?.decision === 'approve') {
      return decide('approve');
    }
    if (finishedSelectionsEqual(confirmApprove.selections, order.finishedSelections || [])) {
      return decide('approve');
    }
    if (sending.current || blocked || !permitted || conflict || dirty) return;
    if (!owner || getSession().user?.id !== owner) {
      setError('The signed-in account changed. This account cannot send or recover the original operation.'); return;
    }
    sending.current = true; setBusy(true); onLockChange?.(true); setError('');
    try {
      const nextValues = { ...fromOrder(order), finishedSelections: confirmApprove.selections };
      const editSubmission = prepareOrderSave(nextValues, order, crypto.randomUUID());
      const updatedOrder = await submitOrderSave(editSubmission);
      if (!alive.current || getSession().user?.id !== owner) return;
      if (updatedOrder?.id !== order.id || !Number.isSafeInteger(updatedOrder.version) || updatedOrder.version <= order.version) {
        throw new Error('Could not confirm saving returned bottle selections. Reload the saved order before retrying.');
      }
      onOrderUpdated?.(updatedOrder);
      setConfirmApprove((cur) => cur ? { ...cur, selections: structuredClone(updatedOrder.finishedSelections || []) } : cur);

      const review = await fetchBatchReview(request, updatedOrder.id, updatedOrder.version);
      if (!alive.current || getSession().user?.id !== owner) return;
      setBatchReview({ ...review, accountKey });
      if (review.state === 'insufficient') {
        const details = review.shortages.map((s) => `${s.name} (short ${s.quantityMl} ml)`).join(', ');
        setError(details ? `Stock shortage — approval blocked: ${details}` : 'Stock shortage — approval blocked.');
        return;
      }
      if (!['ready', 'not_applicable'].includes(review.state)) {
        setError('Batch review is not ready for approval. Review batches and retry.');
        return;
      }

      submission.current = {
        owner,
        decision: 'approve',
        body: {
          expected_version: updatedOrder.version,
          idempotencyKey: crypto.randomUUID(),
          batchReviewToken: review.token,
        },
      };
      const operation = submission.current;
      const approved = await request(`/${updatedOrder.id}/approve`, { body: operation.body });
      if (!alive.current || getSession().user?.id !== operation.owner) return;
      if (approved?.id !== updatedOrder.id || !Number.isSafeInteger(approved.version) || approved.version <= operation.body.expected_version) {
        const failure = new Error('The decision response could not be confirmed. Retry the identical operation.');
        failure.ambiguous = true; throw failure;
      }
      submission.current = null; setUncertain(false); setConfirmApprove(null); onApproved(approved);
    } catch (cause) {
      if (!alive.current || getSession().user?.id !== owner) return;
      const operation = submission.current;
      if (operation) {
        const terminalBatchRejection = batchesRequired && operation.decision === 'approve' && cause.terminal;
        const keep = (uncertain || Boolean(cause.ambiguous)) && !terminalBatchRejection;
        setUncertain(keep);
        if (!keep) submission.current = null;
        setError(cause.message || 'Decision was not confirmed.');
        if (!keep && ['imm_batch_review_stale', 'imm_stock_insufficient'].includes(cause.code)) {
          setBatchReview(null); setBatchRevision((n) => n + 1);
        }
        if (!keep && cause.status === 409 && !['imm_batch_review_stale', 'imm_stock_insufficient'].includes(cause.code)) {
          setConflict('The saved order changed. Reopen its saved view separately before making a decision.');
          try {
            const current = await request(`/${order.id}`);
            if (!alive.current || getSession().user?.id !== owner) return;
            setConflict(`Saved state: ${current.status} · version ${current.version}. Reopen the saved view before deciding; this page has not replaced your displayed values.`);
          } catch { /* Keep the explicit conflict when the saved read is unavailable. */ }
        }
      } else {
        setError(cause.message || 'Could not update returned bottle selections.');
        if (cause.status === 409 && cause.code === 'imm_stale') {
          setConflict('The saved order changed. Reopen its saved view separately before making a decision.');
          try {
            const current = await request(`/${order.id}`);
            if (!alive.current || getSession().user?.id !== owner) return;
            setConflict(`Saved state: ${current.status} · version ${current.version}. Reopen the saved view before deciding; this page has not replaced your displayed values.`);
          } catch { /* Keep the explicit conflict when the saved read is unavailable. */ }
        }
      }
    } finally {
      sending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function decide(decision) {
    if (sending.current || blocked || (!permitted && decision !== 'resubmit') || (conflict && !uncertain)) return;
    if (!submission.current && decision === 'reject') {
      const problem = businessTextError(reason);
      if (problem) {
        setError(problem);
        document.getElementById('order-rejection-reason')?.focus();
        return;
      }
    }
    if (!owner || getSession().user?.id !== owner) {
      setError('The signed-in account changed. This account cannot send or recover the original operation.'); return;
    }
    if (!submission.current && (decision === 'resubmit' ? !resubmittable || dirty
      : decision === 'approve' ? !eligibility?.canApprove || !pricingReady || !batchesReady || dirty || (reviewRequired && !currentFinancial)
        : !eligibility?.canReject || !reason.trim() || reason.length > 2000 || (dirty && !ignoreDraft))) return;
    if (submission.current && submission.current.owner !== owner) {
      setError('Only the original signed-in account can recover this decision. Keep this page open.'); return;
    }
    sending.current = true; setBusy(true); onLockChange?.(true); setError('');
    if (!submission.current) submission.current = { owner, decision, body: {
      expected_version: order.version, idempotencyKey: crypto.randomUUID(),
      ...(decision === 'approve' && batchesRequired ? { batchReviewToken: currentBatches.token } : {}),
      ...(decision === 'reject' ? { reason: reason.trim() } : decision === 'approve' && reviewRequired
        ? { financialReviewToken: currentFinancial.token } : {}),
    } };
    const operation = submission.current;
    try {
      const saved = await request(`/${order.id}/${submission.current.decision}`, { body: submission.current.body });
      if (!alive.current || getSession().user?.id !== operation.owner) return;
      if (saved?.id !== order.id || !Number.isSafeInteger(saved.version) || saved.version <= operation.body.expected_version) {
        const failure = new Error('The decision response could not be confirmed. Retry the identical operation.');
        failure.ambiguous = true; throw failure;
      }
      submission.current = null; setUncertain(false); setConfirmReject(false); setConfirmApprove(null); setConfirmKitsApprove(false); setFinancial(null); onApproved(saved);
      if (returnFocusRef?.current) requestAnimationFrame(() => returnFocusRef.current?.focus());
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
          setConflict((compact || headerActions || adminLupin) ? `Saved status: ${current.status}. Open the latest saved view before deciding. Your displayed values have not been replaced.`
            : `Saved state: ${current.status} · version ${current.version}. Reopen the saved view before deciding; this page has not replaced your displayed values.`);
        } catch { /* Keep the explicit conflict when the saved read is unavailable. */ }
      }
    } finally { sending.current = false; if (alive.current) setBusy(false); }
  }
  const rejectionReasonError = businessTextError(reason);
  const rejectDialog = confirmReject && <ImmDialog title="Reject order?" eyebrow={order.number}
    description={freeKit ? 'Reject this saved Free kit with a reason. It remains permanently locked and its quota slots are not refunded. Nothing changes until you confirm.' : 'Reject the saved submission and return it to its owning MR for corrections. Pricing is not required. Nothing changes until you confirm.'}
    onClose={() => { if (!busy && !uncertain) setConfirmReject(false); }} dismissDisabled={busy || uncertain} className="order-approval__dialog order-approval__dialog--reject" returnFocusRef={presentation === 'header-actions' ? rejectTrigger : decisionFocus}>
    <div className="order-approval__dialog-body">
      {error && <p role="alert" className="order-approval__dialog-banner order-approval__dialog-banner--error">{error}{uncertain && ' Keep this page open and retry the unchanged decision. Do not start a different decision.'}</p>}
      {conflict && <p role="status" className="order-approval__dialog-banner order-approval__dialog-banner--warning">{conflict}</p>}
      <label className={`admin-dialog__field order-approval__field${rejectionReasonError ? ' order-approval__field--invalid' : ''}`}>
        <span className="admin-dialog__label">Rejection reason <em>(required, up to 2,000 characters)</em></span>
        <textarea id="order-rejection-reason" placeholder="Explain what needs to be corrected before resubmission…" aria-invalid={Boolean(rejectionReasonError)} aria-describedby={rejectionReasonError ? 'order-rejection-text-error' : undefined} value={reason} maxLength={2000} required disabled={busy || uncertain} onChange={(event) => setReason(event.target.value)} />
        {rejectionReasonError && <span id="order-rejection-text-error" className="admin-dialog__error" role="alert">{rejectionReasonError}</span>}
      </label>
      {dirty && <label className="order-approval__checkbox"><input type="checkbox" checked={ignoreDraft} disabled={busy || uncertain} onChange={(event) => setIgnoreDraft(event.target.checked)} />
        <span>Reject the saved version only. Keep my unsaved edits in this editor; do not save or discard them.</span>
      </label>}
    </div>
    <div className="admin-dialog__actions order-approval__actions">
      <button type="button" className="admin-button admin-button--secondary" disabled={busy || uncertain} onClick={() => setConfirmReject(false)}>Cancel</button>
      <button type="button" className="admin-button admin-button--danger" disabled={busy || blocked || Boolean(conflict) || (!uncertain && (!reason.trim() || (dirty && !ignoreDraft)))} onClick={() => decide('reject')}>{busy ? 'Rejecting…' : uncertain ? 'Retry unchanged rejection' : 'Reject order'}</button>
    </div>
  </ImmDialog>;

  const closeApprove = () => {
    if (busy || uncertain) return;
    setConfirmKitsApprove(false);
    setFinancial(null);
    setError('');
  };
  const unavailableText = eligible
    ? (kind === 'kits'
      ? (editing || order.pricing ? 'Save valid pricing before approval.' : 'Use Edit order and pricing before approval.')
      : kind === 'lupin'
        ? (editing ? 'Save valid pricing before approval.' : 'Use Edit order to save pricing before approval.')
        : (editing ? 'Save valid patient amounts before approval.' : 'Use Edit order to save pricing before approval.'))
    : 'This order is already decided or closed.';
  const compactApproveDialog = confirmKitsApprove && <ImmDialog title="Approve order?" eyebrow={order.number}
    description={freeKit ? 'Approve this saved Free kit. It remains permanently locked with no charge or invoice. Nothing changes until you confirm.' : 'Review MR financial evidence and confirm approval of this saved order. Nothing changes until you confirm.'}
    onClose={closeApprove} dismissDisabled={busy || uncertain}
    className="order-approval__dialog order-approval__dialog--kits-approve" testId={`dialog-${kind}-approve`} returnFocusRef={approveTrigger}>
    <div className="order-approval__dialog-body">
      {!eligibility && <p role="status" className="order-approval__dialog-banner order-approval__dialog-banner--status">Decision availability could not be loaded. Reopen the saved order.</p>}
      {eligibility?.approvalUnavailable && !(dirty && eligible) && <p role="status" className="order-approval__dialog-banner order-approval__dialog-banner--status">{unavailableText}</p>}
      {dirty && <p role="status" className="order-approval__dialog-banner order-approval__dialog-banner--warning">Save changes before approval. Your unsaved edits are not included in this approval.</p>}
      {reviewRequired && eligible && (pricingReady || dirty) && <FinancialReview order={order} request={request}
        compact refreshKey={financialRevision}
        proposedValues={dirty ? proposedValues : null} onEvidence={setFinancial} disabled={busy || uncertain || blocked} />}
      {error && <p role="alert" className="order-approval__dialog-banner order-approval__dialog-banner--error">{error}{uncertain && ' Keep this page open and retry the unchanged decision. Do not start a different decision.'}</p>}
      {conflict && <p role="status" className="order-approval__dialog-banner order-approval__dialog-banner--warning">{conflict}</p>}
    </div>
    <div className="admin-dialog__actions order-approval__actions">
      <button type="button" className="admin-button admin-button--secondary" disabled={busy || uncertain} onClick={closeApprove}>Cancel</button>
      <button type="button" className="admin-button"
        disabled={busy || blocked || dirty || Boolean(conflict) || (uncertain ? submission.current?.decision !== 'approve' : !eligibility?.canApprove || !pricingReady || (reviewRequired && !currentFinancial))}
        onClick={() => decide('approve')} data-testid={`${kind}-confirm-approve`}>
        {busy && submission.current?.decision === 'approve' ? 'Approving…' : uncertain && submission.current?.decision === 'approve' ? 'Retry unchanged approval' : 'Confirm approval'}
      </button>
    </div>
  </ImmDialog>;

  if (headerActions) {
    if (!permitted || (!eligible && !uncertain)) return null;
    return <>
      <button type="button" className="admin-button" ref={approveTrigger}
        disabled={busy || blocked || (uncertain && submission.current?.decision !== 'approve')}
        onClick={() => { setError(''); setConfirmKitsApprove(true); }}
        data-testid={`${kind}-approve-order`}>
        {busy && submission.current?.decision === 'approve' ? 'Approving…' : uncertain && submission.current?.decision === 'approve' ? 'Retry unchanged approval' : 'Approve order'}
      </button>
      <button type="button" className="admin-button admin-button--danger" ref={rejectTrigger}
        disabled={busy || blocked || uncertain || !eligible}
        onClick={() => { setReason(''); setIgnoreDraft(false); setError(''); setConfirmReject(true); }}
        data-testid={`${kind}-reject-order`}>
        Reject order
      </button>
      {compactApproveDialog}
      {rejectDialog}
    </>;
  }

  const approvalSummary = order.approval
    ? <>Approved{order.approval.approvedAt ? ` · ${timestamp(order.approval.approvedAt)}` : ''}{order.approval.approvedBy ? ` · ${order.approval.approvedBy}` : ''}</>
    : order.rejection ? <>Rejected{order.rejection.rejectedAt ? ` · ${timestamp(order.rejection.rejectedAt)}` : ''}{order.rejection.rejectedBy ? ` · ${order.rejection.rejectedBy}` : ''}</>
      : order.status === 'Draft' ? 'Draft · not submitted'
        : eligible && kind !== 'immunotherapy' && !adminLupin ? 'Submitted · awaiting Admin decision' : null;
  return <section className={`order-approval${compact ? ' order-approval--kits' : ''}${batchesRequired && portal !== 'mr' ? ' order-approval--immunotherapy' : ''}${statusCapsule ? ' order-approval--capsule' : ''}`} aria-label="Admin order decision" ref={decisionFocus} tabIndex={-1}>
    <OrderIRNSummary order={order} />
    <OrderReviewStatus order={order} compact={compact} statusCapsule={statusCapsule} showStatus={showReviewStatus}
      includeReviewActors={reviewHistoryDetails} showReviewHistory={showReviewHistory && !adminImmunotherapy}
      statusLabel={pendingReview ? pendingReviewLabel : undefined} showPendingPricing={!adminLupin} />
    {cancellation.dialog}
    {!adminLupin && !pendingReview && (!compact || order.approval || order.rejection)
      && (!statusCapsule || order.approval || order.rejection)
      && approvalSummary && <p>{approvalSummary}</p>}
    {permitted && <>
      {batchesRequired && order.materialConsumption && (savedBatchesInDialog
        ? savedBatchesOpen && <SavedBatchConsumptionDialog order={order}
          onClose={() => setSavedBatchesOpen(false)} returnFocusRef={savedBatchesTrigger} />
        : <SavedBatchConsumption consumption={order.materialConsumption} />)}
      {!adminLupin && reviewRequired && eligible && (pricingReady || (compact && dirty)) && <FinancialReview order={order} request={request}
        compact={compact} refreshKey={financialRevision}
        proposedValues={dirty ? proposedValues : null} onEvidence={setFinancial} disabled={busy || uncertain || blocked} />}
      {!eligibility && <p role="status">{compact ? 'Decision availability could not be loaded. Reopen the saved order.' : 'Decision availability is unavailable. Refresh the saved view; a compatible server/schema is required.'}</p>}
      {!adminLupin && eligibility?.approvalUnavailable && !(compact && dirty && eligible)
        && !(adminImmunotherapy && eligibility.approvalUnavailable === 'This order has already been decided or is closed.') && <p role="status">{compact
        ? eligible ? editing || order.pricing ? 'Save valid pricing before approval.' : 'Use Edit order and pricing before approval.' : 'This order is already decided or closed.'
        : eligibility.approvalUnavailable}</p>}
      {dirty && <p role="status">{compact ? 'Save changes before approval. Rejection applies only to the saved order; your edits stay here.' : 'Save changes first, then approve the resulting saved version. Rejection can target the saved submission while keeping your unsaved draft here.'}</p>}
    </>}
    {shortages && <div className="order-approval__shortage" role="alert" id={`order-shortage-${order.id}`}>
      <strong>Out of stock: approval is disabled until stock is added.</strong>
      <ul>{shortages.map((s) => <li key={s.materialId}>{s.name}: short {s.quantityMl} ml</li>)}</ul>
    </div>}
    {shortageReview && batchFailed && <p className="order-approval__shortage" role="alert">Stock check could not be completed. Stock is not confirmed, so approval is disabled. Retry from Review batches.</p>}
    {permitted && batchesRequired && eligible ? <BatchAllocationReview key={`${order.id}:${order.version}:${accountKey}`}
      order={order} request={request} accountKey={accountKey} refreshKey={batchRevision}
      onEvidence={setBatchReview} onFailure={setBatchFailed} disabled={busy || uncertain || blocked} renderActions={renderActions} />
      : renderActions()}
    {portal === 'mr' && order.status === 'Rejected' && !freeKit && <>
      {!order.correctionSaved && <p>Open Edit order and save your corrections before resubmitting.</p>}
      {dirty && <p>Save corrections before resubmitting. Unsaved changes are not submitted.</p>}
      <button type="button" className="admin-button" disabled={busy || blocked || dirty || Boolean(conflict) || !resubmittable}
        onClick={() => decide('resubmit')}>{busy ? 'Resubmitting…' : uncertain ? 'Retry unchanged resubmission' : 'Resubmit for review'}</button>
    </>}
    {!confirmKitsApprove && error && <p role="alert">{error}{uncertain && ' Keep this page open and retry the unchanged decision. Do not start a different decision.'}</p>}
    {!confirmKitsApprove && conflict && <p role="status">{conflict}</p>}
    {compactApproveDialog}
    {confirmApprove && <ImmDialog title="Matching returned finished products" eyebrow={order.number}
      description="Available returned finished bottles match this order. Choose a returned bottle or keep Prepare new for each suborder before moving this order to In process."
      onClose={() => { if (!busy && !uncertain) { setConfirmApprove(null); setError(''); } }}
      dismissDisabled={busy || uncertain}
      className="imm-returned-dialog" testId="dialog-imm-approve-finished" returnFocusRef={approveTrigger}>
      <div className="imm-returned-dialog__body" aria-busy={Boolean(confirmApprove.loading || busy)}>
        {error && <p role="alert" className="imm-batch-review__notice imm-batch-review__error">{error}{uncertain && ' Keep this page open and retry the unchanged decision. Do not start a different decision.'}</p>}
        {conflict && <p role="status" className="imm-batch-review__notice">{conflict}</p>}
        {confirmApprove.error && <div className="imm-returned-match-unavailable"><span role="alert">{confirmApprove.error}</span><button type="button" className="imm-link-btn" disabled={busy || uncertain || confirmApprove.loading} onClick={() => loadApproveMatches(confirmApprove.offset)}>Retry suggestions</button></div>}
        <ReturnedBottleMatchList
          data={confirmApprove.data}
          order={order}
          selections={confirmApprove.selections}
          disabled={busy || uncertain || confirmApprove.loading}
          offset={confirmApprove.offset}
          onChoose={chooseApproveBottle}
          onPrev={() => loadApproveMatches(Math.max(0, confirmApprove.offset - 10))}
          onNext={() => loadApproveMatches(confirmApprove.offset + 10)}
          onRefresh={() => loadApproveMatches(confirmApprove.offset)}
          showPendingNotice={false}
        />
      </div>
      <div className="imm-returned-dialog__actions">
        <button type="button" className="admin-button admin-button--secondary" disabled={busy || uncertain} onClick={() => { setConfirmApprove(null); setError(''); }} data-testid="button-imm-approve-finished-cancel">Cancel</button>
        <button type="button" className="admin-button" disabled={busy || blocked || Boolean(conflict) || confirmApprove.loading} onClick={() => confirmApproveOrder()} data-testid="button-imm-approve-finished-confirm">{busy ? 'Approving…' : uncertain && submission.current?.decision === 'approve' ? 'Retry unchanged approval' : 'Confirm approval'}</button>
      </div>
    </ImmDialog>}
    {rejectDialog}
  </section>;
}
