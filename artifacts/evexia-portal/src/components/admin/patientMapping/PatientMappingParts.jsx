import { useEffect, useRef, useState } from 'react';
import Dialog from '../Dialog.jsx';
import PatientDoctorSelect from '../PatientDoctorSelect.jsx';
import { formatAdminTimestamp } from '../adminPreferences.js';
import { patientAssignmentHistory } from '../../../services/serverPatients.js';
import { REASON_MAX, person } from '../doctorMapping/MappingParts.jsx';

export const doctorText = (row) => row?.doctorId ? `${row.doctorName || 'Unnamed Doctor'}${row.doctorNumber ? ` (${row.doctorNumber})` : ''}` : 'Unmapped';
export const mrText = (row) => row?.mrId || row?.mrName ? `${row.mrName || 'Unnamed MR'}${row.mrUserId ? ` (${row.mrUserId})` : ''}` : 'No MR';

const TITLES = { map: 'Map Patient to a Doctor', change: 'Change Patient Doctor', unmap: 'Unmap Patient from Doctor' };

// Review dialog for one Patient. `current` is freshly loaded detail; `listed` is the row the admin clicked.
export function AssignmentDialog({ mode, listed, current, loadError, onRetryLoad, draft, onDraft, pending, error, saveBlocked, onConfirm, onClose, returnFocusRef }) {
  const [touched, setTouched] = useState(false);
  // Destination metadata must be re-read from the server in this dialog session; stale draft metadata never passes.
  const [fresh, setFresh] = useState(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const loading = !current && !loadError;
  function hydrate(item) {
    setFresh(item);
    const old = draftRef.current;
    if (!item || item.id !== old.doctorId) return;
    const mrMoved = (old.doctor?.mrId || null) !== (item.mrId || null) || (old.doctor?.usable ?? null) !== item.usable;
    onDraft({ ...old, doctor: item, reviewed: mrMoved ? false : old.reviewed });
  }
  const choice = fresh && fresh.id === draft.doctorId ? fresh : null;
  const choicePending = mode !== 'unmap' && draft.doctorId && !choice;
  const sameDoctor = mode !== 'unmap' && current && draft.doctorId && draft.doctorId === current.doctorId;
  const modeMismatch = current && ((mode === 'map' && current.doctorId) || (mode !== 'map' && !current.doctorId));
  const reasonLength = draft.reason.trim().length;
  const reasonError = reasonLength > REASON_MAX ? `Keep the reason within ${REASON_MAX} characters.` : '';
  const targetError = mode === 'unmap' ? '' : !draft.doctorId ? 'Choose the Doctor.' : sameDoctor ? 'This Patient is already mapped to this Doctor.'
    : !choice ? 'Current details for this Doctor are still loading or unavailable. Search and choose the Doctor again.'
      : !choice.usable ? 'This Doctor is not available for new assignments.' : !choice.mrId ? 'This Doctor has no current MR. Choose another Doctor.' : '';
  const ready = current && !modeMismatch && (mode === 'unmap' || Boolean(choice && choice.id === draft.doctorId && choice.usable && choice.mrId)) && !targetError && !reasonError && draft.reviewed && (mode !== 'unmap' || draft.confirmUnmap) && !saveBlocked;
  const newMR = mode === 'unmap' ? null : choice ? { id: choice.mrId, name: choice.mrName } : null;
  const mrChanges = newMR && current && (newMR.id || null) !== (current.mrId || null);
  return <Dialog returnFocusRef={returnFocusRef} title={`${TITLES[mode]} · ${listed.name}`} eyebrow={listed.code ? `Patient ${listed.code}` : 'Review assignment'} onClose={onClose} dismissDisabled={pending}
    description="Review the previous and new Doctor and the MR outcome before confirming. The server re-checks the Patient version. Saved orders, payments and financial snapshots are not changed."
    footer={<><button type="button" className="admin-button admin-button--secondary" disabled={pending} onClick={onClose} data-testid="button-cancel-patient-assignment">Keep draft and close</button>
      <button type="button" className={`admin-button${mode === 'unmap' ? ' patient-mapping__danger' : ''}`} disabled={!ready || pending} onClick={() => { setTouched(true); if (ready) onConfirm(current, mode === 'unmap' ? null : choice); }} data-testid="button-confirm-patient-assignment">
        {pending ? 'Saving…' : mode === 'unmap' ? 'Unmap Patient' : mode === 'map' ? 'Map Patient' : 'Change Doctor'}</button></>}>
    <div className="doctor-mapping__dialog">
      {loading ? <div className="doctor-mapping__skeleton" role="status" aria-label="Loading current Patient record"><span /><span /></div>
        : loadError ? <div className="admin-feedback admin-feedback--error" role="alert">{loadError} <button type="button" className="doctor-master__text-button" onClick={onRetryLoad} data-testid="button-retry-patient-current">Retry</button></div>
          : <>
                        {modeMismatch && <p className="admin-feedback admin-feedback--error" role="alert">{mode === 'map' ? 'This Patient is already mapped. Close and use Change Doctor.' : 'This Patient is now unmapped. Close and use Map to Doctor.'}</p>}
            {saveBlocked && <p className="admin-feedback admin-feedback--error" role="alert">Saving is paused until you reload current records and review this Patient's assignment history. Your draft is kept.</p>}
            {mode !== 'unmap' && <div className="doctor-mapping__field">
              <PatientDoctorSelect id="patient-mapping-doctor" label="New Doctor" value={draft.doctorId} original={current.doctorId} savedName={current.doctorName} blocked={pending}
                error={touched ? targetError : ''} testId="select-patient-mapping-doctor"
                onChange={(doctorId) => onDraft({ ...draftRef.current, doctorId, reviewed: false })} onResolve={hydrate}
                onSelectItem={(doctor) => { setFresh(doctor); onDraft({ ...draftRef.current, doctorId: doctor.id, doctor, reviewed: false }); }} />
              {choicePending && <p className="doctor-mapping__hint" role="status" data-testid="status-patient-mapping-doctor-loading">Loading the selected Doctor's current MR. Saving stays disabled until it is confirmed.</p>}
              {sameDoctor && <p className="doctor-mapping__hint" role="status">Already mapped to this Doctor. No change would be recorded.</p>}
            </div>}
            <div className="doctor-mapping__review" role="region" aria-label="Assignment review" tabIndex={0}>
              <table className="doctor-mapping__review-table" data-testid="table-patient-assignment-review"><thead><tr><th scope="col" /><th scope="col">Previous</th><th scope="col">New</th></tr></thead>
                <tbody>
                  <tr><th scope="row">Doctor</th><td>{doctorText(current)}</td><td>{mode === 'unmap' ? 'Unmapped' : choice ? person(choice, 'doctorNumber') : draft.doctorId ? 'Selected Doctor' : '—'}</td></tr>
                  <tr><th scope="row">MR</th><td>{mrText(current)}</td><td data-testid="text-patient-mr-outcome">{mode === 'unmap' ? <>Retained: {mrText(current)}</>
                    : !newMR ? '—' : mrChanges ? <strong>Changes to {newMR.name || 'Missing MR'}</strong> : <>Retained: {mrText(current)}</>}</td></tr>
                </tbody></table>
            </div>
            <ul className="doctor-mapping__effects" data-testid="text-patient-assignment-effects">
              {mode === 'unmap' ? <>
                <li>The Patient has no Doctor after this save.</li>
                <li>The previous MR ({mrText(current)}) keeps existing read access to this Patient and the Patient's documents. No other MR gains access.</li>
                <li>No new Doctor-dependent order can be placed for this Patient until it is mapped to a Doctor again.</li>
              </> : <>
                <li>{mrChanges ? "The Patient's MR changes to the new Doctor's MR in the same save." : "The Patient's MR stays the same."}</li>
                <li>Read access to the Patient and the Patient's documents follows the new Doctor's MR{newMR ? ` (${newMR.name || 'MR'})` : ''}. Document details themselves are not edited.</li>
              </>}
              <li>Saved orders, payments and financial snapshots are not changed.</li>
              <li>The change is recorded in this Patient's assignment history.</li>
            </ul>
            <div className="doctor-mapping__field">
              <label className="doctor-mapping__label" htmlFor="patient-mapping-reason">Reason (optional)</label>
              <textarea id="patient-mapping-reason" className="doctor-mapping__textarea" rows={3} maxLength={REASON_MAX} value={draft.reason} aria-describedby="patient-mapping-reason-hint"
                aria-invalid={Boolean(reasonError)} onChange={(event) => onDraft({ ...draft, reason: event.target.value })} data-testid="input-patient-mapping-reason" />
              <p id="patient-mapping-reason-hint" className="doctor-mapping__hint">Recorded permanently in assignment history. {reasonLength}/{REASON_MAX}</p>
            </div>
            {mode === 'unmap' && <label className="doctor-mapping__confirm"><input type="checkbox" checked={Boolean(draft.confirmUnmap)} onChange={(event) => onDraft({ ...draft, confirmUnmap: event.target.checked })} data-testid="checkbox-confirm-unmap" />
              I understand this Patient will have no Doctor until mapped again.</label>}
            <label className="doctor-mapping__confirm"><input type="checkbox" checked={Boolean(draft.reviewed)} onChange={(event) => onDraft({ ...draft, reviewed: event.target.checked })} data-testid="checkbox-patient-assignment-reviewed" />
              I reviewed the previous and new Doctor and the MR outcome.</label>
          </>}
      {error && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="error-patient-assignment">{error}</div>}
    </div>
  </Dialog>;
}

const KIND = { baseline: 'Opening baseline', initial: 'Initial assignment', map: 'Mapped to Doctor', change: 'Doctor changed', unmap: 'Unmapped', owner: 'MR owner change' };

export function PatientHistoryDialog({ patient, onClose, onLoaded, returnFocusRef }) {
  const [state, setState] = useState({ items: [], total: 0, loading: true, error: '' });
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const limit = 20;
  useEffect(() => {
    const controller = new AbortController();
    setState((old) => ({ ...old, loading: true, error: '' }));
    patientAssignmentHistory(patient.id, { limit, offset }, controller.signal)
      .then((result) => { if (controller.signal.aborted) return; setState({ items: result.items || [], total: result.total || 0, loading: false, error: '' }); onLoaded?.(patient.id); })
      .catch((cause) => { if (!controller.signal.aborted) setState({ items: [], total: 0, loading: false, error: cause.message || 'History could not be loaded.' }); });
    return () => controller.abort();
    // onLoaded is a notification only; re-running on its identity would refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.id, offset, revision]);
  return <Dialog returnFocusRef={returnFocusRef} title={`Assignment history · ${patient.name}`} eyebrow={patient.code ? `Patient ${patient.code}` : 'Patient'} className="doctor-mapping__history-dialog"
    description="Append-only record of Doctor and MR changes, newest first. Names are kept as they were when recorded." onClose={onClose}
    footer={<button type="button" className="admin-button admin-button--secondary" onClick={onClose} data-testid="button-close-patient-history">Close</button>}>
    {state.loading ? <div className="doctor-mapping__skeleton" role="status" aria-label="Loading history"><span /><span /><span /></div>
      : state.error ? <div className="admin-feedback admin-feedback--error" role="alert">{state.error} <button type="button" className="doctor-master__text-button" onClick={() => setRevision((n) => n + 1)} data-testid="button-retry-patient-history">Retry</button></div>
        : !state.items.length ? <p className="doctor-mapping__hint" role="status">No assignment events are recorded yet.</p>
          : <ol className="doctor-mapping__timeline" data-testid="list-patient-assignment-history">{state.items.map((event) => {
            const d = event.details || {};
            return <li key={event.id} className={`doctor-mapping__event doctor-mapping__event--${event.kind}`} data-testid={`patient-history-event-${event.id}`}>
              <div className="doctor-mapping__event-head"><strong>{KIND[event.kind] || event.kind}</strong><time dateTime={event.recordedAt}>{event.kind === 'baseline' ? 'Recorded ' : ''}{formatAdminTimestamp(event.recordedAt)}</time></div>
              {event.kind === 'baseline' && <p className="doctor-mapping__hint">Current state captured when history began. Original assignment date and reason are unknown.</p>}
              <dl className="doctor-mapping__event-body">
                <div><dt>Previous Doctor</dt><dd>{d.previousDoctor ? person(d.previousDoctor) : event.kind === 'baseline' ? 'Unknown' : 'None'}</dd></div>
                <div><dt>New Doctor</dt><dd>{d.newDoctor ? person(d.newDoctor) : 'Unmapped'}</dd></div>
                <div><dt>Previous MR</dt><dd>{d.previousMR ? person(d.previousMR) : event.kind === 'baseline' ? 'Unknown' : 'None'}</dd></div>
                <div><dt>New MR</dt><dd>{d.newMR ? person(d.newMR) : 'None'}{d.previousMR && d.newMR && d.previousMR.id === d.newMR.id ? ' (retained)' : ''}</dd></div>
                <div><dt>Recorded by</dt><dd>{d.actor?.name || 'System'}</dd></div>
                <div><dt>Reason</dt><dd>{d.reason || '—'}</dd></div>
              </dl>
            </li>;
          })}</ol>}
    {state.total > limit && <nav className="doctor-mapping__pager" aria-label="History pages"><button type="button" className="admin-button admin-button--secondary" disabled={offset === 0 || state.loading} onClick={() => setOffset(Math.max(0, offset - limit))} data-testid="button-patient-history-newer">Newer</button>
      <span role="status">{offset + 1}–{Math.min(offset + limit, state.total)} of {state.total}</span>
      <button type="button" className="admin-button admin-button--secondary" disabled={offset + limit >= state.total || state.loading} onClick={() => setOffset(offset + limit)} data-testid="button-patient-history-older">Older</button></nav>}
  </Dialog>;
}
