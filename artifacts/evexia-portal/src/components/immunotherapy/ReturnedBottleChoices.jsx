import { useEffect, useMemo, useRef, useState } from 'react';
import { finishedMatchInput, isReadyForFinishedMatch, request } from '../../services/serverImmunotherapy.js';
import { useAdminDateFormatters } from '../admin/adminPreferences.js';
import ImmDialog from './ImmDialog.jsx';
import './returnedBottleChoices.css';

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

export function ReturnedBottleMatchList({ data, order, selections, disabled, offset = 0, onChoose, onPrev, onNext, onRefresh, showPendingNotice = true }) {
  const { date, timestamp } = useAdminDateFormatters();
  return <>
    <div className="imm-returned-list">{data?.groups.map((g) => {
      const choice = selections.find((s) => s.groupIndex === g.groupIndex);
      return <div className="imm-returned-card" key={g.groupIndex}>
        <strong>{order?.groups?.[g.groupIndex]?.id || `SUB ${g.groupIndex + 1}`}</strong>
        {g.state === 'unavailable' ? <p className="imm-hint">{g.reason}</p> : <>
          <label className="imm-field">Preparation choice<select value={choice?.unitId || ''} disabled={disabled} onChange={(e) => onChoose(g, e.target.value)}>
            <option value="">Prepare new</option>
            {choice && !g.items.some((u) => u.unitId === choice.unitId) && <option value={choice.unitId}>Selected bottle — refresh/revalidation required</option>}
            {g.items.map((u) => <option key={u.unitId} value={u.unitId} disabled={selections.some((s) => s.groupIndex !== g.groupIndex && s.unitId === u.unitId)}>
              Use finished product {u.unitId} · {u.returnedAt ? `returned ${timestamp(u.returnedAt)}` : 'prepared stock; no return event'} · cutoff {date(u.expiryDate)}
            </option>)}
          </select></label>
          <p className="imm-hint">{g.filtered ? `${g.filtered} matching bottle(s). ${offset + 1}–${Math.min(offset + 10, g.filtered)} shown.` : 'No exact match available.'}</p>
        </>}
        {showPendingNotice && choice && <p role="status" className="imm-hint">Pending selection — verified at approval.</p>}
      </div>;
    })}</div>
    {data && <div className="imm-btn-row imm-returned-actions">
      <button type="button" className="admin-button admin-button--secondary" disabled={disabled || offset === 0} onClick={onPrev}>Previous candidates</button>
      <button type="button" className="admin-button admin-button--secondary" disabled={disabled || !data.groups.some((g) => offset + 10 < g.filtered)} onClick={onNext}>More candidates</button>
      <button type="button" className="admin-button admin-button--secondary" disabled={disabled} onClick={onRefresh}>Refresh suggestions</button>
    </div>}
  </>;
}

/** Minimal ownership-scoped advice. Source orders/people/prices never arrive here. */
export default function ReturnedBottleChoices({ values, order, disabled, onChange }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState({});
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
  useEffect(() => {
    if (!open) return undefined;
    const c = new AbortController();
    const input = JSON.parse(formulationSignature).wire;
    const ready = isReadyForFinishedMatch(input);
    setState(ready ? { loading: true } : { incomplete: true });
    if (!ready) return () => c.abort();
    request('/finished-matches', {
      body: { values: input, orderId: order?.id || null, expected_version: order?.version || null },
      params: { offset, limit: 10 },
      signal: c.signal,
    }).then((data) => {
      if (!c.signal.aborted) setState({ data });
    }).catch((e) => {
      if (!c.signal.aborted) setState({ error: e.message });
    });
    return () => c.abort();
  }, [open, formulationSignature, order?.version, revision, offset]);
  const choose = (group, unitId) => {
    const others = selections.filter((s) => s.groupIndex !== group.groupIndex);
    onChange(unitId ? [...others, { groupIndex: group.groupIndex, unitId, recipeToken: group.recipeToken }] : others);
    setInvalidated(false);
  };
  return <>
    <button
      type="button"
      className="admin-button admin-button--secondary imm-returned-trigger"
      ref={triggerRef}
      disabled={disabled}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={() => setOpen(true)}
      data-testid="button-imm-returned-products"
    >
      Returned finished products{selections.length > 0 ? ` (${selections.length})` : ''}
    </button>
    {open && <ImmDialog
      title="Returned finished products"
      eyebrow={order?.number}
      description="Choose an available returned finished bottle per suborder, or keep Prepare new. Selections are revalidated at approval."
      onClose={() => setOpen(false)}
      returnFocusRef={triggerRef}
      className="imm-returned-dialog"
      testId="dialog-imm-returned-products"
    >
      <div className="imm-returned-dialog__body" aria-busy={Boolean(state.loading)}>
        {invalidated && <p role="status" className="imm-hint">Order changed — previous bottle choices were cleared.</p>}
        {state.incomplete ? <p className="imm-hint">Complete order details and allergens to check matching returned bottles.</p>
          : state.loading ? <p role="status" className="imm-hint">Checking matching returned bottles…</p>
          : state.error ? <div className="imm-returned-match-unavailable"><span role="alert">Returned-product matching unavailable.</span><button type="button" className="imm-link-btn" disabled={disabled} onClick={() => retry((n) => n + 1)}>Retry suggestions</button></div>
          : <ReturnedBottleMatchList
              data={state.data}
              order={order}
              selections={selections}
              disabled={disabled}
              offset={offset}
              onChoose={choose}
              onPrev={() => setOffset((n) => Math.max(0, n - 10))}
              onNext={() => setOffset((n) => n + 10)}
              onRefresh={() => retry((n) => n + 1)}
            />}
      </div>
      <div className="imm-returned-dialog__actions">
        <button type="button" className="admin-button" onClick={() => setOpen(false)} data-testid="button-imm-returned-done">Done</button>
      </div>
    </ImmDialog>}
  </>;
}
