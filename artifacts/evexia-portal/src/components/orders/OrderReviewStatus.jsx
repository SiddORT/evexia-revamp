import { useAdminDateFormatters } from '../admin/adminPreferences.js';

function lifecycleLabel(order) {
  if (order.status === 'Cancelled') return 'Cancelled · retained history';
  if (order.status === 'Rejected') return 'Rejected · reason and corrections in View';
  if (order.approval) return `Approved · ${order.status}`;
  if (['Confirmed', 'Saved'].includes(order.status)) return `${order.status} · Awaiting review`;
  return order.status;
}

export function reviewLabel(order) {
  return `${order.freeKit?.classification === 'Free kit' ? 'Free kit · ' : ''}${lifecycleLabel(order)}`;
}

export default function OrderReviewStatus({ order, compact = false, statusCapsule = false, showStatus = true, includeReviewActors = false, showReviewHistory = true, statusLabel, showPendingPricing = true }) {
  const { timestamp } = useAdminDateFormatters();
  const label = statusCapsule ? (statusLabel || order.status) : (statusLabel || reviewLabel(order));
  const history = order.reviewHistory?.length ? order.reviewHistory
    : includeReviewActors && (order.approval || order.rejection) ? [{
      decision: order.approval ? 'approve' : 'reject',
      actor: order.approval?.approvedBy || order.rejection?.rejectedBy,
      at: order.approval?.approvedAt || order.rejection?.rejectedAt,
      reason: order.rejection?.reason,
    }] : [];
  return <div className={`order-review-status${statusCapsule ? ' order-review-status--capsule' : ''}`}>
    {showStatus && (statusCapsule
      ? <span className="order-status-capsule" data-status={order.status} role="status" data-testid="status-order-capsule">{label}</span>
      : <p role="status">{label}</p>)}
    {order.status === 'Cancelled' && <p>Cancelled by {order.cancellation?.actorId || 'Unavailable actor'}
      {order.cancellation?.at && <> · {timestamp(order.cancellation.at)}</>}
      {order.cancellation?.disposition && <> · {order.cancellation.disposition === 'restore' ? 'Restore inventory' : 'Add to Finished Floor'}</>}
      . Retained history only; cannot be edited or reopened.</p>}
    {order.cancellation?.inventoryChanged === false && <p>Cancellation had no inventory effect.</p>}
    {showPendingPricing && !compact && !statusCapsule && order.pricingState === 'Pending pricing' && <p>Pending pricing · amount not recorded. Not a payment or approval.</p>}
    {order.status === 'Rejected' && <div>
      <strong>Rejection reason</strong>
      <p className="order-review-reason">{order.rejection?.reason || 'Reason unavailable for this historical rejection.'}</p>
      {!compact && <p>{order.freeKit ? 'This Free kit remains locked. Its allowance is not refunded; correction and resubmission are unavailable.' : 'Saving corrections keeps this order Rejected. Only an explicit Resubmit for review sends it back to Admin.'}</p>}
    </div>}
    {showReviewHistory && history.length > 0 && <details><summary>Review history</summary>
      <ol>{history.map((entry, index) => {
        const eventAt = entry.at || entry.approvedAt || entry.rejectedAt;
        const actor = entry.actor || entry.approvedBy || entry.rejectedBy;
        return <li key={index}>
        {entry.decision === 'approve' ? 'Approved' : entry.decision === 'resubmit' ? 'Resubmitted for review' : 'Rejected'}
        {eventAt ? ` · ${includeReviewActors ? timestamp(eventAt) : eventAt}` : ' · Date unavailable'}
        {includeReviewActors && actor && ` · ${actor}`}
        {(entry.reason || entry.decision === 'reject') && <p className="order-review-reason">{entry.reason || 'Reason unavailable for this historical rejection.'}</p>}
      </li>;
      })}</ol>
    </details>}
  </div>;
}
