import { useEffect, useRef, useState } from 'react';
import PhoneInput from './PhoneInput.jsx';
import InfoDisclosure from './InfoDisclosure.jsx';
import PatientLanguageSelect from './PatientLanguageSelect.jsx';
import PatientDoctorSelect from './PatientDoctorSelect.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import useAddressSelection from './useAddressSelection.js';
import { GeographyControl, GeographyLabel, PostalSelection, useAddressCatalogue } from './AddressGeography.jsx';
import { dialCountry, normalizePhone } from '../../services/phoneCountries.js';
import { businessToday, patientAge } from '../../services/serverPatients.js';
import { lookupPatientPIN } from '../../services/serverPatients.js';
import { ADDRESS_TEXT_FIELDS, businessTextErrors, masterNameError, masterLengthErrors, normalizeMasterName, presentMasterFailure } from '../../services/masterValidation.js';
import '../../mr.css';
import '../../patient.css';
import '../../doctor-mr-mapping.css';
import { doctorPatientLanguages, doctorPatientPIN } from '../../services/doctorPatients.js';
import { verifySession } from '../../auth/adminSession.js';

const FIELDS = [
  'name', 'gender', 'phone', 'dialCountry', 'email', 'dateOfBirth', 'doctorId',
  'instructionsLanguage', 'status', 'addressLine1', 'addressLine2',
  'landmark', 'pincode', 'city', 'state', 'country',
];
const OPTIONAL = new Set(['email', 'addressLine2', 'landmark']);
const TABS = [
  { id: 'identity', label: 'Identity & contact', fields: ['name', 'gender', 'phone', 'dialCountry', 'email', 'dateOfBirth'] },
  { id: 'care', label: 'Care & assignment', fields: ['doctorId', 'instructionsLanguage', 'status'] },
  { id: 'address', label: 'Address', fields: ['pincode', 'country', 'state', 'city', 'addressLine1', 'addressLine2'] },
];

