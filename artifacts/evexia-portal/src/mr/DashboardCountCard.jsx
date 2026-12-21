import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import { salesMoney } from '../services/serverMRSales.js';
import InfoDisclosure from '../components/admin/InfoDisclosure.jsx';

export const KIND_LABELS = { IT: 'Immunotherapy', Kit: 'Kits & Consumables', SPT: 'SPT', Lupin: 'Lupin' };
export const KIND_ORDER = ['IT', 'Kit', 'SPT', 'Lupin'];
const fmt = (n) => new Intl.NumberFormat('en-IN').format(n);

// Always present all four types, including zero counts, in fixed order.
export function fullBreakdown(byType) {
  // The response validator requires all four rows. Never fabricate a missing
  // row as zero if the reporting contract is violated.
  return KIND_ORDER.map((kind) => byType.find((r) => r.kind === kind));
}

/** Order-count card with a viewport-safe four-type disclosure (hover, focus, tap). */
export default function DashboardCountCard({ icon: Icon, label, total, byType, tone = 'status', scope, testId, active = true }) {
  const id = useId();
  const card = useRef(null);
  const panel = useRef(null);
  const timer = useRef(null);
  const pinned = useRef(false);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(null);
  const host = card.current?.closest('.admin-shell') || (typeof document !== 'undefined' ? document.body : null);
  const rows = fullBreakdown(byType);
  const cancel = () => window.clearTimeout(timer.current);
  const dismiss = () => { cancel(); pinned.current = false; setOpen(false); };
  useEffect(() => { if (!active) { window.clearTimeout(timer.current); pinned.current = false; setOpen(false); } }, [active]);
  const leave = () => {
    cancel();
    timer.current = window.setTimeout(() => {
      if (!pinned.current && !card.current?.contains(document.activeElement)) setOpen(false);
    }, 180);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open || !active) return undefined;
    const outside = (e) => { if (!card.current?.contains(e.target) && !panel.current?.contains(e.target)) dismiss(); };
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); dismiss(); } };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true); };
  }, [open, active]);
  useLayoutEffect(() => {
    if (!open || !active) { setPosition(null); return undefined; }
    const update = () => {
      if (!card.current || !panel.current) return;
      const a = card.current.getBoundingClientRect();
      const vv = window.visualViewport;
      const left = (vv?.offsetLeft || 0) + 8, top = (vv?.offsetTop || 0) + 8;
      const navigation = card.current.closest('.mrw')?.querySelector('.mrw-nav');
      const navTop = navigation && getComputedStyle(navigation).position === 'fixed'
        ? navigation.getBoundingClientRect().top : Infinity;
      const right = left + (vv?.width || window.innerWidth) - 16;
      const bottom = Math.min(top + (vv?.height || window.innerHeight) - 16, navTop - 8);
      if (a.bottom < top || a.top > bottom) { dismiss(); return; }
      const b = panel.current.getBoundingClientRect();
      const below = bottom - a.bottom - 6, above = a.top - top - 6;
      const y = below >= b.height || below >= above ? a.bottom + 6 : a.top - b.height - 6;
      setPosition({ left: Math.max(left, Math.min(a.left, right - b.width)), top: Math.max(top, Math.min(y, bottom - b.height)),
        maxWidth: right - left, maxHeight: bottom - top });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(panel.current); ro.observe(card.current);
    window.addEventListener('resize', update); window.addEventListener('scroll', update, true);
    window.visualViewport?.addEventListener('resize', update); window.visualViewport?.addEventListener('scroll', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true);
      window.visualViewport?.removeEventListener('resize', update); window.visualViewport?.removeEventListener('scroll', update);
    };
  }, [open, byType, active]);

  return <div ref={card} className={`mrd-card mrd-card--${tone}`} data-testid={testId}
    onPointerEnter={(e) => { if (e.pointerType !== 'touch') { cancel(); setOpen(true); } }}
    onPointerLeave={leave}
    onFocus={() => { cancel(); setOpen(true); }}
    onBlur={() => { pinned.current = false; leave(); }}>
    <span className="mrd-card__icon" aria-hidden="true"><Icon size={17} /></span>
    <div className="mrd-card__body">
      <strong data-testid={testId ? `${testId}-value` : undefined}>{fmt(total)}</strong>
      <span>{label}</span>
    </div>
    <button type="button" className="mrd-card__info" aria-label={`${label}: ${fmt(total)} orders, breakdown by order type`}
      aria-expanded={open && active} aria-controls={open && active ? id : undefined} aria-describedby={open && active ? id : undefined}
      data-testid={testId ? `button-${testId}-breakdown` : undefined}
      onClick={() => { if (pinned.current) dismiss(); else { cancel(); pinned.current = true; setOpen(true); } }}>
      <Info size={15} aria-hidden="true" />
    </button>
    {open && active && host && createPortal(<div ref={panel} id={id} role="tooltip" className="mrd-breakdown"
      style={{ left: position?.left ?? 8, top: position?.top ?? 8, maxWidth: position?.maxWidth,
        maxHeight: position?.maxHeight, visibility: position ? 'visible' : 'hidden' }}
      onPointerEnter={cancel} onPointerLeave={leave}>
      <strong>{label} · {fmt(total)}</strong>
      <p>{scope}</p>
      <dl>{rows.map((r) => <div key={r.kind}><dt>{KIND_LABELS[r.kind]}</dt><dd>{fmt(r.count)} <span>({total === 0 ? '0.00' : r.percentage}%)</span></dd></div>)}</dl>
      <small>Share of this card’s total · Esc or tap outside to dismiss</small>
    </div>, host)}
  </div>;
}

/** Shared card displaying only the explicitly configured type contributions. */
export function FinancialCard({ icon: Icon, label, metric, contributions, field, onRetry, testId }) {
  const id = useId();
  return <article className="mrd-card mrd-card--financial" data-testid={testId} aria-labelledby={id}>
    <span className="mrd-card__icon" aria-hidden="true"><Icon size={17} /></span>
    <div className="mrd-card__body">
      <h3 id={id}>{label}</h3>
      <strong data-testid={`${testId}-value`}>{metric.complete ? salesMoney(metric.amount) : 'Unavailable'}</strong>
      {!metric.complete && <><small>Incomplete saved evidence · No estimate</small>
        <button type="button" className="mrd-link" onClick={onRetry} aria-label={`Retry ${label}`}>Retry</button></>}
    </div>
    <InfoDisclosure id={`${id}-scope`} title={label}
      text={`All four order types are configured. Total Sales uses IT's saved taxable amount, KIT Business Parking, Lupin's saved final total, and SPT verified payments. Active credits reduce sales once; Returned and free Kits do not sell. Due includes IT/KIT/SPT only, including returned payable obligations. IT sales require an Admin-confirmed saved financial breakdown; incomplete legacy evidence is unavailable, not zero. ${contributions.map((row) => `${KIND_LABELS[row.kind]}: ${row.totals[field].complete ? salesMoney(row.totals[field].amount) : 'Unavailable'}`).join('; ')}.`}
      testId={`button-${testId}-info`} />
  </article>;
}

export function DirectoryCard({ icon: Icon, label, value, note, testId }) {
  return <div className="mrd-card mrd-card--directory" data-testid={testId}>
    <span className="mrd-card__icon" aria-hidden="true"><Icon size={17} /></span>
    <div className="mrd-card__body"><strong>{fmt(value)}</strong><span>{label}</span>{note && <small>{note}</small>}</div>
  </div>;
}
