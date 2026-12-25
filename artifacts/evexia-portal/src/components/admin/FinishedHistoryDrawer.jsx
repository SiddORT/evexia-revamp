import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { containDialogTab } from './dialogKeyboard.js';
import { useAdminDateFormatters } from './adminPreferences.js';
import { getFinished } from '../../services/serverInventory.js';
import { displayQuantity } from '../../services/quantities.js';
import { daysLeftText, moneyText, STATE_LABELS } from '../../services/finishedFloorText.js';
import '../../poActivityDrawer.css';

/** `revision` changes when the list refreshes, so an open drawer stays current. */
export default function FinishedHistoryDrawer({ bottle, revision, onClose }) {
  const { date, timestamp } = useAdminDateFormatters();
  const dialogRef = useRef(null);
  const [state, setState] = useState({});
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      dialog.close(); document.body.style.overflow = previousOverflow;
      const target = previousFocus?.isConnected ? previousFocus : previousFocus?.id ? document.getElementById(previousFocus.id) : null;
      target?.focus();
    };
  }, []);
  useEffect(() => {
    const c = new AbortController();
    getFinished(bottle.id, c.signal).then((data) => { if (!c.signal.aborted) setState({ data }); })
      .catch((e) => { if (!c.signal.aborted) setState({ error: e.message || 'Try again.' }); });
    return () => c.abort();
  }, [bottle.id, revision, tick]);
  function closeOnBackdrop(event) {
    if (event.target !== event.currentTarget) return;
    const b = event.currentTarget.getBoundingClientRect();
    if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) onClose();
  }
  const d = state.data;
  return <dialog ref={dialogRef} className="po-activity-drawer finished-drawer" aria-labelledby="finished-drawer-heading"
    onKeyDown={containDialogTab} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={closeOnBackdrop} data-testid="drawer-finished-history">
    <header className="po-activity-drawer__header">
      <div>
        <p className="po-activity-drawer__number">Bottle {bottle.bottleNumber} · Order {bottle.orderNumber}</p>
        <h2 id="finished-drawer-heading">Bottle history</h2>
      </div>
      <button type="button" className="admin-button admin-button--secondary finished-drawer__close" onClick={onClose} autoFocus aria-label="Close bottle history" title="Close"><X size={18} aria-hidden="true" /></button>
    </header>
    <div className="po-activity-drawer__body finished-drawer__body" tabIndex={0} role="region" aria-label="Bottle history details">
      {!d && !state.error && <p role="status">Loading history…</p>}
      {state.error && <div className="admin-feedback admin-feedback--error" role="alert"><p>{state.error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => { setState({}); setTick((t) => t + 1); }}>Try again</button></div>}
      {d && <>
        <dl className="finished-drawer__facts finished-drawer__summary">
          <div><dt>MRP</dt><dd>{moneyText(d.mrp)}</dd></div>
          <div><dt>Actual cost</dt><dd>{moneyText(d.actualCost)}</dd></div>
          <div><dt>Expiry</dt><dd>{date(d.expiryDate)} · {daysLeftText(d.daysLeft)}</dd></div>
          <div><dt>State</dt><dd>{STATE_LABELS[d.state]}</dd></div>
        </dl>
        <section>
          <h3>Ingredients used</h3>
          {d.ingredients.length ? d.ingredients.map((item, i) => <article key={i} className="finished-drawer__item">
            <h4>{item.name || 'Name not recorded'}</h4>
            <dl className="finished-drawer__facts">
              <div><dt>Quantity</dt><dd>{item.quantityMl ? `${displayQuantity(item.quantityMl)} ml` : 'Not recorded'}</dd></div>
              <div><dt>Batch number</dt><dd>{item.batchNo || 'Not recorded'}</dd></div>
              <div><dt>Expiry</dt><dd>{item.expiryDate ? date(item.expiryDate) : 'Not recorded'}</dd></div>
              <div><dt>Location</dt><dd>{item.locationName || 'Not recorded'}</dd></div>
            </dl>
          </article>) : <p>Not recorded</p>}
        </section>
        <section>
          <h3>What happened</h3>
          {d.timeline.length ? <ol className="finished-drawer__timeline">{d.timeline.map((event, i) => <li key={i}><time dateTime={event.at}>{timestamp(event.at)}</time><span>{event.text}</span></li>)}</ol> : <p>Not recorded</p>}
        </section>
        <p className="finished-drawer__note">A matching bottle is not a medical or sterility approval.</p>
      </>}
    </div>
  </dialog>;
}
