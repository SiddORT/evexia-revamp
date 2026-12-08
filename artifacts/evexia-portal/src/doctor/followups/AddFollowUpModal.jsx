import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import SearchableControl from '../../components/admin/SearchableControl.jsx';
import useRemoteChoices from '../spotlight/useRemoteChoices.js';
import { newRequestId, kolkataDay, errorText } from '../spotlight/spotlightApi.js';
import {
  FOLLOWUP_MODES, FOLLOWUP_TYPES, FOLLOWUP_DOSAGES,
  createFollowUp, searchFollowUpPatients,
} from './followupsApi.js';
import '../spotlight/spotlight.css';
import './followups.css';

const validDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const validTime = (t) => /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(t);
const pLabel = (p) => `${p.name} · ${p.code}`;

export default function AddFollowUpModal({ initialPatient = null, onClose, onSaved }) {
  const [patient, setPatient] = useState(initialPatient);
  const [date, setDate] = useState(kolkataDay);
  const [time, setTime] = useState('10:00');
  const [mode, setMode] = useState('Call');
  const [type, setType] = useState('Normal');
  const [dosage, setDosage] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const requestIdRef = useRef(newRequestId());
  const titleRef = useRef(null);
  const patients = useRemoteChoices(searchFollowUpPatients, (e) => errorText(e, 'Patients unavailable.'));

  const isItPatient = Boolean(patient?.isItPatient);
  const lockedPatient = Boolean(initialPatient);

  useEffect(() => {
    titleRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape' && !saving) onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [saving, onClose]);

  function handleSelectPatient(id) {
    const picked = patients.items.find((x) => x.id === id) || null;
    setPatient(picked);
    if (!picked?.isItPatient) setDosage('');
    setErrors((e) => ({ ...e, patient: undefined, dosage: undefined }));
    setNotice('');
  }

  function validate() {
    const e = {};
    if (!patient) e.patient = 'Select a patient.';
    if (!validDay(date)) e.date = 'Enter a valid date.';
    if (!validTime(time)) e.time = 'Enter a valid time (HH:MM).';
    if (!FOLLOWUP_MODES.includes(mode)) e.mode = 'Select a mode.';
    if (!FOLLOWUP_TYPES.includes(type)) e.type = 'Select a type.';
    if (isItPatient && dosage && !FOLLOWUP_DOSAGES.includes(dosage)) e.dosage = 'Select a valid dosage.';
    if (notes.trim() && !/[\p{L}\p{N}]/u.test(notes)) e.notes = 'Enter meaningful text, not symbols alone.';
    return e;
  }

  async function handleSubmit(ev) {
    ev.preventDefault();
    if (saving) return;
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      setNotice('Fix highlighted fields.');
      return;
    }
    setSaving(true);
    setNotice('');
    try {
      const record = await createFollowUp({
        requestId: requestIdRef.current,
        patientId: patient.id,
        date,
        time,
        mode,
        type,
        dosage: isItPatient && dosage ? dosage : null,
        notes: notes.trim(),
      });
      onSaved?.(record);
    } catch (err) {
      if (err?.code === 'followup_request_conflict') {
        requestIdRef.current = newRequestId();
      }
      setNotice(errorText(err, 'Follow-up could not be saved.'));
    } finally {
      setSaving(false);
    }
  }

  const err = (k) => errors[k] ? <p className="spot-err" id={`fup-err-${k}`}>{errors[k]}</p> : null;

  return (
    <div className="fup-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose?.(); }}>
      <div className="fup-modal" role="dialog" aria-modal="true" aria-labelledby="fup-modal-title" data-testid="modal-add-followup">
        <div className="fup-modal__head">
          <div>
            <h2 id="fup-modal-title" tabIndex={-1} ref={titleRef}>Add Follow-up</h2>
            <p className="fup-modal__sub">Schedule a follow-up for your assigned patient.</p>
          </div>
          <button type="button" className="fup-modal__close" aria-label="Close Add Follow-up dialog" disabled={saving} onClick={onClose} data-testid="button-close-followup-modal">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={handleSubmit} noValidate data-testid="form-add-followup">
          <fieldset className="fup-form-grid" disabled={saving}>
            <div className="spot-field fup-span">
              <label className="spot-label" htmlFor="fup-patient">Patient <b aria-hidden="true">*</b></label>
              {lockedPatient ? (
                <div className="fup-patient-chip" data-testid="text-followup-locked-patient">
                  <span><strong>{patient.name}</strong> · {patient.code}</span>
                  {isItPatient && <span className="fup-it-tag">IT Patient</span>}
                </div>
              ) : (
                <SearchableControl
                  id="fup-patient"
                  name="patient"
                  label="Patient"
                  value={patient?.id ?? ''}
                  required
                  invalid={Boolean(errors.patient)}
                  selectedLabel={patient ? pLabel(patient) : ''}
                  placeholder="Search assigned patients"
                  disabled={saving}
                  choices={patients.items.map((p) => ({ value: p.id, label: p.isItPatient ? `${pLabel(p)} (IT)` : pLabel(p) }))}
                  onChange={handleSelectPatient}
                  onSearch={patients.search}
                  loading={patients.loading}
                  describedBy={errors.patient ? 'fup-err-patient' : undefined}
                  feedback={patients.error || (patients.loading ? 'Searching…' : patients.cursor ? 'More patients available.' : !patients.items.length ? 'No patients found.' : '')}
                  action={patients.error ? { label: 'Retry', run: patients.retry } : patients.cursor ? { label: 'Load more', run: patients.more, pending: patients.loading } : undefined}
                  testId="select-followup-patient"
                />
              )}
              {err('patient')}
            </div>

            <div className="spot-field">
              <label className="spot-label" htmlFor="fup-date">Date <b aria-hidden="true">*</b></label>
              <input
                id="fup-date"
                type="date"
                className="spot-input"
                value={date}
                required
                onChange={(e) => { setDate(e.target.value); setErrors((x) => ({ ...x, date: undefined })); }}
                aria-invalid={Boolean(errors.date)}
                aria-describedby={errors.date ? 'fup-err-date' : undefined}
                data-testid="input-followup-date"
              />
              {err('date')}
            </div>

            <div className="spot-field">
              <label className="spot-label" htmlFor="fup-time">Time <b aria-hidden="true">*</b></label>
              <input
                id="fup-time"
                type="time"
                className="spot-input"
                value={time}
                required
                onChange={(e) => { setTime(e.target.value); setErrors((x) => ({ ...x, time: undefined })); }}
                aria-invalid={Boolean(errors.time)}
                aria-describedby={errors.time ? 'fup-err-time' : undefined}
                data-testid="input-followup-time"
              />
              {err('time')}
            </div>

            <div className="spot-field">
              <label className="spot-label" htmlFor="fup-mode">Mode <b aria-hidden="true">*</b></label>
              <select
                id="fup-mode"
                className="spot-input"
                value={mode}
                required
                onChange={(e) => { setMode(e.target.value); setErrors((x) => ({ ...x, mode: undefined })); }}
                aria-invalid={Boolean(errors.mode)}
                aria-describedby={errors.mode ? 'fup-err-mode' : undefined}
                data-testid="select-followup-mode"
              >
                {FOLLOWUP_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              {err('mode')}
            </div>

            <div className="spot-field">
              <label className="spot-label" htmlFor="fup-type">Type <b aria-hidden="true">*</b></label>
              <select
                id="fup-type"
                className="spot-input"
                value={type}
                required
                onChange={(e) => { setType(e.target.value); setErrors((x) => ({ ...x, type: undefined })); }}
                aria-invalid={Boolean(errors.type)}
                aria-describedby={errors.type ? 'fup-err-type' : undefined}
                data-testid="select-followup-type"
              >
                {FOLLOWUP_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              {err('type')}
            </div>

            {isItPatient && (
              <div className="spot-field fup-span">
                <label className="spot-label" htmlFor="fup-dosage">Dosage <em>optional · IT patient</em></label>
                <select
                  id="fup-dosage"
                  className="spot-input"
                  value={dosage}
                  onChange={(e) => { setDosage(e.target.value); setErrors((x) => ({ ...x, dosage: undefined })); }}
                  aria-invalid={Boolean(errors.dosage)}
                  aria-describedby={errors.dosage ? 'fup-err-dosage' : undefined}
                  data-testid="select-followup-dosage"
                >
                  <option value="">None</option>
                  {FOLLOWUP_DOSAGES.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                {err('dosage')}
              </div>
            )}

            <div className="spot-field fup-span">
              <label className="spot-label" htmlFor="fup-notes">Notes <em>optional</em></label>
              <textarea
                id="fup-notes"
                className="spot-input"
                rows={3}
                maxLength={4000}
                value={notes}
                onChange={(e) => { setNotes(e.target.value); setErrors((x) => ({ ...x, notes: undefined })); }}
                placeholder="Add follow-up notes…"
                aria-invalid={Boolean(errors.notes)}
                aria-describedby={errors.notes ? 'fup-err-notes' : undefined}
                data-testid="input-followup-notes"
              />
              {err('notes')}
            </div>
          </fieldset>

          {notice && <p className="spot-notice is-warn" role="alert" data-testid="status-followup-form">{notice}</p>}

          <div className="fup-modal__actions">
            <button type="button" className="admin-button admin-button--secondary" disabled={saving} onClick={onClose} data-testid="button-cancel-followup">
              Cancel
            </button>
            <button type="submit" className="admin-button" disabled={saving} data-testid="button-save-followup">
              {saving ? 'Saving…' : 'Save Follow-up'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
