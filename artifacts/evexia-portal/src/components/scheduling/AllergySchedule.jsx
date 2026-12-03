import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, List, MapPin, RefreshCw } from 'lucide-react';
import { allergyScheduleRequest, getSession, subscribeSession } from '../../auth/adminSession.js';
import {
  WEEKDAYS, addDays, addMonths, isElapsed, istDayKey, istTime, longDate, monthGrid, monthLabel, monthOf, todayIst, validRecord, weekday,
} from './schedulingUtils.js';
import BookingPanel from './BookingPanel.jsx';
import './scheduling.css';

const PAGE = 100;
const STATUS = { pending: 'Pending confirmation', confirmed: 'Confirmed' };
const NO_CONFIRM = { id: null, busy: false, error: '', ambiguous: false, saved: false };
const sortAt = (a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at);

function StatusPill({ status }) {
  return <span className={`sch-pill sch-pill--${status}`} data-testid={`status-${status}`}>{STATUS[status] || status}</span>;
}

function validEnvelope(data, offset) {
  return !!data && Array.isArray(data.items) && data.limit === PAGE && data.offset === offset
    && Number.isSafeInteger(data.total) && data.total >= 0 && data.items.length <= PAGE
    && data.items.length <= Math.max(0, data.total - offset)
    && new Set(data.items.map((r) => r?.id)).size === data.items.length && data.items.every(validRecord);
}

