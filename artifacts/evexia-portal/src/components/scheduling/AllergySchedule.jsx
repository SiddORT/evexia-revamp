import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock, Eye, List, Loader2, RefreshCw, Search, XCircle } from 'lucide-react';
import { useLocation } from 'wouter';
import { allergyScheduleRequest, getSession, subscribeSession } from '../../auth/adminSession.js';
import {
  WEEKDAYS, addDays, addMonths, istDayKey, istTime, longDate, monthGrid, monthLabel, monthOf, todayIst, validRecord, weekday, scheduleReadFailure,
} from './schedulingUtils.js';
import BookingPanel from './BookingPanel.jsx';
import useScheduleOptions from './useScheduleOptions.js';
import SavedScheduleDetails, { StatusPill } from './SavedScheduleDetails.jsx';
import CalendarPreview, { useCalendarPreview } from './CalendarPreview.jsx';
import DoctorFilterBar from '../../doctor/DoctorFilterBar.jsx';
import SearchableSelect from '../admin/SearchableSelect.jsx';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import './scheduling.css';

const PAGE = 100;
const NO_CONFIRM = { id: null, kind: '', busy: false, error: '', ambiguous: false, saved: false };
const sortAt = (a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at);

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
  const [, navigate] = useLocation();
  const confirm = usePlatformConfirm();
  const [selected, setSelected] = useState(todayIst);
  const month = monthOf(selected);
  const [view, setView] = useState('calendar');
  const [listQuery, setListQuery] = useState('');
  const [listStatus, setListStatus] = useState('');
  const [list, setList] = useState({ month: '', items: [], total: 0, loading: true, error: '', more: false, note: '', verified: false, failure: '', retryOffset: 0 });
  const [options, loadOptions] = useScheduleOptions(live && role === 'doctor');
  const [detailId, setDetailId] = useState(null);
  const [pinned, setPinned] = useState(null); // last saved record from a mutation, kept across list reloads
  const [confirmState, setConfirmState] = useState(NO_CONFIRM);
  const [focusDay, setFocusDay] = useState(false);
  const [bookingOpen, setBookingOpen] = useState(false);
  const calendarPreview = useCalendarPreview({
    enabled: live && list.owner === session.user?.id && view === 'calendar' && !bookingOpen,
    scope: `${live}:${session.user?.id}:${role}:${selected}:${view}:${bookingOpen}`,
    records: list.items,
  });
  const bookingButton = useRef(null);
  const gridRef = useRef(null);
  const ctrl = useRef(null);
  const reading = useRef(null);
  const confirming = useRef(false);
  const listRef = useRef(list);
  listRef.current = list;

  const load = useCallback(async (m, offset) => {
    if (ctrl.current && !ctrl.current.signal.aborted && reading.current === m) return;
    ctrl.current?.abort();
    const ac = new AbortController(); ctrl.current = ac;
    const owner = getSession().user?.id;
    reading.current = m;
    const prev = listRef.current;
    setList((l) => ({ ...(l.month === m ? l : { month: m, items: [], total: 0 }),
      loading: true, error: '', more: !!offset, note: '', verified: false, failure: l.month === m ? l.failure : '', retryOffset: offset }));
    try {
      const data = await allergyScheduleRequest('', { params: { month: m, limit: PAGE, offset }, signal: ac.signal });
      if (ac.signal.aborted) return;
      if (!validEnvelope(data, offset)) throw new Error('Schedules returned an invalid response. Retry.');
      if (offset) {
        const seen = new Set(prev.items.map((r) => r.id));
        // Paging over changed data could skip or repeat records; restart instead of merging.
        if (prev.owner !== owner || prev.month !== m || data.total !== prev.total || data.items.some((r) => seen.has(r.id))) {
          if (ac.signal.aborted) return;
          setList((l) => ({ ...l, loading: false, error: 'Schedules changed while loading more. Refresh to reload the month from the start.', more: false, note: 'changed', verified: false, failure: 'changed', retryOffset: 0 }));
          return;
        }
        setList({ owner, month: m, items: [...prev.items, ...data.items], total: data.total, loading: false, error: '', more: false, note: '', verified: true, failure: '', retryOffset: 0 });
      } else {
        setList({ owner, month: m, items: data.items, total: data.total, loading: false, error: '', more: false, note: '', verified: true, failure: '', retryOffset: 0 });
      }
      // Only an actual returned record resolves an uncertain confirmation.
      setConfirmState((s) => !s.busy && s.ambiguous && data.items.some((r) => r.id === s.id) ? NO_CONFIRM : s);
    } catch (e) {
      if (ac.signal.aborted) return;
      setList((l) => ({ ...l, loading: false, more: false, verified: false, failure: scheduleReadFailure(e), error: e?.message || 'Schedules could not be loaded. Retry.' }));
    } finally {
      if (ctrl.current === ac) ctrl.current = null;
    }
  }, []);

  useEffect(() => { if (live) void load(month, 0); return () => ctrl.current?.abort(); }, [month, live, load]);

  const sorted = useMemo(() => list.month === month ? [...list.items].sort(sortAt) : [], [list.items, list.month, month]);
  const filteredList = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    return sorted.filter((r) => {
      if (listStatus && r.status !== listStatus) return false;
      if (!q) return true;
      const hay = `${r.patient_name || ''} ${r.patient_code || ''} ${r.mr_name || ''} ${r.doctor_name || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [sorted, listQuery, listStatus]);
  const listFilterCount = [listQuery.trim(), listStatus].filter(Boolean).length;
  const byDay = useMemo(() => {
    const map = new Map();
    sorted.forEach((r) => { const k = istDayKey(r.scheduled_at); if (!map.has(k)) map.set(k, []); map.get(k).push(r); });
    return map;
  }, [sorted]);
  const verified = live && list.month === month && list.verified && !list.loading && !list.error;
  const loadedAll = verified && list.items.length >= list.total;
  const dayItems = byDay.get(selected) || [];
  const detail = sorted.find((r) => r.id === detailId) || (pinned?.id === detailId ? pinned : null);
  const today = todayIst();

  useEffect(() => {
    if (!focusDay) return;
    gridRef.current?.querySelector(`[data-day="${selected}"]`)?.focus();
    setFocusDay(false);
  }, [focusDay, selected, list.month]);

  function move(to, focus = true) { calendarPreview.dismiss(); setSelected(to); setDetailId(null); if (focus) setFocusDay(true); }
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
    if (!live || confirming.current) return;
    void load(month, 0);
    if (role === 'doctor') void loadOptions(0);
  }
  const calendarOutage = list.month === month && list.failure === 'unavailable';
  const optionsOutage = role === 'doctor' && options.failure === 'unavailable';
  const outage = calendarOutage || optionsOutage;
  function retryUnavailable() {
    if (!live || confirming.current) return;
    if (calendarOutage) void load(month, list.retryOffset);
    if (optionsOutage) void loadOptions(0);
  }
  // Clicking a saved appointment opens its routed details page; hover/focus previews stay read-only.
  function openRecord(r) { calendarPreview.dismiss(); navigate(`/${role}/allergy-tests/${r.id}`); }

  function upsert(rec) {
    setPinned(rec);
    setList((l) => {
      if (monthOf(istDayKey(rec.scheduled_at)) !== l.month) return l;
      const has = l.items.some((r) => r.id === rec.id);
      return { ...l, items: has ? l.items.map((r) => (r.id === rec.id ? rec : r)) : [...l.items, rec], total: has ? l.total : l.total + 1 };
    });
  }

  async function confirmRecord(rec) {
    if (!canConfirm || !verified || confirming.current || (confirmState.id === rec.id && confirmState.ambiguous) || rec.status !== 'pending') return;
    confirming.current = true;
    setConfirmState({ id: rec.id, kind: 'confirm', busy: true, error: '', ambiguous: false, saved: false });
    try {
      const saved = await allergyScheduleRequest(`/${rec.id}/confirm`, { method: 'POST', body: { expected_version: rec.version } });
      if (!validRecord(saved) || saved.id !== rec.id) throw Object.assign(new Error('Confirmation could not be verified. Refresh to reconcile.'), { ambiguous: true });
      upsert(saved);
      setConfirmState({ id: rec.id, kind: 'confirm', busy: false, error: '', ambiguous: false, saved: true });
    } catch (e) {
      setConfirmState({ id: rec.id, kind: 'confirm', busy: false, error: e?.message || 'Confirmation failed.', ambiguous: !!e?.ambiguous, saved: false });
    } finally { confirming.current = false; }
  }

  async function rejectRecord(rec) {
    if (!canConfirm || !verified || confirming.current || (confirmState.id === rec.id && confirmState.ambiguous) || rec.status !== 'pending') return;
    if (!await confirm('Reject this Allergy Test appointment? Rejected appointments cannot be confirmed or record results.', { title: 'Reject appointment', actionLabel: 'Reject', destructive: true })) return;
    confirming.current = true;
    setConfirmState({ id: rec.id, kind: 'reject', busy: true, error: '', ambiguous: false, saved: false });
    try {
      const saved = await allergyScheduleRequest(`/${rec.id}/reject`, { method: 'POST', body: { expected_version: rec.version } });
      if (!validRecord(saved) || saved.id !== rec.id) throw Object.assign(new Error('Rejection could not be verified. Refresh to reconcile.'), { ambiguous: true });
      upsert(saved);
      setConfirmState({ id: rec.id, kind: 'reject', busy: false, error: '', ambiguous: false, saved: true });
    } catch (e) {
      setConfirmState({ id: rec.id, kind: 'reject', busy: false, error: e?.message || 'Rejection failed.', ambiguous: !!e?.ambiguous, saved: false });
    } finally { confirming.current = false; }
  }

  const grid = monthGrid(month);
  const weeks = [];
  for (let i = 0; i < grid.length; i += 7) weeks.push(grid.slice(i, i + 7));
  const title = role === 'doctor' ? 'Schedule Allergy Test' : 'Allergy Tests Schedules';
  const firstLoad = (list.loading || list.month !== month) && sorted.length === 0;
  const stale = !verified && sorted.length > 0;
  const readBusy = list.loading || (role === 'doctor' && options.loading);
  const outageBusy = (calendarOutage && list.loading) || (optionsOutage && options.loading);

  const coverage = <>
    <div className="sch-meta" role="status" data-testid="status-month-load">
      {list.loading ? (sorted.length ? 'Refreshing schedules… Previous information is not currently verified.' : 'Loading schedules…')
        : verified ? `${list.items.length} of ${list.total} schedules loaded for ${monthLabel(month)}.`
          : stale ? 'Previous schedules shown — not currently verified. Counts and day markers may be out of date.' : null}
    </div>
    {list.error && !calendarOutage && <div className="sch-error" role="alert"><p>{list.error}</p>
      <button type="button" className="admin-button" disabled={!live || list.loading || confirmState.busy} onClick={() => load(month, list.retryOffset)} data-testid="button-retry-load">Retry schedules</button></div>}
    {verified && !loadedAll && <div className="sch-more">
      <p>Partial month: {list.total - list.items.length} more schedules are not loaded. Day markers and the list may be incomplete until all are loaded.</p>
      <button type="button" className="admin-button admin-button--secondary" onClick={() => load(month, list.items.length)} data-testid="button-load-more">Load more schedules</button>
    </div>}
  </>;

  return <div className="sch" data-testid={`page-allergy-${role}`}>
    <div className="mrw-head sch-head">
      <div>
        <h1 tabIndex={-1}>{title}</h1>
        <p>{role === 'doctor' ? 'Review your schedule and book for your assigned Patients.' : 'Review Allergy Tests booked by your Doctors.'} All times IST (UTC+05:30).</p>
      </div>
      {role === 'doctor' && <button type="button" ref={bookingButton} className="admin-button"
        aria-haspopup="dialog" disabled={!live} onClick={() => setBookingOpen(true)} data-testid="button-open-booking">
        Book Allergy Test</button>}
      <button type="button" className="admin-button admin-button--secondary sch-refresh" onClick={refresh} disabled={!live || readBusy || confirmState.busy} data-testid="button-refresh">
        <RefreshCw size={15} aria-hidden="true" /> {readBusy ? 'Refreshing…' : 'Refresh'}</button>
    </div>
    {!live && <p className="sch-note" role="status">Session is being verified. Scheduling is paused until it is confirmed.</p>}
    {live && outage && <div className="sch-outage" role="alert" data-testid="status-scheduling-unavailable">
      <div><strong>Scheduling service unavailable</strong>
        <p>{calendarOutage && optionsOutage ? 'Saved schedules and booking eligibility could not be verified.'
          : calendarOutage ? 'Saved schedules could not be verified.' : 'Booking eligibility could not be verified.'} This is not an empty result. Ask an administrator to review service availability.</p>
      </div>
      <button type="button" className="admin-button admin-button--secondary" disabled={outageBusy || confirmState.busy} onClick={retryUnavailable} data-testid="button-retry-scheduling">{outageBusy ? 'Retrying…' : 'Retry'}</button>
    </div>}

    <div className={`sch-layout${view === 'list' ? ' sch-layout--list' : ''}`} inert={!live ? true : undefined}>
      <section className="mrw-card sch-cal" aria-labelledby="sch-month">
        <div className="sch-cal__bar">
          <h2 id="sch-month" aria-live="polite" data-testid="text-month">{monthLabel(month)}</h2>
          <div className="sch-cal__nav">
            <button type="button" className="sch-icon" aria-label="Previous month" onClick={() => move(addMonths(selected, -1), false)} data-testid="button-prev-month"><ChevronLeft size={18} aria-hidden="true" /></button>
            <button type="button" className="admin-button admin-button--secondary sch-today" onClick={() => move(today, view === 'calendar')} data-testid="button-today">Today</button>
            <button type="button" className="sch-icon" aria-label="Next month" onClick={() => move(addMonths(selected, 1), false)} data-testid="button-next-month"><ChevronRight size={18} aria-hidden="true" /></button>
          </div>
        </div>
        {!verified && !list.loading && sorted.length === 0 && <p className="sch-note">Schedules unavailable. Dates remain selectable; appointment information has not been verified.</p>}
        {stale && <p className="sch-note">Previous schedules — not currently verified.</p>}
        <DoctorFilterBar
          id="allergy-filters"
          activeCount={listFilterCount}
          onClear={() => { setListQuery(''); setListStatus(''); }}
          clearLabel="Clear"
          className="sch-filter-bar"
          right={
            <div className="sch-switch" role="group" aria-label="View">
              <button type="button" aria-pressed={view === 'calendar'} onClick={() => setView('calendar')} data-testid="button-view-calendar"><CalendarDays size={15} aria-hidden="true" /> Calendar</button>
              <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')} data-testid="button-view-list"><List size={15} aria-hidden="true" /> List</button>
            </div>
          }
        >
          <div className="sch-filters">
            <div className="sch-filter-field">
              <label htmlFor="sch-filter-q" className="spot-label">Search</label>
              <div className="drw-search">
                <Search size={15} className="drw-search__icon" aria-hidden="true" />
                <input
                  id="sch-filter-q"
                  type="search"
                  value={listQuery}
                  onChange={(e) => setListQuery(e.target.value)}
                  placeholder={`Search patient or ${role === 'mr' ? 'doctor' : 'MR'}…`}
                  data-testid="input-allergy-filter-search"
                />
              </div>
            </div>
            <div className="sch-filter-field sch-filter-field--status">
              <label htmlFor="sch-filter-status" className="spot-label">Status</label>
              <SearchableSelect
                id="sch-filter-status"
                label="Status"
                value={listStatus}
                options={[
                  { value: '', label: 'All statuses' },
                  { value: 'pending', label: 'Pending' },
                  { value: 'confirmed', label: 'Confirmed' },
                  { value: 'rejected', label: 'Rejected' },
                ]}
                onChange={setListStatus}
                placeholder="All statuses"
                viewportMenu
                testId="select-allergy-filter-status"
              />
            </div>
          </div>
        </DoctorFilterBar>

        {view === 'calendar' ? <>
          <table className="sch-grid" role="grid" aria-labelledby="sch-month" ref={gridRef} onKeyDown={onGridKey}>
            <thead><tr>{WEEKDAYS.map((w) => <th key={w} scope="col" abbr={w}>{w.slice(0, 2)}</th>)}</tr></thead>
            <tbody>{weeks.map((wk) => <tr key={wk[0]}>{wk.map((k) => {
              const recs = byDay.get(k) || [];
              const pend = recs.filter((r) => r.status === 'pending').length;
              const conf = recs.filter((r) => r.status === 'confirmed').length;
              const rej = recs.filter((r) => r.status === 'rejected').length;
              return <td key={k} role="gridcell" aria-selected={k === selected}>
                <button type="button" data-day={k} tabIndex={k === selected ? 0 : -1}
                  {...calendarPreview.trigger(`day-${k}`, recs)}
                  className={`sch-day${monthOf(k) !== month ? ' is-out' : ''}${k === today ? ' is-today' : ''}${k === selected ? ' is-sel' : ''}`}
                  aria-label={`${longDate(k)}${k === today ? ', today' : ''}${k === selected ? ', selected' : ''}${recs.length ? `, ${recs.length} scheduled, ${pend} pending, ${conf} confirmed${rej ? `, ${rej} rejected` : ''}` : ''}${!verified ? ', schedules not currently verified' : !loadedAll ? ', partial month' : ''}`}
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
          <p className="sch-hint">Hover or focus a populated card for saved details. F2 focuses its preview for scrolling; Escape dismisses it. Arrow keys move by day and week. Page Up and Page Down change month. <span className="sch-legend"><i className="sch-dot--pending" /> Pending <i className="sch-dot--confirmed" /> Confirmed <i className="sch-dot--rejected" /> Rejected</span></p>
        </> : <>
          {canConfirm && confirmState.id && confirmState.saved && (
            <p className="sch-ok sch-list-feedback" role="status" data-testid="status-list-confirm-ok">
              {confirmState.kind === 'reject' ? 'Appointment rejected.' : 'Confirmation saved.'}
            </p>
          )}
          {canConfirm && confirmState.id && confirmState.error && (
            <div className="sch-error sch-list-feedback" role="alert" data-testid="status-list-confirm-error">
              <p>{confirmState.error}</p>
              {confirmState.ambiguous && <p>The update may or may not have been saved. Refresh to reconcile before retrying.</p>}
              <button
                type="button"
                className="admin-button admin-button--secondary"
                disabled={!live || readBusy || confirmState.busy}
                onClick={refresh}
                data-testid="button-refresh-reconcile"
              >
                <RefreshCw size={14} aria-hidden="true" /> Refresh to reconcile
              </button>
            </div>
          )}
          <div className="sch-month-list" data-testid="list-month">
          {firstLoad ? <ul className="sch-skel" aria-hidden="true"><li /><li /><li /></ul>
            : !verified && sorted.length === 0 ? <p className="sch-meta">Month list unavailable until schedules are verified.</p>
            : sorted.length === 0 ? <div className="sch-empty"><p><strong>No Allergy Tests loaded for {monthLabel(month)}.</strong></p></div>
            : filteredList.length === 0 ? <div className="sch-empty"><p><strong>No Allergy Tests match your filters.</strong></p></div>
              : <div className="spot-table-wrap" tabIndex={0} role="region" aria-label={`Allergy tests for ${monthLabel(month)}`}>
                <table className="spot-table sch-table">
                  <thead>
                    <tr>
                      <th scope="col" className="sch-col-sr">Sr No.</th>
                      <th scope="col" className="sch-col-when">Date &amp; Time (IST)</th>
                      <th scope="col" className="sch-col-patient">Patient</th>
                      <th scope="col" className="sch-col-party">{role === 'mr' ? 'Doctor' : 'MR'}</th>
                      <th scope="col" className="sch-col-status">Status</th>
                      <th scope="col" className="sch-col-actions">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredList.map((r, index) => {
                      const dayKey = istDayKey(r.scheduled_at);
                      const rowBusy = confirmState.busy && confirmState.id === r.id;
                      const rowActionDisabled = !verified || confirmState.busy || (confirmState.id === r.id && confirmState.ambiguous);
                      return (
                        <tr key={r.id} data-testid={`row-allergy-${r.id}`}>
                          <td className="sch-col-sr">{index + 1}</td>
                          <td className="sch-col-when">
                            <span className="sch-table-date">{longDate(dayKey)}{dayKey === today ? ' (today)' : ''}</span>
                            <span className="sch-table-time"><Clock size={12} aria-hidden="true" /> {istTime(r.scheduled_at)} IST</span>
                          </td>
                          <td className="sch-col-patient">
                            <strong className="sch-patient-name">{r.patient_name}</strong>
                            {r.patient_code && <span className="epi-patient-code sch-patient-code">{r.patient_code}</span>}
                          </td>
                          <td className="sch-col-party">{role === 'mr' ? r.doctor_name : r.mr_name}</td>
                          <td className="sch-col-status"><StatusPill status={r.status} /></td>
                          <td className="sch-col-actions">
                            <div className="drw-row-actions sch-row-actions">
                              {canConfirm && r.status === 'pending' && (
                                <>
                                  <button
                                    type="button"
                                    className="admin-button admin-button--secondary drw-icon-btn drw-icon-btn--success sch-icon-btn sch-icon-btn--success"
                                    disabled={rowActionDisabled}
                                    title="Confirm appointment"
                                    aria-label={`Confirm allergy test for ${r.patient_name}`}
                                    onClick={() => void confirmRecord(r)}
                                    data-testid={`button-list-confirm-${r.id}`}
                                  >
                                    {rowBusy && confirmState.kind === 'confirm'
                                      ? <Loader2 size={16} className="sch-spin" aria-hidden="true" />
                                      : <CheckCircle2 size={16} aria-hidden="true" />}
                                  </button>
                                  <button
                                    type="button"
                                    className="admin-button admin-button--secondary drw-icon-btn drw-icon-btn--danger sch-icon-btn sch-icon-btn--danger"
                                    disabled={rowActionDisabled}
                                    title="Reject appointment"
                                    aria-label={`Reject allergy test for ${r.patient_name}`}
                                    onClick={() => void rejectRecord(r)}
                                    data-testid={`button-list-reject-${r.id}`}
                                  >
                                    {rowBusy && confirmState.kind === 'reject'
                                      ? <Loader2 size={16} className="sch-spin" aria-hidden="true" />
                                      : <XCircle size={16} aria-hidden="true" />}
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                className="admin-button admin-button--secondary drw-icon-btn sch-icon-btn"
                                title="View details"
                                aria-label={`View allergy test details for ${r.patient_name}`}
                                onClick={() => openRecord(r)}
                                data-testid={`button-list-appointment-${r.id}`}
                              >
                                <Eye size={16} aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>}
          </div>
        </>}
        {coverage}
      </section>

      {view === 'calendar' && <section className="mrw-card sch-agenda" aria-labelledby="sch-agenda-h">
        <p className="sch-eyebrow">Selected day · IST</p>
        <h2 id="sch-agenda-h"><CalendarDays size={16} aria-hidden="true" /> {longDate(selected)}</h2>
        {stale && <p className="sch-note">Previous agenda — not currently verified.</p>}
        {firstLoad ? <p className="sch-meta">Loading selected-day agenda…</p>
          : !verified && dayItems.length === 0 ? <p className="sch-note">Agenda unavailable. No empty-day result has been verified.</p>
          : dayItems.length === 0 ? <div className="sch-empty" data-testid="text-agenda-empty">
            <p><strong>{loadedAll ? 'No Allergy Tests on this day.' : 'No Allergy Tests in the loaded portion.'}</strong></p>
            <p>{loadedAll ? (role === 'doctor' ? 'Select Book Allergy Test to schedule one.' : 'Your Doctors have not booked any for this date.') : 'More schedules may exist. Load more to be sure.'}</p>
          </div>
            : <ol className="sch-list">{dayItems.map((r) => <li key={r.id}>
              <button type="button" className={`sch-item${detailId === r.id ? ' is-open' : ''}`}
                {...calendarPreview.trigger(`appointment-${r.id}`, [r])}
                onClick={() => openRecord(r)} data-testid={`button-appointment-${r.id}`}>
                <span className="sch-item__time"><Clock size={14} aria-hidden="true" /> {istTime(r.scheduled_at)} <small>IST</small></span>
                <span className="sch-item__who">{r.patient_name}</span>
                <StatusPill status={r.status} />
              </button>
            </li>)}</ol>}

        {detail && <div className="sch-detail" data-testid={`card-appointment-${detail.id}`}>
          <h3>Saved schedule</h3>
          {(!verified || !sorted.some((r) => r.id === detail.id)) && <p className="sch-note">Previously saved details — not currently verified.</p>}
          <SavedScheduleDetails record={detail} />
          {canConfirm && confirmState.id === detail.id && confirmState.saved && <p className="sch-ok" role="status">{confirmState.kind === 'reject' ? 'Appointment rejected.' : 'Confirmation saved.'}</p>}
          {canConfirm && confirmState.id === detail.id && confirmState.error && <div className="sch-error" role="alert">
            <p>{confirmState.error}</p>
            {confirmState.ambiguous && <p>The update may or may not have been saved. Refresh to reconcile before retrying.</p>}
            <button type="button" className="admin-button admin-button--secondary" disabled={!live || readBusy || confirmState.busy} onClick={refresh} data-testid="button-refresh-reconcile"><RefreshCw size={14} aria-hidden="true" /> Refresh to reconcile</button>
          </div>}
          {canConfirm && detail.status === 'pending' && Date.parse(detail.scheduled_at) <= Date.now() && <p className="sch-note">The appointment time has passed, so it can no longer be confirmed.</p>}
          {canConfirm && detail.status === 'pending' && <div className="sch-actions">
            <button type="button" className="admin-button" disabled={Date.parse(detail.scheduled_at) <= Date.now() || !verified || !sorted.some((r) => r.id === detail.id) || confirmState.busy || (confirmState.id === detail.id && confirmState.ambiguous)}
              onClick={() => confirmRecord(detail)} data-testid="button-confirm-appointment">
              {confirmState.id === detail.id && confirmState.busy && confirmState.kind === 'confirm' ? 'Confirming…' : 'Confirm'}</button>
            <button type="button" className="admin-button admin-button--danger" disabled={!verified || !sorted.some((r) => r.id === detail.id) || confirmState.busy || (confirmState.id === detail.id && confirmState.ambiguous)}
              onClick={() => rejectRecord(detail)} data-testid="button-reject-appointment">
              {confirmState.id === detail.id && confirmState.busy && confirmState.kind === 'reject' ? 'Rejecting…' : 'Reject'}</button>
          </div>}
        </div>}
      </section>}
    </div>
    <CalendarPreview {...calendarPreview.panelProps} verified={verified} partial={list.items.length < list.total} />
    {role === 'doctor' && <BookingPanel open={bookingOpen} onClose={() => setBookingOpen(false)} returnFocusRef={bookingButton}
      live={live} opts={options} loadOptions={loadOptions} defaultDate={selected >= today ? selected : today}
      onSaved={(rec) => { upsert(rec); setSelected(istDayKey(rec.scheduled_at)); setDetailId(rec.id); }} />}
  </div>;
}
