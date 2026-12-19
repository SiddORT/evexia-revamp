import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CalendarClock, CheckCircle2, FlaskConical, RefreshCw, RotateCcw } from 'lucide-react';
import { finishedMatchInput, isReadyForFinishedMatch, request } from '../../services/serverImmunotherapy.js';
import { useAdminDateFormatters } from '../admin/adminPreferences.js';
import ImmDialog from './ImmDialog.jsx';
import {
  describeExpiryRemaining,
  groupMatchCount,
  shortBottleRef,
  suborderLabel,
  summarizeFinishedMatches,
} from './returnedBottlePresentation.js';
import './returnedBottleChoices.css';

const BACKGROUND_DEBOUNCE_MS = 350;

export function normalizeFinishedSelections(list = []) {
  return [...list]
    .map(({ groupIndex, unitId, recipeToken }) => ({ groupIndex, unitId, recipeToken }))
    .sort((a, b) => a.groupIndex - b.groupIndex || a.unitId.localeCompare(b.unitId));
}

export function finishedSelectionsEqual(a = [], b = []) {
  return JSON.stringify(normalizeFinishedSelections(a)) === JSON.stringify(normalizeFinishedSelections(b));
}

export function hasAvailableFinishedMatches(data) {
  return Boolean(data?.groups?.some((g) => g.state === 'available' && (g.filtered > 0 || g.items?.length > 0)));
}

