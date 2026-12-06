import { useEffect, useRef, useState } from 'react';
import { getAllergen, setAllergenStatus } from '../../../services/stellergoTemplates.js';
import { setNavigationGuard } from '../../../auth/navigationGuard.js';

// One captured operation survives paging/filter changes. Unknown writes remain
// locked until an explicit retry or a review proving the old revision is closed.
export default function useLibraryStatus(onRefresh) {
  const [operation, setOperation] = useState(null);
  const [notice, setNotice] = useState('');
  const busy = useRef(false);
  const unresolved = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => setNavigationGuard(() => {
    if (!unresolved.current) return false;
    setNotice('Resolve the status operation below before leaving. An uncertain save may still apply; review the latest entry or retry only the original operation.');
    return true;
  }), []);
  useEffect(() => {
    const warn = (e) => { if (unresolved.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  async function submit(op) {
    if (busy.current) return;
    busy.current = true; unresolved.current = true;
    setNotice(''); setOperation({ ...op, kind: 'pending' });
    try {
      const saved = await setAllergenStatus(op.id, op.body);
      if (!alive.current) return;
      unresolved.current = false; setOperation(null);
      setNotice(`${saved.name}: ${saved.status === 'active' ? 'Active' : 'Inactive'} saved as revision ${saved.revision}.`);
      onRefresh();
    } catch (e) {
      if (!alive.current) return;
      const kind = e.status === 409 ? 'conflict' : e.ambiguous || !e.status || e.status >= 500 ? 'unknown' : 'error';
      setOperation({ ...op, kind, message: e.message || 'Status could not be saved.' });
    } finally { busy.current = false; }
  }
  function change(entry) {
    if (busy.current || unresolved.current) return;
    submit({ id: entry.id, name: entry.name, body: Object.freeze({
      expected_revision: entry.revision, status: entry.status === 'active' ? 'inactive' : 'active',
    }) });
  }
  async function review() {
    if (busy.current || !operation) return;
    busy.current = true;
    const op = operation;
    setOperation({ ...op, reviewing: true, reviewError: '' });
    try {
      const latest = await getAllergen(op.id);
      if (alive.current) setOperation({ ...op, latest, reviewing: false });
    } catch (e) {
      if (alive.current) setOperation({ ...op, reviewing: false, reviewError: e.message || 'Latest entry could not be loaded.' });
    } finally { busy.current = false; }
  }
  function acknowledge() {
    if (busy.current || !operation) return;
    if (operation.kind !== 'error' && !(operation.latest?.revision > operation.body.expected_revision)) return;
    unresolved.current = false; setOperation(null); onRefresh();
    setNotice('Latest library results requested. Review the current status before choosing another action.');
  }
  const recovery = <>
    {notice && <div className="admin-feedback" role="status">{notice}</div>}
    {operation && <div className={`stg-banner ${operation.kind === 'error' ? 'stg-banner--error' : 'stg-banner--warn'}`}
      role={operation.kind === 'pending' ? 'status' : 'alert'} data-testid="status-library-activation">
      <strong>{operation.name}: {operation.kind === 'pending' ? 'Saving status…' : operation.kind === 'unknown'
        ? 'Status outcome unknown' : operation.kind === 'conflict' ? 'Entry changed' : 'Status not saved'}</strong>
      {operation.kind !== 'pending' && <>
        <span>{operation.message} No automatic retry is made.</span>
        {operation.kind === 'unknown' && <span>The original request may still apply. Load the latest entry or explicitly retry the same status and revision; a committed first attempt makes that retry fail its revision check, not save twice.</span>}
        <div className="stg-actions">
          {operation.kind !== 'error' && <button type="button" className="admin-button admin-button--secondary" disabled={operation.reviewing}
            onClick={review}>{operation.reviewing ? 'Loading…' : 'Load latest for review'}</button>}
          {operation.kind === 'unknown' && <button type="button" className="admin-button admin-button--secondary" disabled={operation.reviewing}
            onClick={() => submit(operation)}>Retry original status save</button>}
          {operation.kind === 'error' && <button type="button" className="admin-button admin-button--secondary" onClick={acknowledge}>Dismiss and refresh</button>}
        </div>
        {operation.reviewError && <span className="stg-err">{operation.reviewError}</span>}
        {operation.latest && <div className="stg-snapshot">
          <p>Latest: {operation.latest.name} · {operation.latest.status === 'active' ? 'Active' : 'Inactive'} · revision {operation.latest.revision}.</p>
          {operation.latest.revision > operation.body.expected_revision
            ? <><p>The captured revision can no longer be written. This read confirms current state, not who made the change.</p>
              <button type="button" className="admin-button admin-button--secondary" disabled={operation.reviewing} onClick={acknowledge}>I reviewed — refresh results</button></>
            : <p>No newer revision is visible. An uncertain request may still be pending; review again or retry only the original operation.</p>}
        </div>}
      </>}
    </div>}
  </>;
  return { change, recovery, locked: !!operation, pendingId: operation?.kind === 'pending' ? operation.id : null };
}
