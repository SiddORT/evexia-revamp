import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { displayQuantity } from '../../services/quantities.js';
import '../../poActivityDrawer.css';

const groupLabel = (size) => ['', 'Single — 1 allergen', 'Double — 2 allergens', 'Triple — 3 allergens'][size];
const rankLabel = (rank) => ['', '1st allergen', '2nd allergen', '3rd allergen'][rank];
const savedQuantity = (value) => value === '' || value == null ? 'Not recorded' : displayQuantity(value);

export default function ExtractComparisonDrawer({ items, categories, onClose }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  function closeOnBackdrop(event) {
    if (event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className="po-activity-drawer imm-extract-drawer"
      aria-labelledby="imm-extract-compare-heading"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={closeOnBackdrop}
      data-testid="drawer-imm-extract-compare"
    >
      <header className="po-activity-drawer__header">
        <div>
          <p className="po-activity-drawer__number">
            {items.length} {items.length === 1 ? 'combination' : 'combinations'}
          </p>
          <h2 id="imm-extract-compare-heading">Saved values</h2>
        </div>
        <button
          type="button"
          className="admin-button admin-button--secondary po-activity-drawer__close"
          onClick={onClose}
          autoFocus
          aria-label="Close saved values comparison"
          title="Close"
          data-testid="button-close-imm-extract-compare"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="po-activity-drawer__body" tabIndex={0} role="region" aria-label="Saved values by combination">
        <div className="imm-extract-drawer__list">
          {items.map((item) => {
            const category = categories.find((entry) => entry.id === item.categoryId);
            const name = category?.name || item.categoryId;
            return (
              <article key={`${item.categoryId}/${item.dosage}`} className="imm-extract-drawer__item">
                <header className="imm-extract-drawer__item-head">
                  <strong>
                    {name}{category?.status === 'inactive' ? ' (inactive)' : ''} · {item.dosage}
                  </strong>
                  <span className="imm-extract-drawer__version">
                    {item.version === 0 ? 'Not configured' : `v${item.version}`}
                  </span>
                </header>
                <dl className="imm-extract-drawer__rows">
                  {item.rows.map((row, index) => (
                    <div key={index} className="imm-extract-drawer__row">
                      <dt>{groupLabel(row.compositionSize)}, {rankLabel(row.rank)}</dt>
                      <dd>
                        Extract {savedQuantity(row.extract ?? '')} · Dilution {savedQuantity(row.dilution ?? '')}
                      </dd>
                    </div>
                  ))}
                </dl>
                {item.legacyRows && (
                  <p className="imm-extract-drawer__legacy">
                    Legacy category-only evidence retained (v{item.legacyVersion}); not applied to this dosage.
                  </p>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </dialog>
  );
}
