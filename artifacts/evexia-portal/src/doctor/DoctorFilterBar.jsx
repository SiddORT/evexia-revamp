import { useState } from 'react';
import { ChevronDown, ChevronUp, SlidersHorizontal, X } from 'lucide-react';

export default function DoctorFilterBar({
  id = 'dr-filters',
  title = 'Filters',
  activeCount = 0,
  onClear,
  clearLabel = 'Clear',
  clearTestId,
  right = null,
  className = '',
  defaultOpen = false,
  children,
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = `${id}-panel`;

  return (
    <div className={`drf-bar${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}>
      <div className="drf-bar__head">
        <div className="drf-bar__left">
          <button
            type="button"
            className="admin-button admin-button--secondary drf-bar__toggle"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
            data-testid={`button-toggle-${id}`}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span>{title}</span>
            {activeCount > 0 && (
              <span className="drf-bar__badge" aria-label={`${activeCount} active`}>
                {activeCount}
              </span>
            )}
            {open ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
          </button>
          {activeCount > 0 && onClear && (
            <button
              type="button"
              className="admin-button admin-button--secondary drf-bar__clear"
              onClick={onClear}
              data-testid={clearTestId || `button-clear-${id}`}
            >
              <X size={14} aria-hidden="true" /> {clearLabel}
            </button>
          )}
        </div>
        {right && <div className="drf-bar__right">{right}</div>}
      </div>
      <div id={panelId} className="drf-bar__body" hidden={!open}>
        {children}
      </div>
    </div>
  );
}
