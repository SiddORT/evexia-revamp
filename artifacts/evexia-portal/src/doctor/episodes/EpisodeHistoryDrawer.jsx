import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { containDialogTab } from '../../components/admin/dialogKeyboard.js';
import { History } from './Episodes.jsx';
import '../../poActivityDrawer.css';

export default function EpisodeHistoryDrawer({ patient, onClose, returnFocusTo }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = returnFocusTo || document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [returnFocusTo]);

  function closeOnBackdrop(event) {
    if (event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right
      || event.clientY < bounds.top || event.clientY > bounds.bottom) {
      onClose();
    }
  }

  return <dialog
    ref={dialogRef}
    className="po-activity-drawer epi-history-drawer"
    aria-labelledby="epi-saved-history"
    aria-describedby="epi-history-drawer-description"
    onKeyDown={containDialogTab}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={closeOnBackdrop}
    data-testid="drawer-episode-history"
  >
    <header className="po-activity-drawer__header epi-history-drawer__header">
      <div className="epi-history-drawer__title">
        {patient.code && <p className="po-activity-drawer__number">{patient.code}</p>}
        <h2 id="epi-saved-history">History · {patient.name}</h2>
      </div>
      <button
        type="button"
        className="admin-button admin-button--secondary po-activity-drawer__close epi-history-drawer__close"
        onClick={onClose}
        autoFocus
        aria-label="Close history"
        title="Close history"
        data-testid="button-close-episode-history"
      >
        <X size={18} aria-hidden="true" />
      </button>
    </header>
    <div
      className="po-activity-drawer__body epi-history-drawer__body"
      tabIndex={0}
      role="region"
      aria-label={`Episode history for ${patient.name}`}
    >
      <p id="epi-history-drawer-description" className="po-activity-drawer__description">
        Saved episodes for this Patient. Oldest saved first.
      </p>
      <History key={patient.id} patient={patient} revision={0} />
    </div>
  </dialog>;
}
