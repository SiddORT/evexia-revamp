import { useEffect, useRef, useState } from 'react';
import { useResourceActions } from '../../auth/useMasterActions.js';
import ComboProvenance from './ComboProvenance.jsx';
import { Lock, Pencil, X } from 'lucide-react';
import { containDialogTab } from './dialogKeyboard.js';
import { concentrationLabel, getMovement, isDilutedLot, isReserveLine } from '../../services/serverInventory.js';
import { useAdminDateFormatters } from './adminPreferences.js';
import '../../poActivityDrawer.css';
import '../../inventoryServer.css';

function cleanOriginLabel(lot) {
  if (isReserveLine(lot)) return 'In-house reserve';
  if (isDilutedLot(lot)) return 'In-house dilution';
  if (lot.source === 'adjustment') return 'Manual adjustment';
  if (lot.source === 'opening') return 'Opening stock';
  return lot.receiptNumber || (lot.itemKind === 'combo' ? 'Assembled combo' : 'Receipt unavailable');
}

export default function MovementDrawer({ id, onClose, onEdit, returnFocusTo }) {
  const can = useResourceActions('stock_movement');
  const { date, timestamp } = useAdminDateFormatters();
  const dialogRef = useRef(null);
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = returnFocusTo || document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      dialog.close(); document.body.style.overflow = previousOverflow;
      const target = previousFocus?.isConnected ? previousFocus : previousFocus?.id ? document.getElementById(previousFocus.id) : null;
      target?.focus();
    };
  }, [returnFocusTo]);
  useEffect(() => {
    const c = new AbortController();
    setState({ data: null, loading: true, error: '' });
    getMovement(id, c.signal).then((data) => setState({ data, loading: false, error: '' }))
      .catch((e) => { if (!c.signal.aborted) setState({ data: null, loading: false, error: e.message || 'Movement could not be loaded.' }); });
    return () => c.abort();
  }, [id, tick]);
  function closeOnBackdrop(event) {
    if (event.target !== event.currentTarget) return;
    const b = event.currentTarget.getBoundingClientRect();
    if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) onClose();
  }
  const m = state.data;
  const place = (p) => [p.address, p.city, p.state, p.pincode, p.countryCode].filter(Boolean).join(', ');
  return <dialog ref={dialogRef} className="po-activity-drawer movement-drawer" aria-labelledby="move-drawer-heading"
    onKeyDown={containDialogTab} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={closeOnBackdrop} data-testid="drawer-move-detail">
    <header className="po-activity-drawer__header md-header">
      <div className="md-header__title">
        <p className="po-activity-drawer__number">{m ? `${m.source?.name || 'Unallocated'} → ${m.destination.name}` : 'Stock movement'}</p>
        <h2 id="move-drawer-heading">Movement details</h2>
      </div>
      <div className="md-header__actions">
        {can.edit && m && m.editable && onEdit && (
          <button type="button" className="admin-button admin-button--secondary md-edit-btn" onClick={() => onEdit(m.id)} data-testid="button-edit-move-drawer">
            <Pencil size={14} aria-hidden="true" /> Edit
          </button>
        )}
        <button type="button" className="po-action po-activity-drawer__close" onClick={onClose} autoFocus aria-label="Close movement details" title="Close movement details" data-testid="button-close-move-detail">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    </header>
    <div className="po-activity-drawer__body md-body" tabIndex={0} role="region" aria-label="Movement detail content">
      {state.loading && <div role="status" className="admin-empty"><strong>Loading movement…</strong></div>}
      {state.error && <div className="admin-feedback admin-feedback--error inv-banner" role="alert"><p>{state.error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setTick((t) => t + 1)}>Retry</button></div>}
      {m && <>
        {can.edit && !m.editable && (
          <div className="md-locked-notice" role="status" data-testid="text-move-edit-locked">
            <Lock size={14} aria-hidden="true" />
            <span>{m.editBlockedReason || 'This movement cannot be edited because its transferred stock has already been used.'}</span>
          </div>
        )}
        <section className="md-summary" aria-label="Movement summary">
          <dl className="md-locations">
            <div>
              <dt>Source</dt>
              <dd>{m.source?.name || 'Unallocated'}{m.source && place(m.source) ? <span className="md-sub">{place(m.source)}</span> : null}</dd>
            </div>
            <div>
              <dt>Destination</dt>
              <dd>{m.destination.name}{place(m.destination) ? <span className="md-sub">{place(m.destination)}</span> : null}</dd>
            </div>
          </dl>
          <dl className="md-meta">
            <div><dt>Movement date</dt><dd>{date(m.date)}</dd></div>
            <div><dt>Delivered by</dt><dd>{m.deliveredBy}<span className="md-tag">{m.deliveryMode === 'staff' ? 'Staff' : 'Other'}</span></dd></div>
            <div><dt>Recorded by</dt><dd>{m.actor}</dd></div>
            <div><dt>Created</dt><dd>{timestamp(m.createdAt)}</dd></div>
            {m.updatedAt && (
              <div className="md-meta__wide"><dt>Last edited</dt><dd>{timestamp(m.updatedAt)}{m.updatedBy ? ` · ${m.updatedBy}` : ''}</dd></div>
            )}
          </dl>
        </section>

        <section className="md-section">
          <h3>Items ({m.lines.length})</h3>
          <div className="md-items">
            {m.lines.map((l) => {
              const diluted = Boolean(l.dilutionFactor);
              const origin = cleanOriginLabel(l);
              return <article className="md-item" key={l.lotId}>
                <header className="md-item__head">
                  <div className="md-item__title-row">
                    <h4>{l.productName}</h4>
                    {l.itemKind === 'combo' && <span className="md-pill">Assembled combo</span>}
                  </div>
                  {l.itemKind !== 'combo' && l.categoryName && (
                    <span className="stock-sub" data-testid={`text-move-line-category-${l.lotId}`}>
                      {l.categoryName}
                    </span>
                  )}
                  <div className="md-item__sub-row">
                    <span className="md-item__batch">{l.batchNo ? `Batch ${l.batchNo}` : l.source === 'opening' ? 'Opening stock' : 'Batch unavailable'}</span>
                    {l.source !== 'opening' && <span className="md-pill md-pill--soft">{origin}</span>}
                  </div>
                </header>

                <div className="md-item__metrics">
                  <div className="md-metric">
                    <span className="md-metric__label">{diluted ? 'Input / Output' : 'Quantity'}</span>
                    <strong className="md-metric__val">
                      {l.quantity} {l.unit}
                      {diluted ? ` → ${l.resultingQuantity ?? '—'} ml` : ''}
                    </strong>
                    {diluted ? <span className="md-metric__sub">{l.dilutionFactor}-fold dilution</span>
                      : l.sourceKind === 'reserve' ? <span className="md-metric__sub">Reserve only</span> : null}
                  </div>
                  <div className="md-metric">
                    <span className="md-metric__label">Source balance</span>
                    <strong className="md-metric__val">{l.sourceBefore ?? '—'} → {l.sourceAfter ?? '—'}</strong>
                  </div>
                  <div className="md-metric">
                    <span className="md-metric__label">Destination balance</span>
                    <strong className="md-metric__val">{l.destinationBefore ?? '—'} → {l.destinationAfter ?? '—'}</strong>
                  </div>
                </div>

                <dl className="md-item__facts">
                  {l.source === 'opening' ? <>
                    <div><dt>Opening location</dt><dd>{l.openingLocation?.name || 'Unallocated'}</dd></div>
                    {l.unitRate != null && <div><dt>Opening rate</dt><dd>{l.unitRate}</dd></div>}
                    {l.openingValue != null && <div><dt>Opening value</dt><dd>{l.openingValue}</dd></div>}
                    <div><dt>Expiry</dt><dd>{l.expiryDate ? date(l.expiryDate) : 'Not recorded'}</dd></div>
                  </> : (
                    <div><dt>Expiry</dt><dd>{l.expiryDate ? date(l.expiryDate) : 'Unavailable'}</dd></div>
                  )}
                  {l.itemKind !== 'combo' && <>
                    <div><dt>Concentration</dt><dd>{concentrationLabel(l.concentration)}</dd></div>
                    {diluted && <>
                      <div><dt>Resulting concentration</dt><dd>{concentrationLabel(l.resultingConcentration)}</dd></div>
                      <div><dt>Resulting expiry</dt><dd>{l.resultingExpiryDate ? date(l.resultingExpiryDate) : 'Unavailable'}</dd></div>
                    </>}
                  </>}
                </dl>

                {l.itemKind === 'combo' && l.source !== 'opening' && <div className="md-item__combo"><ComboProvenance item={l} /></div>}
              </article>;
            })}
          </div>
        </section>

        {can.activity && <section className="md-section">
          <h3>Activity</h3>
          {m.activity?.length ? (
            <div className="md-activity">
              {m.activity.map((a, i) => (
                <div className="md-activity__row" key={`${a.at}-${i}`}>
                  <strong className="po-activity-drawer__action">{a.action}</strong>
                  <span>{timestamp(a.at)} · {a.actor}</span>
                </div>
              ))}
            </div>
          ) : <p className="md-empty-note">No activity recorded.</p>}
        </section>}
      </>}
    </div>
  </dialog>;
}
