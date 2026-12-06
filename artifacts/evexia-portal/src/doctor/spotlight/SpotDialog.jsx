import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { enterModal, isTopModal } from '../../components/modalLayers.js';

/** Focus-trapped dialog reusing the Settings preview modal language. */
export default function SpotDialog({ title, description, onClose, wide = false, busy = false, testId, children, footer }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  useEffect(() => {
    const node = ref.current;
    const leave = enterModal(node);
    const opener = document.activeElement;
    (node.querySelector('[data-autofocus]') || node.querySelector('button'))?.focus();
    const key = (e) => {
      if (!isTopModal(node)) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!busyRef.current) closeRef.current(); return; }
      if (e.key !== 'Tab') return;
      const items = [...node.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]')];
      if (!items.length) return;
      const first = items[0], last = items.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (!node.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); leave(); requestAnimationFrame(() => opener?.focus?.()); };
  }, []);
  return <div className="sty-modal" onPointerDown={(e) => { if (e.target === e.currentTarget && isTopModal(ref.current) && !busyRef.current) onClose(); }}>
    <div ref={ref} className={`sty-modal__panel spd${wide ? ' spd--wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="spd-title" data-testid={testId}>
      <div className="sty-modal__head">
        <div><h2 id="spd-title">{title}</h2>{description && <p>{description}</p>}</div>
        <button type="button" className="sty-icon-btn" onClick={onClose} disabled={busy} aria-label="Close" data-testid="button-close-dialog"><X size={18} aria-hidden="true" /></button>
      </div>
      <div className="sty-modal__body spd__body">{children}</div>
      {footer && <div className="spd__foot">{footer}</div>}
    </div>
  </div>;
}