export function ReturnedBottleMatchList({
  data,
  order,
  selections,
  disabled,
  offset = 0,
  onChoose,
  onPrev,
  onNext,
  onRefresh,
  showPendingNotice = true,
}) {
  const { date, timestamp } = useAdminDateFormatters();
  const groupIdPrefix = useId();
  const summary = useMemo(() => summarizeFinishedMatches(data, selections, offset), [data, selections, offset]);

  if (!data) return null;

  if (summary.isPureEmptyState) {
    return <>
      <div className="imm-returned-empty" role="status" data-testid="empty-imm-returned-matches">
        <div className="imm-returned-empty__icon" aria-hidden="true">
          <FlaskConical size={20} />
        </div>
        <div className="imm-returned-empty__copy">
          <strong>No matching returned finished products</strong>
          <p>No available returned finished products match the created suborders. All suborders will be prepared new.</p>
          {data.businessDate && <p className="imm-returned-empty__meta">Checked as of {date(data.businessDate)}</p>}
        </div>
      </div>
      <div className="imm-btn-row imm-returned-actions">
        <button type="button" className="admin-button admin-button--secondary" disabled={disabled} onClick={onRefresh} data-testid="button-imm-returned-refresh">
          <RefreshCw size={14} aria-hidden="true" />
          Refresh suggestions
        </button>
      </div>
    </>;
  }

  const allMatched = summary.totalSuborders > 1 && summary.matchingSuborders === summary.totalSuborders;
  const summaryHeadline = !summary.hasAnyMatches
    ? 'No available returned finished products match the created suborders.'
    : allMatched
      ? `All ${summary.totalSuborders} suborders have matching returned finished products`
      : `${summary.matchingSuborders} of ${summary.totalSuborders} ${summary.totalSuborders === 1 ? 'suborder has' : 'suborders have'} matching returned finished products`;

  return <>
    <div
      className={`imm-returned-summary ${summary.hasAnyMatches ? 'imm-returned-summary--matched' : 'imm-returned-summary--none'}`}
      role="status"
      data-testid="summary-imm-returned-matches"
    >
      <div className="imm-returned-summary__main">
        <CheckCircle2 size={16} aria-hidden="true" className="imm-returned-summary__icon" />
        <strong>{summaryHeadline}</strong>
      </div>
      <div className="imm-returned-summary__meta">
        {summary.hasAnyMatches && (
          <span className="imm-returned-badge imm-returned-badge--match">
            {summary.totalBottles} {summary.totalBottles === 1 ? 'bottle' : 'bottles'} available
          </span>
        )}
        {selections.length > 0 && (
          <span className="imm-returned-badge imm-returned-badge--selected">
            {selections.length} selected
          </span>
        )}
        {data.businessDate && (
          <span className="imm-returned-summary__date">Business date: {date(data.businessDate)}</span>
        )}
      </div>
    </div>

    <div className="imm-returned-list">
      {data.groups.map((g) => {
        const label = suborderLabel(order, g.groupIndex);
        const choice = selections.find((s) => s.groupIndex === g.groupIndex);
        const matchCount = groupMatchCount(g);
        const isMatched = g.state === 'available' && matchCount > 0;
        const isStaleChoice = Boolean(choice && !g.items.some((u) => u.unitId === choice.unitId));
        const limit = Number(g.limit) > 0 ? Number(g.limit) : 10;
        const radioName = `${groupIdPrefix}-sub-${g.groupIndex}`;

        if (g.state === 'unavailable') {
          return (
            <div className="imm-returned-card imm-returned-card--unavailable" key={g.groupIndex} data-testid={`card-imm-returned-sub-${g.groupIndex}`}>
              <div className="imm-returned-card__head">
                <strong>{label}</strong>
                <span className="imm-returned-badge imm-returned-badge--warn">Unavailable</span>
              </div>
              <p className="imm-hint">{g.reason}</p>
              {choice && (
                <div className="imm-returned-stale-reset">
                  <span className="imm-hint">Previous selection requires clearing.</span>
                  <button type="button" className="imm-link-btn" disabled={disabled} onClick={() => onChoose(g, '')}>
                    Switch to Prepare new
                  </button>
                </div>
              )}
            </div>
          );
        }

        if (!isMatched && !choice) {
          return (
            <div className="imm-returned-card imm-returned-card--compact" key={g.groupIndex} data-testid={`card-imm-returned-sub-${g.groupIndex}`}>
              <div className="imm-returned-card__head">
                <strong>{label}</strong>
                <span className="imm-returned-badge imm-returned-badge--muted">No match · Prepare new</span>
              </div>
            </div>
          );
        }

        return (
          <div
            className={`imm-returned-card ${isMatched ? 'imm-returned-card--matched' : 'imm-returned-card--stale'}`}
            key={g.groupIndex}
            data-testid={`card-imm-returned-sub-${g.groupIndex}`}
          >
            <div className="imm-returned-card__head">
              <div className="imm-returned-card__title">
                <strong>{label}</strong>
                {isMatched && g.filtered > limit && (
                  <span className="imm-returned-card__range">
                    Showing {offset + 1}–{Math.min(offset + limit, g.filtered)} of {g.filtered}
                  </span>
                )}
              </div>
              <div className="imm-returned-card__badges">
                {isMatched && (
                  <span className="imm-returned-badge imm-returned-badge--match">
                    {matchCount} {matchCount === 1 ? 'match' : 'matches'}
                  </span>
                )}
                {choice && !isStaleChoice && (
                  <span className="imm-returned-badge imm-returned-badge--selected">Selected</span>
                )}
                {isStaleChoice && (
                  <span className="imm-returned-badge imm-returned-badge--warn">Revalidation required</span>
                )}
              </div>
            </div>

            <div className="imm-returned-options" role="radiogroup" aria-label={`Preparation choice for ${label}`}>
              <label className={`imm-returned-option imm-returned-option--new${!choice?.unitId ? ' is-selected' : ''}`}>
                <input
                  type="radio"
                  name={radioName}
                  value=""
                  checked={!choice?.unitId}
                  disabled={disabled}
                  onChange={() => onChoose(g, '')}
                />
                <span className="imm-returned-option__body">
                  <span className="imm-returned-option__primary">Prepare new</span>
                  <span className="imm-returned-option__meta">Prepare fresh stock at approval</span>
                </span>
              </label>

              {isStaleChoice && (
                <label className="imm-returned-option imm-returned-option--stale is-selected">
                  <input
                    type="radio"
                    name={radioName}
                    value={choice.unitId}
                    checked
                    disabled={disabled}
                    onChange={() => onChoose(g, choice.unitId)}
                  />
                  <span className="imm-returned-option__body">
                    <span className="imm-returned-option__top">
                      <span className="imm-returned-option__primary">Selected bottle #{shortBottleRef(choice.unitId)}</span>
                      <span className="imm-expiry-pill imm-expiry-pill--critical">Refresh / revalidation required</span>
                    </span>
                    <span className="imm-returned-option__meta">
                      Not in the current available page — choose an available bottle below or switch to Prepare new.
                    </span>
                  </span>
                </label>
              )}

              {g.items.map((u) => {
                const conflict = selections.find((s) => s.groupIndex !== g.groupIndex && s.unitId === u.unitId);
                const conflictLabel = conflict ? suborderLabel(order, conflict.groupIndex) : '';
                const selected = choice?.unitId === u.unitId;
                const expiryInfo = describeExpiryRemaining(u.expiryDate, data.businessDate);
                const formattedExpiry = date(u.expiryDate);
                const refCode = shortBottleRef(u.unitId);

                return (
                  <label
                    key={u.unitId}
                    className={`imm-returned-option imm-returned-option--bottle${selected ? ' is-selected' : ''}${conflict ? ' is-conflict' : ''}`}
                    data-testid={`option-imm-returned-${g.groupIndex}-${u.unitId}`}
                  >
                    <input
                      type="radio"
                      name={radioName}
                      value={u.unitId}
                      checked={selected}
                      disabled={disabled || Boolean(conflict)}
                      onChange={() => onChoose(g, u.unitId)}
                    />
                    <span className="imm-returned-option__body">
                      <span className="imm-returned-option__top">
                        <span className="imm-returned-option__expiry">
                          <CalendarClock size={14} aria-hidden="true" />
                          <span>Expires {formattedExpiry}</span>
                          {expiryInfo.label && (
                            <span className={`imm-expiry-pill imm-expiry-pill--${expiryInfo.urgency}`}>
                              {expiryInfo.label}
                            </span>
                          )}
                        </span>
                        <span className="imm-returned-option__ref" title={u.unitId}>
                          Bottle #{refCode}
                        </span>
                      </span>
                      <span className="imm-returned-option__meta">
                        <span>
                          {u.returnedAt ? `Returned ${timestamp(u.returnedAt)}` : 'Prepared stock · no return event'}
                        </span>
                        {conflict && (
                          <span className="imm-returned-option__conflict" role="note">
                            Already selected for {conflictLabel}
                          </span>
                        )}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>

            {showPendingNotice && choice && (
              <p role="status" className="imm-hint imm-returned-card__pending">
                Pending selection — verified at approval.
              </p>
            )}
          </div>
        );
      })}
    </div>

    <div className="imm-btn-row imm-returned-actions">
      {summary.showPagination && (
        <>
          <button type="button" className="admin-button admin-button--secondary" disabled={disabled || !summary.hasPrev} onClick={onPrev}>
            Previous candidates
          </button>
          <button type="button" className="admin-button admin-button--secondary" disabled={disabled || !summary.hasMore} onClick={onNext}>
            More candidates
          </button>
        </>
      )}
      <button type="button" className="admin-button admin-button--secondary" disabled={disabled} onClick={onRefresh} data-testid="button-imm-returned-refresh">
        <RefreshCw size={14} aria-hidden="true" />
        Refresh suggestions
      </button>
    </div>
  </>;
}

/** Minimal ownership-scoped advice. Source orders/people/prices never arrive here. */
export default function ReturnedBottleChoices({ values, order, disabled, onChange }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState({ status: 'idle', data: null, error: '', signature: null, version: null, offset: 0, revision: 0 });
  const [revision, retry] = useState(0);
  const [offset, setOffset] = useState(0);
  const [invalidated, setInvalidated] = useState(false);
  const previous = useRef(null);
  const triggerRef = useRef(null);
  const wire = useMemo(() => finishedMatchInput(values), [values]);
  const selections = values.finishedSelections || [];
  const selectionsRef = useRef(selections);
  selectionsRef.current = selections;
  // Keep invalidation keyed on formulation and order identity so a version bump
  // from saving finishedSelections alone does not clear the newly saved choices.
  const formulationSignature = JSON.stringify({ wire, id: order?.id || null });
  const orderVersion = order?.version ?? null;
  const changeRef = useRef(onChange); changeRef.current = onChange;

  useEffect(() => {
    if (previous.current !== null && previous.current !== formulationSignature) {
      setOffset(0);
      if (selectionsRef.current.length > 0) {
        changeRef.current([]);
        setInvalidated(true);
      }
    }
    previous.current = formulationSignature;
  }, [formulationSignature]);

  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const input = JSON.parse(formulationSignature).wire;
    const ready = isReadyForFinishedMatch(input);
    if (!ready) {
      setState({ status: 'incomplete', data: null, error: '', signature: formulationSignature, version: orderVersion, offset: 0, revision });
      return undefined;
    }

    const activeOffset = open ? offset : 0;
    const current = stateRef.current;
    const alreadyFresh = current.status === 'ready'
      && current.signature === formulationSignature
      && current.version === orderVersion
      && current.offset === activeOffset
      && current.revision === revision;

    if (alreadyFresh) return undefined;
    if (!open && disabled) return undefined;

    const controller = new AbortController();
    const runFetch = () => {
      if (open) {
        setState((prev) => ({
          status: 'loading',
          data: prev.signature === formulationSignature ? prev.data : null,
          error: '',
          signature: formulationSignature,
          version: orderVersion,
          offset: activeOffset,
          revision,
        }));
      }
      request('/finished-matches', {
        body: { values: input, orderId: order?.id || null, expected_version: orderVersion },
        params: { offset: activeOffset, limit: 10 },
        signal: controller.signal,
      }).then((data) => {
        if (!controller.signal.aborted) {
          setState({
            status: 'ready',
            data,
            error: '',
            signature: formulationSignature,
            version: orderVersion,
            offset: activeOffset,
            revision,
          });
        }
      }).catch((e) => {
        if (!controller.signal.aborted) {
          setState({
            status: open ? 'error' : 'background_error',
            data: null,
            error: e.message,
            signature: formulationSignature,
            version: orderVersion,
            offset: activeOffset,
            revision,
          });
        }
      });
    };

    if (open) {
      runFetch();
      return () => controller.abort();
    }

    const timer = setTimeout(runFetch, BACKGROUND_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, disabled, formulationSignature, order?.id, orderVersion, revision, offset]);

  const choose = (group, unitId) => {
    const others = selections.filter((s) => s.groupIndex !== group.groupIndex);
    onChange(unitId ? [...others, { groupIndex: group.groupIndex, unitId, recipeToken: group.recipeToken }] : others);
    setInvalidated(false);
  };

  const handleClose = () => {
    setOpen(false);
    setOffset(0);
  };

  const liveSummary = useMemo(() => {
    if (state.status !== 'ready' || state.signature !== formulationSignature || !state.data) return null;
    return summarizeFinishedMatches(state.data, selections, 0);
  }, [state.status, state.signature, state.data, formulationSignature, selections]);

  const hasMatches = Boolean(liveSummary?.hasAnyMatches);
  const triggerTitle = hasMatches
    ? `${liveSummary.totalBottles} matching finished ${liveSummary.totalBottles === 1 ? 'product' : 'products'} across ${liveSummary.matchingSuborders} of ${liveSummary.totalSuborders} ${liveSummary.totalSuborders === 1 ? 'suborder' : 'suborders'}`
    : undefined;

  return <>
    <button
      type="button"
      className={`admin-button admin-button--secondary imm-returned-trigger${hasMatches ? ' imm-returned-trigger--has-matches' : ''}`}
      ref={triggerRef}
      disabled={disabled}
      aria-haspopup="dialog"
      aria-expanded={open}
      title={triggerTitle}
      onClick={() => setOpen(true)}
      data-testid="button-imm-returned-products"
    >
      {hasMatches && <RotateCcw size={13} aria-hidden="true" className="imm-returned-trigger__icon" />}
      <span>Returned finished products</span>
      {hasMatches && (
        <span className="imm-returned-trigger__badge" data-testid="badge-imm-returned-matches">
          {liveSummary.totalBottles} {liveSummary.totalBottles === 1 ? 'match' : 'matches'}
        </span>
      )}
      {selections.length > 0 && (
        <span className="imm-returned-trigger__selected" data-testid="badge-imm-returned-selected">
          {selections.length} selected
        </span>
      )}
    </button>
    {open && <ImmDialog
      title="Returned finished products"
      eyebrow={order?.number}
      description="Compare matching returned finished bottles by expiry date, or keep Prepare new. Selections are revalidated at approval."
      onClose={handleClose}
      returnFocusRef={triggerRef}
      className="imm-returned-dialog"
      testId="dialog-imm-returned-products"
    >
      <div className="imm-returned-dialog__body" aria-busy={state.status === 'loading'}>
        {invalidated && <p role="status" className="imm-hint">Order changed — previous bottle choices were cleared.</p>}
        {state.status === 'incomplete' ? (
          <p className="imm-hint">Complete order details and allergens to check matching returned bottles.</p>
        ) : state.status === 'loading' ? (
          <p role="status" className="imm-hint">Checking matching returned bottles…</p>
        ) : state.status === 'error' ? (
          <div className="imm-returned-match-unavailable">
            <span role="alert">Returned-product matching unavailable.</span>
            <button type="button" className="imm-link-btn" disabled={disabled} onClick={() => retry((n) => n + 1)}>
              Retry suggestions
            </button>
          </div>
        ) : (
          <ReturnedBottleMatchList
            data={state.data}
            order={order}
            selections={selections}
            disabled={disabled}
            offset={offset}
            onChoose={choose}
            onPrev={() => setOffset((n) => Math.max(0, n - 10))}
            onNext={() => setOffset((n) => n + 10)}
            onRefresh={() => retry((n) => n + 1)}
          />
        )}
      </div>
      <div className="imm-returned-dialog__actions">
        <button type="button" className="admin-button" onClick={handleClose} data-testid="button-imm-returned-done">Done</button>
      </div>
    </ImmDialog>}
  </>;
}
