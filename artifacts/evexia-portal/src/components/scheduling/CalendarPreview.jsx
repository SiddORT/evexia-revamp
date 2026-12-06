import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import SavedScheduleDetails from './SavedScheduleDetails.jsx';

export function useCalendarPreview({ enabled, scope, records }) {
  const id = useId();
  const [preview, setPreview] = useState(null);
  const panel = useRef(null);
  const timer = useRef(null);
  const cancelClose = useCallback(() => clearTimeout(timer.current), []);
  const dismiss = useCallback(() => {
    cancelClose();
    setPreview(null);
  }, [cancelClose]);
  // Scope includes the verified identity, date, view and booking-dialog state.
  // Render gating also hides old content before this cleanup effect runs.
  useEffect(() => { dismiss(); }, [scope, records, dismiss]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const active = enabled && preview?.scope === scope && preview?.records === records ? preview : null;

  const leave = useCallback(() => {
    cancelClose();
    // Allow the pointer to cross the small gap between trigger and preview.
    timer.current = setTimeout(() => {
      setPreview((p) => {
        if (p?.anchor.matches(':hover') || panel.current?.matches(':hover')
          || p?.anchor.contains(document.activeElement) || panel.current?.contains(document.activeElement)) return p;
        return null;
      });
    }, 180);
  }, [cancelClose]);

  useEffect(() => {
    if (!active) return;
    function escape(e) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      // Restore focus only if the preview itself held it, without reopening it.
      if (panel.current?.contains(document.activeElement)) active.anchor.focus();
      dismiss();
    }
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [active, dismiss]);

  function trigger(key, items) {
    if (!enabled || !items.length) return {};
    function open(e) {
      cancelClose();
      const anchor = e.currentTarget;
      setPreview((p) => p?.anchor === anchor && p.scope === scope && p.records === records
        ? p : { key, anchor, items, scope, records });
    }
    return {
      'aria-describedby': active?.key === key ? id : undefined,
      onPointerEnter: (e) => { if (e.pointerType !== 'touch') open(e); },
      onPointerLeave: leave,
      onFocus: open,
      onBlur: leave,
      onKeyDown: (e) => {
        if (e.key === 'F2' && active?.key === key) {
          e.preventDefault();
          panel.current?.focus();
        }
      },
    };
  }

  return { trigger, dismiss, panelProps: { id, active, panel, cancelClose, leave } };
}

export default function CalendarPreview({ id, active, panel, cancelClose, leave, verified, partial }) {
  useLayoutEffect(() => {
    const el = panel.current;
    if (!active || !el) return;
    // A top-layer popover escapes calendar/card overflow while inheriting the
    // portal's theme. It never takes focus automatically or contains actions.
    el.showPopover();
    function place() {
      const viewport = window.visualViewport;
      const x = viewport?.offsetLeft || 0, y = viewport?.offsetTop || 0;
      const width = viewport?.width || document.documentElement.clientWidth;
      const height = viewport?.height || window.innerHeight;
      const rect = active.anchor.getBoundingClientRect();
      const below = y + height - rect.bottom - 16;
      const above = rect.top - y - 16;
      const down = below >= Math.min(320, height / 2) || below >= above;
      el.style.width = `${Math.max(0, Math.min(420, width - 16))}px`;
      el.style.maxHeight = `${Math.max(0, Math.min(height - 16, down ? below : above))}px`;
      const size = el.getBoundingClientRect();
      el.style.left = `${Math.max(x + 8, Math.min(rect.left, x + width - size.width - 8))}px`;
      el.style.top = `${Math.max(y + 8, Math.min(down ? rect.bottom + 8 : rect.top - size.height - 8, y + height - size.height - 8))}px`;
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
      el.hidePopover();
    };
  }, [active, panel]);

  if (!active) return null;
  return <div id={id} ref={panel} popover="manual" role="region" aria-label="Saved schedule preview"
    tabIndex={0} className="sch-preview" data-testid="card-calendar-preview"
    onPointerEnter={cancelClose} onPointerLeave={leave} onFocus={cancelClose} onBlur={leave}>
    <h3>Saved schedules · {active.items.length} loaded</h3>
    {!verified && <p className="sch-note">Previous schedules — not currently verified. Details and status may be out of date.</p>}
    {partial && <p className="sch-note">Partial month: only loaded appointments are shown. More schedules may exist.</p>}
    <p className="sch-meta">Read-only preview. Press F2 to scroll with the keyboard; Escape to dismiss. Select a card for full details.</p>
    <ol>{active.items.map((record, index) => <li key={record.id} data-testid={`preview-appointment-${record.id}`}>
      <h4>Appointment {index + 1}</h4>
      <SavedScheduleDetails record={record} />
    </li>)}</ol>
  </div>;
}
