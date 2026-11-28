import { useId } from 'react';
import './actionStrip.css';

/** Ordinary Tab navigation; scrolling stays inside this named action region. */
export default function ActionStrip({ label, children }) {
  const hint = useId();
  const revealControl = (event) => {
    const region = event.currentTarget;
    if (event.target === region) return;
    const bounds = region.getBoundingClientRect();
    const control = event.target.getBoundingClientRect();
    const padding = 8;
    if (control.left < bounds.left + padding) region.scrollLeft -= bounds.left + padding - control.left;
    else if (control.right > bounds.right - padding) region.scrollLeft += control.right - bounds.right + padding;
  };
  return <div className="mrw-action-strip">
    <div className="mrw-action-strip__scroll" role="region" aria-label={label} aria-describedby={hint}
      tabIndex={0} onFocusCapture={revealControl}>
      <div className="mrw-action-strip__row">{children}</div>
    </div>
    <p id={hint} className="mrw-action-strip__hint">Scroll horizontally if needed to reach all actions. Use Tab to move between controls.</p>
  </div>;
}