function initialValues(patient) {
  return Object.fromEntries(FIELDS.map((key) => [
    key,
    key === 'dialCountry' ? String(patient?.dialCountry ?? 'IN') : key === 'status' ? String(patient?.status ?? 'active')
      : key === 'country' ? String(patient?.country ?? 'India')
        : key === 'dateOfBirth' ? String(patient?.[key] ?? '').slice(0, 10)
          : String(patient?.[key] ?? ''),
  ]));
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00`);
  return !Number.isNaN(date.getTime())
    && date.getFullYear() === Number(value.slice(0, 4))
    && date.getMonth() + 1 === Number(value.slice(5, 7))
    && date.getDate() === Number(value.slice(8, 10));
}

function todayLocal() {
  return businessToday();
}

function ageFromDate(value) {
  return validDate(value) && value <= businessToday() ? String(patientAge(value)) : '';
}

function validate(values, doctorOptional = false) {
  const errors = masterLengthErrors(values, {
    phone: 20, email: 320, instructionsLanguage: 200, addressLine1: 300,
    addressLine2: 300, landmark: 200, pincode: 12, city: 100, state: 100, country: 100,
  });
  Object.assign(errors, businessTextErrors(values, ADDRESS_TEXT_FIELDS));
  const nameError = masterNameError(values.name, 'patient name', { personal: true });
  if (nameError) errors.name = nameError;
  FIELDS.forEach((key) => {
    if (!OPTIONAL.has(key) && !(key === 'doctorId' && doctorOptional) && !values[key].trim()) errors[key] = 'This field is required.';
  });
  const dial = dialCountry(values.dialCountry);
  if (!dial) errors.dialCountry = 'Choose a supported dialing country.';
  if (values.phone && normalizePhone(values.phone, values.dialCountry, 'patient') === null) {
    errors.phone = `Enter a valid national phone number for ${dial?.name || 'the selected country'}.`;
  }
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
    errors.email = 'Enter a valid email address.';
  }
  if (values.dateOfBirth) {
    if (!validDate(values.dateOfBirth)) errors.dateOfBirth = 'Enter a valid date of birth.';
    else if (values.dateOfBirth > businessToday()) errors.dateOfBirth = 'Date of birth cannot be in the future.';
  }
  if (values.pincode && values.country.toLowerCase() === 'india' && !/^[0-9]{6}$/.test(values.pincode)) {
    errors.pincode = 'Enter a 6-digit pincode for India.';
  }
  if (values.gender && !['male', 'female', 'other', 'prefer not to say'].includes(values.gender)) errors.gender = 'Choose a valid gender.';
  if (values.status && !['active', 'inactive'].includes(values.status)) errors.status = 'Choose a valid status.';
  return errors;
}

export default function PatientForm({ patient, blocked = false, onSave, onClose, onRefresh, reconciliationEpoch = 0, doctorCreation = false }) {
  const mappingAccess = useResourceActions('patient_mapping');
  const compactCareHelp = Boolean(patient) && !doctorCreation;
  const [values, setValues] = useState(() => initialValues(patient));
  const [errors, setErrors] = useState({});
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('identity');
  const formRef = useRef(null);
  const tabRefs = useRef([]);
  const pendingFocus = useRef(null);
  const submitting = useRef(false);
  const [uncertainSave, setUncertainSave] = useState(false);
  // Existing unmapped Patients keep detail-only edits possible without remapping.
  const unmapped = Boolean(patient) && !patient.doctorId;
  const doctorChanged = Boolean(patient?.doctorId) && Boolean(values.doctorId) && values.doctorId !== patient.doctorId;
  const mappedFromForm = unmapped && Boolean(values.doctorId);
  const genericUnmap = Boolean(patient?.doctorId) && !values.doctorId;
  const linkChanged = doctorChanged || mappedFromForm;
  // Fresh destination metadata from the Doctor choices; the save waits for it when the link changes.
  const [destination, setDestination] = useState(null);
  const [confirmLink, setConfirmLink] = useState(false);
  // A rejected/uncertain save while the Doctor link changed needs mapping-history review; the draft is kept.
  const [linkReconcile, setLinkReconcile] = useState(false);
  useEffect(() => {
    setLinkReconcile(false);
    setConfirmLink(false);
    setSaveError('');
  }, [reconciliationEpoch]);
  const dest = destination && destination.id === values.doctorId ? destination : null;
  const destReady = Boolean(dest && dest.usable && dest.mrId);
  function onDestination(item) {
    setDestination((old) => {
      if (!old || !item || old.id !== item.id || old.mrId !== item.mrId || old.usable !== item.usable) setConfirmLink(false);
      return item;
    });
  }

  const address = useAddressSelection({ values, onChange: patchAddress, lookupPIN: doctorCreation ? doctorPatientPIN : lookupPatientPIN, editing: Boolean(patient), disabled: blocked || saving });
  const catalogue = useAddressCatalogue(address);
  function patchAddress(patch) {
    setValues((current) => ({ ...current, ...patch }));
    setErrors((current) => ({ ...current, ...Object.fromEntries(Object.keys(patch).map((key) => [key, undefined])) }));
    setSaveError('');
  }

  useEffect(() => {
    if (pendingFocus.current) {
      formRef.current?.elements.namedItem(pendingFocus.current)?.focus();
      pendingFocus.current = null;
    }
  }, [activeTab, errors]);

  function change(key, value) {
    address.change(key, value);
  }

  function handleTabKey(event, index) {
    const next = event.key === 'ArrowRight' ? (index + 1) % TABS.length
      : event.key === 'ArrowLeft' ? (index + TABS.length - 1) % TABS.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    setActiveTab(TABS[next].id);
    tabRefs.current[next]?.focus();
  }

  function renderField(key, label, options = {}) {
    const { type = 'text', placeholder, autoComplete, span, hint, inputMode, selectOptions } = options;
    const id = `patient-${key}`;
    const errorId = `${id}-error`;
    const hintId = `${id}-hint`;
    const pinHelp = doctorCreation && key === 'pincode'
      ? ['6-digit pincode for India.', address.postal.message].filter(Boolean).join(' ') : '';
    const describedBy = [errors[key] && errorId, hint && hintId, pinHelp && 'patient-pin-description', key === 'pincode' && address.postal.message && 'patient-pin-feedback'].filter(Boolean).join(' ') || undefined;
    const fieldLabel = <label className="mr-form__label" htmlFor={id}>
      {label} {!OPTIONAL.has(key) && <span className="mr-form__required" aria-hidden="true">*</span>}
    </label>;
    const shared = {
      id, name: key, className: 'mr-form__control', value: values[key],
      onChange: (event) => change(key, event.target.value),
      'aria-required': !OPTIONAL.has(key),
      'aria-invalid': Boolean(errors[key]),
      'aria-describedby': describedBy,
      required: !OPTIONAL.has(key),
    };
    return (
      <div className={`mr-form__field${span ? ' mr-form__field--wide' : ''}${key === 'phone' ? ' patient-form__phone-field' : ''}`} key={key}>
        {['country', 'state', 'city'].includes(key) ? <GeographyLabel field={key} id={id} label={label}
          required={!OPTIONAL.has(key)} className="mr-form__label" compactHelp={doctorCreation} catalogue={catalogue} address={address} iconRetry />
          : pinHelp ? <InfoDisclosure id="patient-pin-help" title={label} text={pinHelp}>{fieldLabel}</InfoDisclosure> : fieldLabel}
        {pinHelp && <span id="patient-pin-description" hidden>{pinHelp}</span>}
        {['country', 'state', 'city'].includes(key) ? <GeographyControl address={address} catalogue={catalogue}
          field={key} id={id} label={label} required={!OPTIONAL.has(key)} invalid={Boolean(errors[key])}
          describedBy={describedBy} compactHelp={doctorCreation} iconRetry hideEmptyHint /> : selectOptions ? (
          <select {...shared} data-testid={`select-patient-${key}`}>
            <option value="">{placeholder || 'Select an option'}</option>
            {selectOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        ) : key === 'phone' ? (
          <PhoneInput prefix="patient" country={values.dialCountry} onCountryChange={(value) => change('dialCountry', value)}
             countryError={errors.dialCountry} controlClassName="mr-form__control" inputProps={{ ...shared, disabled: saving || blocked, placeholder: 'National phone number', 'data-testid': 'input-patient-phone' }} />
        ) : (
          <input {...shared} type={type} placeholder={placeholder} autoComplete={autoComplete || 'off'}
            inputMode={inputMode} max={type === 'date' ? todayLocal() : undefined}
            data-testid={`input-patient-${key}`} />
        )}
        {hint && <p id={hintId} className="mr-form__hint">{hint}</p>}
        {errors[key] && <p id={errorId} className="mr-form__error" role="alert" data-testid={`error-patient-${key}`}>{errors[key]}</p>}
        {key === 'phone' && errors.dialCountry && <p id="patient-dialCountry-error" className="mr-form__error" role="alert">{errors.dialCountry}</p>}
      </div>
    );
  }

  function sectionHeading(title, id) {
    const heading = <h3 className={`mr-form__section-title${doctorCreation ? ' doctor-patient-help-heading' : ''}`}>{title}</h3>;
    return <div className="mr-form__section-head">
      {doctorCreation ? <InfoDisclosure id={`patient-${id}-required-help`} title={title}
        text="Fields marked * are required">{heading}</InfoDisclosure> : heading}
      {!doctorCreation && id === 'identity' && <p className="mr-form__section-note">Fields marked * are required</p>}
    </div>;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting.current || saving || blocked || linkReconcile || uncertainSave) return;
    const cleaned = Object.fromEntries(FIELDS.map((key) => [key, values[key].trim()]));
    cleaned.name = normalizeMasterName(values.name);
    const nextErrors = validate(cleaned, unmapped || doctorCreation);
    if (address.postal.required) nextErrors.pincode = 'Choose a PIN location or confirm catalogue selection.';
    if (genericUnmap) nextErrors.doctorId = 'Unmapping is not available here. Use Doctor Patient Mapping to review and record an unmap.';
    else if (linkChanged && !destReady) nextErrors.doctorId = 'The new Doctor\u2019s current MR is not confirmed or the Doctor is unavailable. Choose the Doctor again.';
    else if (linkChanged && !confirmLink) nextErrors.doctorId = 'Review and confirm the Doctor and MR change below before saving.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      const first = FIELDS.find((key) => nextErrors[key]);
      pendingFocus.current = first;
      setActiveTab(TABS.find((tab) => tab.fields.includes(first)).id);
      return;
    }
    setSaveError('');
    address.pause();
    submitting.current = true;
    setSaving(true);
    try {
      // FIELDS cleaning drops non-field keys, so the reviewed destination MR is added explicitly (edit only, link changed only).
      const payload = { ...cleaned, phone: normalizePhone(cleaned.phone, cleaned.dialCountry, 'patient') };
      if (doctorCreation) delete payload.doctorId;
      if (patient && linkChanged) payload.expected_mr_id = dest.mrId;
      const result = await onSave(payload);
      if (doctorCreation && result?.ambiguous) setUncertainSave(true);
      if (!result?.success && linkChanged && (result?.status === 409 || result?.status >= 500 || result?.ambiguous || !result?.status)) setLinkReconcile(true);
      if (!result?.success) presentMasterFailure(result, { fields: FIELDS, tabs: TABS, setErrors, setActiveTab, pendingFocus, setMessage: setSaveError, fallback: 'This patient could not be saved. Your draft is preserved.' });
    } catch (error) {
      if (doctorCreation && error?.ambiguous) setUncertainSave(true);
      if (linkChanged && (error?.status === 409 || error?.status >= 500 || error?.ambiguous || !error?.status)) setLinkReconcile(true);
      presentMasterFailure(error, { fields: FIELDS, tabs: TABS, setErrors, setActiveTab, pendingFocus, setMessage: setSaveError, fallback: 'This patient could not be saved. Your draft is preserved.' });
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <form className="mr-form patient-form" ref={formRef} onSubmit={handleSubmit}
      onFocusCapture={(event) => {
        // Native focus scrolling can leave enlarged selects partly below the
        // viewport in Firefox. Keep the entire focused control (and its scroll
        // margin) visible without changing its value or moving keyboard focus.
        if (event.target.matches('input, select, button')) event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }}
      noValidate data-testid="form-patient">
      <div className="mr-form__tabs" role="tablist" aria-label="Patient profile sections">
        {TABS.map((tab, index) => (
          <button key={tab.id} ref={(node) => { tabRefs.current[index] = node; }} type="button"
            id={`patient-tab-${tab.id}`} role="tab" aria-controls={`patient-panel-${tab.id}`}
            aria-selected={activeTab === tab.id} tabIndex={activeTab === tab.id ? 0 : -1}
            className={`mr-form__tab${activeTab === tab.id ? ' mr-form__tab--active' : ''}${tab.fields.some((key) => errors[key]) ? ' mr-form__tab--error' : ''}`}
            onClick={() => setActiveTab(tab.id)} onKeyDown={(event) => handleTabKey(event, index)}
            data-testid={`tab-patient-${tab.id}`}>
            {doctorCreation && tab.id === 'care' ? 'Care' : tab.label}{tab.fields.some((key) => errors[key]) && <span className="mr-form__tab-error" aria-label="Contains errors">!</span>}
          </button>
        ))}
      </div>
      <div className="mr-form__body">
        {doctorCreation && uncertainSave && <p className="mr-form__notice mr-form__notice--error" role="alert">
          The save result is unknown. Your draft is preserved and further saves are paused.
          Return to Patient Master and review saved records before starting another enrollment.
        </p>}
        {blocked && <div className="patient-form__block" role="alert" data-testid="warning-patient-blocked">
          <p>Saving is unavailable while patient records need attention. Refreshing discards changes on this page.</p>
          <button type="button" className="admin-button admin-button--secondary" onClick={onRefresh} data-testid="button-refresh-patient-blocked">Refresh records</button>
        </div>}
        {patient?.assignmentWarnings?.map((warning) => <p className="mr-form__notice" role="alert" key={warning}>{warning}</p>)}
        {saveError && (
          <div className="mr-form__notice mr-form__notice--error" role="alert" data-testid="error-patient-save">
            <p>{saveError}</p>
            {doctorCreation ? <p>{uncertainSave ? 'Saving is paused to avoid duplicate enrollment. Review Patient Master before creating another Patient.' : 'Your draft is preserved. Correct the fields or retry explicitly when the service is available.'}</p> : <>
              <p>Refresh records to review the latest data before trying again. Refreshing discards changes on this page.</p>
              <button type="button" className="admin-button admin-button--secondary" onClick={onRefresh} data-testid="button-refresh-patient-save">Refresh records</button>
            </>}
            {doctorCreation && !uncertainSave && <button type="button" className="admin-button admin-button--secondary"
              onClick={() => verifySession(false, 'doctor')}>Check Doctor session without discarding draft</button>}
          </div>
        )}
        <section className="mr-form__section" id="patient-panel-identity" role="tabpanel" aria-labelledby="patient-tab-identity" tabIndex={0} hidden={activeTab !== 'identity'}>
          {patient && <p className="mr-form__hint">Patient ID: {patient.code}</p>}
          {sectionHeading('Identity & contact', 'identity')}
          <div className="mr-form__grid patient-form__identity-grid">
            {renderField('name', 'Patient name', { placeholder: 'Patient name', autoComplete: 'name' })}
            {renderField('gender', 'Gender', { selectOptions: [{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }, { value: 'other', label: 'Other' }, { value: 'prefer not to say', label: 'Prefer not to say' }] })}
            {renderField('phone', 'Phone No.', { placeholder: '10-digit number', autoComplete: 'tel', inputMode: 'tel' })}
            {renderField('email', 'Email ID', { type: 'email', placeholder: 'name@example.com', autoComplete: 'email' })}
            {renderField('dateOfBirth', 'Date of birth', { type: 'date', autoComplete: 'bday' })}
            <div className="mr-form__field">
              <InfoDisclosure id="patient-age-help" title="Age" text="Calculated automatically; not saved separately." testId="button-patient-age-info">
                <label className="mr-form__label" htmlFor="patient-age">Age</label>
              </InfoDisclosure>
              <input id="patient-age" className="mr-form__control patient-form__age" type="text" value={ageFromDate(values.dateOfBirth)}
                aria-describedby={doctorCreation ? 'patient-age-description' : undefined}
                placeholder="Calculated from date of birth" readOnly data-testid="input-patient-age" />
              {doctorCreation && <span id="patient-age-description" hidden>Calculated automatically; not saved separately.</span>}
            </div>
          </div>
        </section>
        <section className="mr-form__section" id="patient-panel-care" role="tabpanel" aria-labelledby="patient-tab-care" tabIndex={0} hidden={activeTab !== 'care'}>
          {sectionHeading(doctorCreation ? 'Care' : 'Care & assignment', 'care')}
          <div className="mr-form__grid patient-form__care-grid">
            {!doctorCreation && <div className="mr-form__field--wide patient-form__doctor-block">
              <PatientDoctorSelect value={values.doctorId} original={patient?.doctorId} savedName={patient?.doctorName} blocked={blocked || saving || (Boolean(patient) && !mappingAccess.reassign)} error={errors.doctorId}
                compactHelp={compactCareHelp}
                required={!unmapped} placeholder={unmapped ? 'Unmapped — no Doctor' : undefined}
                help={unmapped && !values.doctorId ? 'This Patient is unmapped. Saving other details keeps it unmapped. Use Doctor Patient Mapping to review and record a Doctor assignment.' : undefined}
                onChange={(value) => { if (value !== values.doctorId) setConfirmLink(false); change('doctorId', value); }}
                onSelectItem={onDestination} onResolve={onDestination} />
              {unmapped && <p className="mr-form__notice" role="note" data-testid="text-patient-unmapped">
                Unmapped Patient. {patient.mrName ? <>Retained MR: <strong>{patient.mrName}</strong>{patient.mrUserId ? ` (User ID: ${patient.mrUserId})` : ''}. The MR stays recorded as the last owner until a Doctor is mapped.</> : 'No MR is retained for this Patient.'}
              </p>}
              {linkChanged && <div className="mr-form__notice" role="alert" data-testid="warning-patient-doctor-change">
                <p><strong>{mappedFromForm ? 'Mapping this Patient to a Doctor' : 'Changing the assigned Doctor'}</strong></p>
                <p>Doctor: {unmapped ? 'Unmapped' : `${patient.doctorName || 'Saved Doctor'}${patient.doctorNumber ? ` (${patient.doctorNumber})` : ''}`} {'->'} {dest ? `${dest.name}${dest.doctorNumber ? ` (${dest.doctorNumber})` : ''}` : 'loading current details'}</p>
                <p data-testid="text-patient-form-mr-outcome">MR: {patient.mrName || 'No MR'} {'->'} {!dest ? 'loading current details' : !dest.mrId ? 'No current MR (cannot save)' : dest.mrId === patient.mrId ? `${dest.mrName} (retained)` : dest.mrName}</p>
                {dest && !dest.usable && <p>This Doctor is not available for new assignments. Choose another Doctor.</p>}
                <p>Read access to the Patient and the Patient's documents follows the new Doctor's MR. Saved orders, payments and financial snapshots are not changed. Doctor Patient Mapping supports an optional explanation in history.</p>
                <label className="doctor-mapping__confirm"><input type="checkbox" checked={confirmLink} disabled={!destReady || blocked || saving} onChange={(event) => setConfirmLink(event.target.checked)} data-testid="checkbox-patient-form-confirm-doctor" />
                  I reviewed the old and new Doctor and MR.</label>
              </div>}
              {linkReconcile && <div className="mr-form__notice mr-form__notice--error" role="alert" data-testid="warning-patient-link-reconcile">
                <p>The Doctor change was not confirmed: the Patient, the Doctor or the Doctor's MR may have changed, or the result is unknown. Your draft is kept and saving is paused.</p>
                <p>Use the current-record reload and assignment-history controls above to reconcile without discarding your draft, then review the Doctor and MR again.</p>
                <a className="doctor-master__text-button" href="/admin/masters/doctor-patient-mapping" target="_blank" rel="noreferrer" data-testid="link-patient-link-reconcile-history">Open Doctor Patient Mapping</a>
              </div>}
              {genericUnmap && <p className="mr-form__notice" role="alert">This form cannot unmap a Patient. Use Doctor Patient Mapping.</p>}
              <a className="doctor-master__text-button" href="/admin/masters/doctor-patient-mapping" target="_blank" rel="noreferrer" data-testid="link-patient-mapping">Open Doctor Patient Mapping</a>
            </div>}
            <PatientLanguageSelect value={values.instructionsLanguage} original={patient?.instructionsLanguage}
              compactHelp={doctorCreation || compactCareHelp}
              loadChoices={doctorCreation ? doctorPatientLanguages : undefined}
              blocked={blocked || saving} error={errors.instructionsLanguage}
              onChange={(value) => change('instructionsLanguage', value)} />
            {renderField('status', 'Status', { selectOptions: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }] })}
          </div>
        </section>
        <section className="mr-form__section" id="patient-panel-address" role="tabpanel" aria-labelledby="patient-tab-address" tabIndex={0} hidden={activeTab !== 'address'}>
          {sectionHeading('Address', 'address')}
          <div className="mr-form__grid patient-form__address-grid">
            <div className="patient-form__pincode-row">
              {renderField('pincode', 'Pincode', { placeholder: '6-digit pincode for India', inputMode: 'numeric', autoComplete: 'postal-code' })}
            </div>
            <PostalSelection address={address} prefix="patient" fieldClass="mr-form__field patient-form__pin-choices" compactHelp={doctorCreation} />
            <div className="mr-form__geography-row">
              {renderField('country', 'Country', { placeholder: 'Country', autoComplete: 'country-name' })}
              {renderField('state', 'State', { placeholder: 'State', autoComplete: 'address-level1' })}
              {renderField('city', 'City', { placeholder: 'City', autoComplete: 'address-level2' })}
            </div>
            {renderField('addressLine1', 'Address line 1', { placeholder: 'Street address', span: true, autoComplete: 'address-line1' })}
            {renderField('addressLine2', 'Address line 2', { placeholder: 'Apartment, suite or area', span: true, autoComplete: 'address-line2' })}
          </div>
        </section>
      </div>
      <div className="mr-form__footer">
        {patient && <span className="mr-form__footer-note">Saved securely to the shared Patient directory.</span>}
        <div className="mr-form__actions">
          <button type="button" className="admin-button admin-button--secondary" onClick={onClose} disabled={saving} data-testid="button-cancel-patient">Cancel</button>
          <button type="submit" className="admin-button" disabled={saving || blocked || uncertainSave || linkReconcile || genericUnmap || (linkChanged && (!destReady || !confirmLink))} data-testid="button-save-patient">
            {saving ? 'Saving…' : patient ? 'Save changes' : 'Add patient'}
          </button>
        </div>
      </div>
    </form>
  );
}