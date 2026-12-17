import { useEffect, useRef } from 'react';
import { History, X } from 'lucide-react';
import '../../poActivityDrawer.css';

export default function PurchaseReceivedActivityDrawer({
  number,
  events,
  eventTotal,
  formatStamp,
  onOpenListing,
  onClose,
}) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  function closeOnBackdrop(event) {
    if (event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom
    ) {
      onClose();
    }
  }

  return <dialog
    ref={dialogRef}
    id="pr-receipt-activity"
    className="po-activity-drawer"
    aria-labelledby="pr-activity-heading"
    aria-describedby="pr-activity-description"
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={closeOnBackdrop}
    data-testid="drawer-pr-activity"
  >
    <header className="po-activity-drawer__header">
      <div>
        <p className="po-activity-drawer__number">{number}</p>
        <h2 id="pr-activity-heading">Receipt activity</h2>
      </div>
      <button
        type="button"
        className="po-action po-activity-drawer__close"
        onClick={onClose}
        autoFocus
        aria-label="Close receipt activity"
        title="Close receipt activity"
        data-testid="button-close-pr-activity"
      >
        <X size={20} aria-hidden="true" />
      </button>
    </header>
    <div className="po-activity-drawer__body">
      <p id="pr-activity-description" className="po-activity-drawer__description">
        Latest {events.length} of {eventTotal} changes.{' '}
        <button type="button" className="po-link" onClick={onOpenListing}>
          Open the paged server Activity listing
        </button>
      </p>
      <p className="po-activity-drawer__count">
        {eventTotal} {eventTotal === 1 ? 'event' : 'events'} · Latest first
      </p>
      {events.length ? <div className="po-activity">
        {events.map((event) => <article className="po-event" key={event.id}>
          <div className="po-event__mark"><History size={14} aria-hidden="true" /></div>
          <div>
            <strong className="po-activity-drawer__action">{event.action}</strong>
            <p>{event.summary}</p>
            <p className="po-event__attribution">
              <strong>{event.actor}</strong> · authenticated saving actor · <time dateTime={event.at}>{formatStamp(event.at)}</time>
            </p>
          </div>
        </article>)}
      </div> : <div className="admin-empty">
        <strong>No activity recorded</strong>
        <p>Changes to this receipt will appear here.</p>
      </div>}
    </div>
  </dialog>;
}
