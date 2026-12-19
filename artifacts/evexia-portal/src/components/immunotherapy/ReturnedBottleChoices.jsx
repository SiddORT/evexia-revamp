import { useEffect, useMemo, useRef, useState } from 'react';
import { orderInput, request } from '../../services/serverImmunotherapy.js';
import { useAdminDateFormatters } from '../admin/adminPreferences.js';

/** Minimal ownership-scoped advice. Source orders/people/prices never arrive here. */
export default function ReturnedBottleChoices({ values, order, disabled, onChange, isNew = false }) {
  const { date, timestamp } = useAdminDateFormatters();
  const [state, setState] = useState({});
  const [revision, retry] = useState(0);
  const [offset, setOffset] = useState(0);
  const [invalidated, setInvalidated] = useState(false);
  const previous = useRef(null);
  const wire = useMemo(() => {
    const input = orderInput(values);
    delete input.finishedSelections;
    // Match reads are independent of prescriptions and remarks, which do not
    // alter formulation. Reference ownership is still checked on the server.
    return { ...input, attachmentIds: [], remarks: '' };
  }, [values]);
  const selections = values.finishedSelections || [];
  const selectionsRef = useRef(selections);
  selectionsRef.current = selections;
  const signature = JSON.stringify({ wire, id: order?.id, version: order?.version });
  const changeRef = useRef(onChange); changeRef.current = onChange;
  useEffect(() => {
    if (previous.current !== null && previous.current !== signature) {
      setOffset(0);
      if (selectionsRef.current.length > 0) {
        changeRef.current([]);
        setInvalidated(true);
      }
    }
    previous.current = signature;
  }, [signature]);
  useEffect(() => {
    const c = new AbortController();
    const input = JSON.parse(signature).wire;
    const ready = input.patientId && input.doctorId && input.mrId && input.dosage &&
      input.histamine !== '' && input.saline !== '' && input.groups?.every((g) => g.items.length);
    setState(ready ? { loading: true } : { incomplete: true });
    if (!ready) return () => c.abort();
    const t = setTimeout(() => {
      request('/finished-matches', { body: { values: input, orderId: order?.id || null, expected_version: order?.version || null },
        params: { offset, limit: 10 }, signal: c.signal }).then((data) => {
        if (!c.signal.aborted) setState({ data });
      }).catch((e) => { if (!c.signal.aborted) setState({ error: e.message }); });
    }, 400);
    return () => { clearTimeout(t); c.abort(); };
  }, [signature, revision, offset]);
  const choose = (group, unitId) => {
    const others = selections.filter((s) => s.groupIndex !== group.groupIndex);
    onChange(unitId ? [...others, { groupIndex: group.groupIndex, unitId, recipeToken: group.recipeToken }] : others);
    setInvalidated(false);
  };
  return <section className={isNew ? 'imm-returned-subsection' : 'imm-section'} aria-label="Returned finished bottle choices">
    <h3>Returned finished products</h3>
    {invalidated && <p role="status" className="imm-hint">Order changed — previous bottle choices were cleared.</p>}
    {state.incomplete ? <p className="imm-hint">Complete order details and allergens to check matching returned bottles.</p>
      : state.loading ? <p role="status" className="imm-hint">Checking matching returned bottles…</p>
      : state.error ? <div className="imm-returned-match-unavailable"><span role="alert">Returned-product matching unavailable.</span><button type="button" className="imm-link-btn" disabled={disabled} onClick={() => retry((n) => n + 1)}>Retry suggestions</button></div>
      : <div className="imm-returned-list">{state.data?.groups.map((g) => {
        const choice = selections.find((s) => s.groupIndex === g.groupIndex);
        return <div className={isNew ? 'imm-returned-card' : 'admin-panel'} key={g.groupIndex}>
          <strong>{order?.groups?.[g.groupIndex]?.id || `SUB ${g.groupIndex + 1}`}</strong>
          {g.state === 'unavailable' ? <p className="imm-hint">{g.reason}</p> : <>
            <label className="imm-field">Preparation choice<select value={choice?.unitId || ''} disabled={disabled} onChange={(e) => choose(g, e.target.value)}>
              <option value="">Prepare new</option>
              {choice && !g.items.some((u) => u.unitId === choice.unitId) && <option value={choice.unitId}>Selected bottle — refresh/revalidation required</option>}
              {g.items.map((u) => <option key={u.unitId} value={u.unitId} disabled={selections.some((s) => s.groupIndex !== g.groupIndex && s.unitId === u.unitId)}>
                Use finished product {u.unitId} · {u.returnedAt ? `returned ${timestamp(u.returnedAt)}` : 'prepared stock; no return event'} · cutoff {date(u.expiryDate)}
              </option>)}
            </select></label>
            <p className="imm-hint">{g.filtered ? `${g.filtered} matching bottle(s). ${offset + 1}–${Math.min(offset + 10, g.filtered)} shown.` : 'No exact match available.'}</p>
          </>}
          {choice && <p role="status" className="imm-hint">Pending selection — verified at approval.</p>}
        </div>;
      })}</div>}
    {state.data && <div className="imm-btn-row imm-returned-actions">
      <button type="button" className="admin-button admin-button--secondary" disabled={disabled || offset === 0} onClick={() => setOffset((n) => Math.max(0, n - 10))}>Previous candidates</button>
      <button type="button" className="admin-button admin-button--secondary" disabled={disabled || !state.data.groups.some((g) => offset + 10 < g.filtered)} onClick={() => setOffset((n) => n + 10)}>More candidates</button>
      <button type="button" className="admin-button admin-button--secondary" disabled={disabled} onClick={() => retry((n) => n + 1)}>Refresh suggestions</button>
    </div>}
  </section>;
}