export default function AllergySchedule({ role }) {
  const session = useSyncExternalStore(subscribeSession, getSession, getSession);
  const live = session.status === 'authenticated' && session.user?.identity_kind === role;
  const canConfirm = role === 'mr';
  const [selected, setSelected] = useState(todayIst);
  const month = monthOf(selected);
  const [view, setView] = useState('calendar');
  const [list, setList] = useState({ month: '', items: [], total: 0, loading: true, error: '', more: false, note: '' });
  const [detailId, setDetailId] = useState(null);
  const [pinned, setPinned] = useState(null); // last saved record from a mutation, kept across list reloads
  const [confirmState, setConfirmState] = useState(NO_CONFIRM);
  const [focusDay, setFocusDay] = useState(false);
  const gridRef = useRef(null);
  const ctrl = useRef(null);
  const confirming = useRef(false);
  const listRef = useRef(list);
  listRef.current = list;

  const load = useCallback(async (m, offset) => {
    ctrl.current?.abort();
    const ac = new AbortController(); ctrl.current = ac;
    const prev = listRef.current;
    setList((l) => (offset ? { ...l, loading: true, error: '', more: true }
      : { month: m, items: [], total: 0, loading: true, error: '', more: false, note: '' }));
    try {
      const data = await allergyScheduleRequest('', { params: { month: m, limit: PAGE, offset }, signal: ac.signal });
      if (ac.signal.aborted) return;
      if (!validEnvelope(data, offset)) throw new Error('Schedules returned an invalid response. Retry.');
      if (offset) {
        const seen = new Set(prev.items.map((r) => r.id));
        // Paging over changed data could skip or repeat records; restart instead of merging.
        if (prev.month !== m || data.total !== prev.total || data.items.some((r) => seen.has(r.id))) {
          if (ac.signal.aborted) return;
          setList({ month: m, items: [], total: 0, loading: false, error: 'Schedules changed while loading more. Refresh to reload the month from the start.', more: false, note: 'changed' });
          return;
        }
        setList({ month: m, items: [...prev.items, ...data.items], total: data.total, loading: false, error: '', more: false, note: '' });
      } else {
        setList({ month: m, items: data.items, total: data.total, loading: false, error: '', more: false, note: '' });
      }
    } catch (e) {
      if (ac.signal.aborted) return;
      setList((l) => ({ ...l, loading: false, more: false, error: e?.message || 'Schedules could not be loaded. Retry.' }));
    }
  }, []);

  useEffect(() => { if (live) void load(month, 0); return () => ctrl.current?.abort(); }, [month, live, load]);

  const sorted = useMemo(() => [...list.items].sort(sortAt), [list.items]);
  const byDay = useMemo(() => {
    const map = new Map();
    sorted.forEach((r) => { const k = istDayKey(r.scheduled_at); if (!map.has(k)) map.set(k, []); map.get(k).push(r); });
    return map;
  }, [sorted]);
  const loadedAll = !list.error && !list.loading && list.items.length >= list.total;
  const dayItems = byDay.get(selected) || [];
  const detail = list.items.find((r) => r.id === detailId) || (pinned?.id === detailId ? pinned : null);
  const today = todayIst();

  useEffect(() => {
    if (!focusDay) return;
    gridRef.current?.querySelector(`[data-day="${selected}"]`)?.focus();
    setFocusDay(false);
  }, [focusDay, selected, list.month]);

  function move(to, focus = true) { setSelected(to); setDetailId(null); if (focus) setFocusDay(true); }
  function onGridKey(e) {
    const map = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let to;
    if (e.key in map) to = addDays(selected, map[e.key]);
    else if (e.key === 'Home') to = addDays(selected, -weekday(selected));
    else if (e.key === 'End') to = addDays(selected, 6 - weekday(selected));
    else if (e.key === 'PageUp') to = addMonths(selected, -1);
    else if (e.key === 'PageDown') to = addMonths(selected, 1);
    if (!to) return;
    e.preventDefault(); move(to);
  }
  function refresh() {
    setConfirmState(NO_CONFIRM); setPinned(null); setDetailId(null);
    void load(month, 0);
  }
  function openRecord(r) { setSelected(istDayKey(r.scheduled_at)); setDetailId(r.id); }

  function upsert(rec) {
    setPinned(rec);
    setList((l) => {
      if (monthOf(istDayKey(rec.scheduled_at)) !== l.month) return l;
      const has = l.items.some((r) => r.id === rec.id);
      return { ...l, items: has ? l.items.map((r) => (r.id === rec.id ? rec : r)) : [...l.items, rec], total: has ? l.total : l.total + 1 };
    });
  }

  async function confirmRecord(rec) {
    if (!canConfirm || !live || confirming.current || rec.status !== 'pending' || isElapsed(rec.scheduled_at)) return;
    confirming.current = true;
    setConfirmState({ id: rec.id, busy: true, error: '', ambiguous: false, saved: false });
    try {
      const saved = await allergyScheduleRequest(`/${rec.id}/confirm`, { method: 'POST', body: { expected_version: rec.version } });
      if (!validRecord(saved) || saved.id !== rec.id) throw Object.assign(new Error('Confirmation could not be verified. Refresh to reconcile.'), { ambiguous: true });
      upsert(saved);
      setConfirmState({ id: rec.id, busy: false, error: '', ambiguous: false, saved: true });
    } catch (e) {
      setConfirmState({ id: rec.id, busy: false, error: e?.message || 'Confirmation failed.', ambiguous: !!e?.ambiguous, saved: false });
    } finally { confirming.current = false; }
  }

  const grid = monthGrid(month);
  const weeks = [];
  for (let i = 0; i < grid.length; i += 7) weeks.push(grid.slice(i, i + 7));
  const title = role === 'doctor' ? 'Schedule Allergy Test' : 'Allergy Tests Schedules';
  const firstLoad = list.loading && !list.more;

  const coverage = <>
    <div className="sch-meta" role="status" data-testid="status-month-load">
      {firstLoad ? 'Loading schedules…' : list.error ? null : `${list.items.length} of ${list.total} schedules loaded for ${monthLabel(month)}.`}
    </div>
    {list.error && <div className="sch-error" role="alert"><p>{list.error}</p>
      <button type="button" className="admin-button" onClick={() => (list.note === 'changed' || !list.items.length ? load(month, 0) : load(month, list.items.length))} data-testid="button-retry-load">Retry</button></div>}
    {!list.loading && !list.error && !loadedAll && <div className="sch-more">
      <p>Partial month: {list.total - list.items.length} more schedules are not loaded. Day markers and the list may be incomplete until all are loaded.</p>
      <button type="button" className="admin-button admin-button--secondary" onClick={() => load(month, list.items.length)} data-testid="button-load-more">Load more schedules</button>
    </div>}
    {list.more && <p className="sch-meta" role="status">Loading more…</p>}
  </>;

  return <div className="sch" inert={!live ? true : undefined} aria-busy={!live || undefined} data-testid={`page-allergy-${role}`}>
    <div className="mrw-head">
      <div>
        <h1 tabIndex={-1}>{title}</h1>
        <p>{role === 'doctor' ? 'Book an Allergy Test for one of your active patients with your linked MR. All times are IST.' : 'Allergy Tests booked by your Doctors. All times are IST.'}</p>
      </div>
      <button type="button" className="admin-button admin-button--secondary sch-refresh" onClick={refresh} disabled={!live || list.loading} data-testid="button-refresh">
        <RefreshCw size={15} aria-hidden="true" /> Refresh</button>
    </div>
    {!live && <p className="sch-note" role="status">Session is being verified. Scheduling is paused until it is confirmed.</p>}

    <div className={`sch-layout${role === 'doctor' ? ' sch-layout--book' : ''}`}>
      <section className="mrw-card sch-cal" aria-labelledby="sch-month">
        <div className="sch-cal__bar">
          <h2 id="sch-month" aria-live="polite" data-testid="text-month">{monthLabel(month)}</h2>
          <div className="sch-cal__nav">
            <button type="button" className="sch-icon" aria-label="Previous month" onClick={() => move(addMonths(selected, -1), false)} data-testid="button-prev-month"><ChevronLeft size={18} aria-hidden="true" /></button>
            <button type="button" className="admin-button admin-button--secondary sch-today" onClick={() => move(today, view === 'calendar')} data-testid="button-today">Today</button>
            <button type="button" className="sch-icon" aria-label="Next month" onClick={() => move(addMonths(selected, 1), false)} data-testid="button-next-month"><ChevronRight size={18} aria-hidden="true" /></button>
          </div>
        </div>
        <div className="sch-switch" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'calendar'} onClick={() => setView('calendar')} data-testid="button-view-calendar"><CalendarDays size={15} aria-hidden="true" /> Calendar</button>
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')} data-testid="button-view-list"><List size={15} aria-hidden="true" /> List</button>
        </div>

        {view === 'calendar' ? <>
          <table className="sch-grid" role="grid" aria-labelledby="sch-month" ref={gridRef} onKeyDown={onGridKey}>
            <thead><tr>{WEEKDAYS.map((w) => <th key={w} scope="col" abbr={w}>{w.slice(0, 2)}</th>)}</tr></thead>
            <tbody>{weeks.map((wk) => <tr key={wk[0]}>{wk.map((k) => {
              const recs = byDay.get(k) || [];
              const pend = recs.filter((r) => r.status === 'pending').length;
              return <td key={k} role="gridcell" aria-selected={k === selected}>
                <button type="button" data-day={k} tabIndex={k === selected ? 0 : -1}
                  className={`sch-day${monthOf(k) !== month ? ' is-out' : ''}${k === today ? ' is-today' : ''}${k === selected ? ' is-sel' : ''}`}
                  aria-label={`${longDate(k)}${k === today ? ', today' : ''}${recs.length ? `, ${recs.length} scheduled, ${pend} pending, ${recs.length - pend} confirmed` : ''}`}
                  aria-current={k === today ? 'date' : undefined}
                  onClick={() => move(k, false)} data-testid={`button-day-${k}`}>
                  <span className="sch-day__n">{Number(k.slice(8))}</span>
                  {recs.length > 0 && <span className="sch-day__ev" aria-hidden="true">
                    {recs.slice(0, 2).map((r) => <span key={r.id} className={`sch-ev sch-ev--${r.status}`}><i />{istTime(r.scheduled_at)}</span>)}
                    {recs.length > 2 && <span className="sch-ev sch-ev--more">+{recs.length - 2} more</span>}
                  </span>}
                  {recs.length > 0 && <span className="sch-day__dots" aria-hidden="true">{recs.slice(0, 4).map((r) => <i key={r.id} className={`sch-dot--${r.status}`} />)}</span>}
                </button>
              </td>;
            })}</tr>)}</tbody>
          </table>
          <p className="sch-hint">Arrow keys move by day and week. Page Up and Page Down change month. <span className="sch-legend"><i className="sch-dot--pending" /> Pending <i className="sch-dot--confirmed" /> Confirmed</span></p>
        </> : <div className="sch-month-list" data-testid="list-month">
          {firstLoad ? <ul className="sch-skel" aria-hidden="true"><li /><li /><li /></ul>
            : list.error && sorted.length === 0 ? <p role="status">Saved schedules could not be verified. Retry loading or refresh; this is not an empty-month result.</p>
            : sorted.length === 0 ? <div className="sch-empty"><p><strong>No Allergy Tests loaded for {monthLabel(month)}.</strong></p></div>
              : [...byDay.entries()].map(([k, recs]) => <section key={k} className="sch-group" aria-label={longDate(k)}>
                <h3>{longDate(k)}{k === today ? ' (today)' : ''}</h3>
                <ol className="sch-list">{recs.map((r) => <li key={r.id}>
                  <button type="button" className={`sch-item${detailId === r.id ? ' is-open' : ''}`} aria-pressed={detailId === r.id}
                    onClick={() => openRecord(r)} data-testid={`button-list-appointment-${r.id}`}>
                    <span className="sch-item__time"><Clock size={14} aria-hidden="true" /> {istTime(r.scheduled_at)} <small>IST</small></span>
                    <span className="sch-item__who">{r.patient_name}<small>{role === 'mr' ? r.doctor_name : r.mr_name}</small></span>
                    <StatusPill status={r.status} />
                  </button>
                </li>)}</ol>
              </section>)}
        </div>}
        {coverage}
      </section>

      <section className="mrw-card sch-agenda" aria-labelledby="sch-agenda-h">
        <h2 id="sch-agenda-h"><CalendarDays size={16} aria-hidden="true" /> {longDate(selected)}</h2>
        {list.error ? <p role="status">Saved schedules could not be verified. Retry loading or refresh; this is not an empty-day result.</p>
          : firstLoad ? <ul className="sch-skel" aria-hidden="true"><li /><li /><li /></ul>
          : dayItems.length === 0 ? <div className="sch-empty" data-testid="text-agenda-empty">
            <p><strong>No Allergy Tests on this day.</strong></p>
            <p>{loadedAll ? (role === 'doctor' ? 'Use the booking form to schedule one.' : 'Your Doctors have not booked any for this date.') : 'More schedules may exist. Load more to be sure.'}</p>
          </div>
            : <ol className="sch-list">{dayItems.map((r) => <li key={r.id}>
              <button type="button" className={`sch-item${detailId === r.id ? ' is-open' : ''}`} aria-expanded={detailId === r.id}
                onClick={() => setDetailId(detailId === r.id ? null : r.id)} data-testid={`button-appointment-${r.id}`}>
                <span className="sch-item__time"><Clock size={14} aria-hidden="true" /> {istTime(r.scheduled_at)} <small>IST</small></span>
                <span className="sch-item__who">{r.patient_name}</span>
                <StatusPill status={r.status} />
              </button>
            </li>)}</ol>}

        {detail && <div className="sch-detail" data-testid={`card-appointment-${detail.id}`}>
          <h3>Saved schedule</h3>
          <dl>
            <div><dt>Patient</dt><dd>{detail.patient_name}</dd></div>
            <div><dt>Doctor</dt><dd>{detail.doctor_name}</dd></div>
            <div><dt>MR</dt><dd>{detail.mr_name}</dd></div>
            <div><dt>Date</dt><dd>{longDate(istDayKey(detail.scheduled_at))}</dd></div>
            <div><dt>Time</dt><dd>{istTime(detail.scheduled_at)} IST</dd></div>
            <div><dt>Venue</dt><dd><MapPin size={13} aria-hidden="true" /> {detail.venue}</dd></div>
            <div><dt>Status</dt><dd><StatusPill status={detail.status} /></dd></div>
          </dl>
          {canConfirm && confirmState.id === detail.id && confirmState.saved && <p className="sch-ok" role="status">Confirmation saved. Any notification is sent separately and is not guaranteed here.</p>}
          {canConfirm && confirmState.id === detail.id && confirmState.error && <div className="sch-error" role="alert">
            <p>{confirmState.error}</p>
            {confirmState.ambiguous && <p>The confirmation may or may not have been saved. Refresh to reconcile before retrying.</p>}
            <button type="button" className="admin-button admin-button--secondary" onClick={refresh} data-testid="button-refresh-reconcile"><RefreshCw size={14} aria-hidden="true" /> Refresh</button>
          </div>}
          {canConfirm && detail.status === 'pending' && (isElapsed(detail.scheduled_at)
            ? <p className="sch-meta">This scheduled time has passed, so it can no longer be confirmed.</p>
            : <button type="button" className="admin-button" disabled={!live || (confirmState.id === detail.id && confirmState.busy)}
              onClick={() => confirmRecord(detail)} data-testid="button-confirm-appointment">
              {confirmState.id === detail.id && confirmState.busy ? 'Confirming…' : confirmState.id === detail.id && confirmState.error ? 'Retry confirm' : 'Confirm schedule'}</button>)}
        </div>}
      </section>

      {role === 'doctor' && <BookingPanel live={live} defaultDate={selected >= today ? selected : today}
        onSaved={(rec) => { upsert(rec); setSelected(istDayKey(rec.scheduled_at)); setDetailId(rec.id); }} />}
    </div>
  </div>;
}
