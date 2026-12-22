import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import SearchableControl from '../../components/admin/SearchableControl.jsx';
import useRemoteChoices from '../spotlight/useRemoteChoices.js';
import { errorText, kolkataDay } from '../spotlight/spotlightApi.js';
import { searchFollowUpPatients } from '../followups/followupsApi.js';
import { getEngagement, saveEngagement } from './myDayApi.js';

export default function EngagementDialog({ authorized, patientId: initialId, onClose, onSaved }) {
  const [patientId, setPatientId] = useState(initialId);
  const [chosen, setChosen] = useState(null);
  const [record, setRecord] = useState(null);
  const [response, setResponse] = useState('');
  const [dose, setDose] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const panel = useRef(null);
  const title = useRef(null);
  const responseInput = useRef(null);
  const doseInput = useRef(null);
  const patients = useRemoteChoices(searchFollowUpPatients, (e) => errorText(e, 'Patients unavailable.'));

  useEffect(() => {
    const opener = document.activeElement;
    title.current?.focus();
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []);

  useEffect(() => {
    if (!patientId) return undefined;
    const ctrl = new AbortController();
    setLoading(true); setRecord(null); setError('');
    getEngagement(patientId, ctrl.signal).then((data) => {
      if (ctrl.signal.aborted) return;
      setRecord(data);
      setResponse(data.lastResponseDate || '');
      setDose(data.nextDoseDate || '');
      setLoading(false);
    }).catch((err) => {
      if (ctrl.signal.aborted) return;
      setError(errorText(err, 'Saved dates could not be loaded.'));
      setLoading(false);
    });
    return () => ctrl.abort();
  }, [patientId, attempt]);

  function keys(event) {
    if (event.key === 'Escape' && !saving) { onClose(); return; }
    if (event.key !== 'Tab') return;
    const nodes = [...panel.current.querySelectorAll('button, input')]
      .filter((node) => !node.matches(':disabled') && node.tabIndex >= 0);
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === title.current)) {
      event.preventDefault(); last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault(); first?.focus();
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (saving || !record) return;
    // A half-typed date reads as empty and would otherwise clear the saved value.
    if (responseInput.current.validity.badInput || doseInput.current.validity.badInput) {
      setError('Complete or clear each date.');
      return;
    }
    if (response && response > kolkataDay()) {
      setError('The last response date cannot be in the future.');
      return;
    }
    setSaving(true); setError('');
    try {
      const saved = await saveEngagement(record.patientId, {
        lastResponseDate: response || null,
        nextDoseDate: dose || null,
        expectedVersion: record.version,
      });
      onSaved(saved);
    } catch (err) {
      setError(errorText(err, 'Dates could not be saved.'));
      setSaving(false);
    }
  }

  const host = document.querySelector('.drw') || document.body;
  return createPortal(
    <div className="fup-backdrop" role="presentation" hidden={!authorized}
      onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div className="fup-modal" role="dialog" aria-modal="true" aria-labelledby="myd-dialog-title"
        ref={panel} onKeyDown={keys} data-testid="modal-engagement">
        <div className="fup-modal__head">
          <div>
            <h2 id="myd-dialog-title" tabIndex={-1} ref={title}>Patient dates</h2>
            <p className="fup-modal__sub">Record only what you know. Leave a date empty if it is not recorded.</p>
          </div>
          <button type="button" className="fup-modal__close" aria-label="Close Patient dates dialog" disabled={saving} onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={submit} noValidate>
          <fieldset className="fup-form-grid" disabled={saving}>
            <div className="spot-field fup-span">
              {initialId ? (
                <div className="fup-patient-chip">
                  <span>{record ? <><strong>{record.patientName}</strong> · {record.patientCode}</> : 'Selected patient'}</span>
                </div>
              ) : (
                <>
                  <label className="spot-label" htmlFor="myd-patient">Patient</label>
                  <SearchableControl
                    id="myd-patient"
                    label="Patient"
                    value={patientId || ''}
                    selectedLabel={chosen ? `${chosen.name} · ${chosen.code}` : ''}
                    placeholder="Search assigned patients"
                    disabled={saving}
                    choices={patients.items.map((p) => ({ value: p.id, label: `${p.name} · ${p.code}` }))}
                    onChange={(id) => { setPatientId(id); setChosen(patients.items.find((p) => p.id === id) || null); }}
                    onSearch={patients.search}
                    loading={patients.loading}
                    feedback={patients.error || (patients.loading ? 'Searching…' : patients.cursor ? 'More patients available.' : !patients.items.length ? 'No patients found.' : '')}
                    action={patients.error ? { label: 'Retry', run: patients.retry } : patients.cursor ? { label: 'Load more', run: patients.more, pending: patients.loading } : undefined}
                    testId="select-engagement-patient"
                  />
                </>
              )}
            </div>
            <div className="spot-field">
              <label className="spot-label" htmlFor="myd-response">Last response date</label>
              <input id="myd-response" ref={responseInput} type="date" className="spot-input" max={kolkataDay()}
                disabled={!record} value={response} onChange={(e) => setResponse(e.target.value)} data-testid="input-last-response" />
            </div>
            <div className="spot-field">
              <label className="spot-label" htmlFor="myd-dose">Next dose date</label>
              <input id="myd-dose" ref={doseInput} type="date" className="spot-input"
                disabled={!record} value={dose} onChange={(e) => setDose(e.target.value)} data-testid="input-next-dose" />
            </div>
          </fieldset>
          {record?.notResponding && <p className="myd-note">Marked Not responding. Changing the last response date removes that mark.</p>}
          {loading && <p className="myd-note" role="status">Loading saved dates…</p>}
          {error && <div className="admin-feedback admin-feedback--error myd-dialog-error" role="alert">
            <span>{error}</span>
            {patientId && <button type="button" className="admin-button admin-button--secondary" disabled={saving}
              onClick={() => setAttempt((n) => n + 1)}>Reload saved dates</button>}
          </div>}
          <div className="fup-modal__actions">
            <button type="button" className="admin-button admin-button--secondary" disabled={saving} onClick={onClose}>Cancel</button>
            <button type="submit" className="admin-button" disabled={saving || !record || !authorized} data-testid="button-save-engagement">
              {saving ? 'Saving…' : 'Save dates'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    host,
  );
}
