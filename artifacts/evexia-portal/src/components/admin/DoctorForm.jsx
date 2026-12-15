import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import DoctorMRSelect from './DoctorMRSelect.jsx';
import { defaultLocationPatch, derivedLocationOf, resolveDoctorLocationState } from './doctorLocationDefaults.js';
import { useResourceActions } from '../../auth/useMasterActions.js';
import MRReferenceSelect from './MRReferenceSelect.jsx';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import InfoDisclosure from './InfoDisclosure.jsx';
import Dialog from './Dialog.jsx';
import { person } from './doctorMapping/MappingParts.jsx';
import PhoneInput from './PhoneInput.jsx';
import useAddressSelection from './useAddressSelection.js';
import { GeographyControl, GeographyLabel, PostalSelection, useAddressCatalogue } from './AddressGeography.jsx';
import { dialCountry, normalizePhone } from '../../services/phoneCountries.js';
import { checkDoctorEmail, DOCTOR_EMAIL_CONFLICT, doctorMRChoices, doctorTerritoryChoices, lookupDoctorPIN } from '../../services/serverDoctors.js';
import { discountRate, roundRate } from '../../services/rates.js';
import { ADDRESS_TEXT_FIELDS, businessTextErrors, masterNameError, masterLengthErrors, normalizeMasterName, presentMasterFailure } from '../../services/masterValidation.js';
import '../../doctor-form.css';
import './territory.css';
import '../../doctor-mr-mapping.css';

const FIELDS = [
  'name', 'phone', 'dialCountry', 'alternatePhone', 'email', 'website', 'dateOfJoining',
  'registrationNumber', 'qualification', 'clinicName', 'zoneId', 'hqId', 'areaId', 'mrId', 'invoiceType',
  'gstNumber', 'drugLicenceNumber', 'orderDiscount', 'daysLimit', 'paymentLimit',
  'status', 'pincode', 'country', 'state', 'city', 'addressLine1', 'addressLine2', 'landmark', 'contactRequirement',
];
const ERROR_FIELDS = FIELDS.filter((key) => key !== 'contactRequirement');
const REQUIRED = new Set([
  'name', 'registrationNumber', 'qualification', 'mrId', 'invoiceType',
  'status', 'addressLine1', 'pincode', 'city', 'state', 'country',
]);
const TABS = [
  { id: 'identity', label: 'Identity & contact', fields: ['name', 'phone', 'dialCountry', 'alternatePhone', 'email', 'website', 'dateOfJoining', 'registrationNumber', 'qualification'] },
  { id: 'clinic', label: 'Clinic & assignment', fields: ['clinicName', 'zoneId', 'hqId', 'areaId', 'mrId', 'status'] },
  { id: 'commercial', label: 'Commercial details', fields: ['invoiceType', 'gstNumber', 'drugLicenceNumber', 'orderDiscount', 'daysLimit', 'paymentLimit'] },
  { id: 'address', label: 'Address', fields: ['pincode', 'country', 'state', 'city', 'addressLine1', 'addressLine2'] },
];
const FIELD_INFO = {
  orderDiscount: 'Enter a percentage from 0 to 100. Values are rounded to two decimal places on save.',
  phone: 'Select the phone country and enter its national number. The country selection is saved and also applies to the alternate phone.',
  daysLimit: 'Inherited from the assigned MR. Unpaid orders at or beyond this age block new orders; 0 disables the limit. Edit it in MR Master.',
  paymentLimit: 'Saved for reference on this Doctor profile. New orders check the assigned MR’s Payment Limit instead.',
  gstNumber: 'Required only for GST invoices. Use a 15-character GSTIN for Indian addresses.',
  pincode: 'A complete Indian PIN fills City, State and Country. Multiple matches require selection. Later address changes cancel pending lookup.',
};

function initialValues(doctor) {
  return Object.fromEntries(FIELDS.map((key) => [
    key,
    key === 'contactRequirement' ? (doctor?.contactRequirement || 'optional')
      : key === 'country' ? (doctor?.country ?? 'India')
      : key === 'status' ? (doctor?.status || 'active')
      : key === 'invoiceType' ? (doctor?.invoiceType || 'normal')
        : key === 'dialCountry' ? (doctor?.dialCountry || 'IN')
          : key === 'dateOfJoining' ? String(doctor?.[key] ?? '').slice(0, 10)
            : String(doctor?.[key] ?? ''),
  ]));
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(year, month - 1, day);
  return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day;
}

function validate(values) {
  const errors = masterLengthErrors(values, {
    phone: 20, alternatePhone: 20, email: 320, website: 2048, registrationNumber: 100,
    qualification: 200, clinicName: 200, gstNumber: 20, drugLicenceNumber: 100,
    pincode: 12, addressLine1: 300, addressLine2: 300, landmark: 200,
    country: 100, state: 100, city: 100,
  });
  Object.assign(errors, businessTextErrors(values, [...ADDRESS_TEXT_FIELDS, 'qualification', 'clinicName']));
  const nameError = masterNameError(values.name, 'doctor name', { personal: true });
  if (nameError) errors.name = nameError;
  for (const key of REQUIRED) if (!values[key]?.trim()) errors[key] = 'This field is required.';
  if (!values.phone.trim() && !values.email.trim()) {
    errors.phone = errors.email = 'Enter either a phone number or an email address.';
  }
  const dial = dialCountry(values.dialCountry);
  if (!dial) errors.dialCountry = 'Choose a supported country code.';
  if (values.phone && dial && normalizePhone(values.phone, values.dialCountry) === null) {
    errors.phone = `Enter a valid phone number for ${dial.name}.`;
  }
  if (values.alternatePhone && dial && normalizePhone(values.alternatePhone, values.dialCountry) === null) {
    errors.alternatePhone = `Enter a valid alternate phone number for ${dial.name}.`;
  }
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errors.email = 'Enter a valid email address.';
  if (values.website) {
    try {
      const url = new URL(values.website);
      if (!/^https?:\/\//i.test(values.website) || !['http:', 'https:'].includes(url.protocol)
          || !url.hostname || url.username || url.password || /[\s\\]/u.test(values.website)) throw new Error();
    } catch { errors.website = 'Use a complete http:// or https:// website without credentials.'; }
  }
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  if (values.dateOfJoining && (!validDate(values.dateOfJoining) || values.dateOfJoining > today)) {
    errors.dateOfJoining = 'Enter a valid joining date that is not in the future.';
  }
  if (values.pincode && values.country.toLocaleLowerCase() === 'india' && !/^\d{6}$/.test(values.pincode)) {
    errors.pincode = 'Enter a 6-digit Indian pincode.';
  } else if (values.pincode && !/^[a-zA-Z0-9][a-zA-Z0-9 -]{1,11}$/.test(values.pincode)) {
    errors.pincode = 'Enter a valid postal code.';
  }
  if (values.invoiceType && !['normal', 'gst', 'detailed'].includes(values.invoiceType)) errors.invoiceType = 'Choose a valid invoice type.';
  if (values.invoiceType === 'gst' && !values.gstNumber.trim()) errors.gstNumber = 'GST number is required for GST invoices.';
  if (values.gstNumber && values.country.toLocaleLowerCase() === 'india' && !/^[0-9A-Z]{15}$/i.test(values.gstNumber.trim())) {
    errors.gstNumber = 'Enter a 15-character GSTIN.';
  } else if (values.gstNumber && values.country.toLocaleLowerCase() !== 'india' && !/^[A-Za-z0-9 -]{5,20}$/.test(values.gstNumber)) {
    errors.gstNumber = 'Enter a GST number with 5–20 letters, digits, spaces or hyphens.';
  }
  if (values.orderDiscount) {
    try { discountRate(values.orderDiscount); }
    catch { errors.orderDiscount = 'Enter a discount from 0 to 100 with up to 6 source decimal places; rounded half-up to two on save.'; }
  }
  if (values.daysLimit && (!/^\d+$/.test(values.daysLimit) || Number(values.daysLimit) > 2147483647)) {
    errors.daysLimit = 'Enter a whole number from 0 to 2147483647.';
  }
  if (values.paymentLimit && (!/^\d{1,13}(\.\d{1,2})?$/.test(values.paymentLimit))) {
    errors.paymentLimit = 'Enter a non-negative amount with up to 13 integer digits and 2 decimal places.';
  }
  if (values.status && !['active', 'inactive'].includes(values.status)) errors.status = 'Choose a valid status.';
  return errors;
}

const LOCATION = ['zoneId', 'hqId', 'areaId'];
const territoryDisabled = (item, saved) => item.deleted || (item.status !== 'active' && item.id !== saved);

export default function DoctorForm({ doctor, records = [], mrs = [], fixedMR = null, onDraftChange, blocked = false, onSave, onClose, onRefresh }) {
  const mappingAccess = useResourceActions('doctor_mapping');
  const canAutoFillLocation = !doctor || mappingAccess.area;
  const hasSavedLocation = Boolean(doctor?.zoneId || doctor?.hqId || doctor?.areaId);
  const initialMRId = String(fixedMR?.id ?? doctor?.mrId ?? '');
  const initialMR = fixedMR || (doctor?.mrId ? mrs.find((mr) => String(mr.id) === String(doctor.mrId)) : null);
  const initialLocation = canAutoFillLocation && !hasSavedLocation ? defaultLocationPatch(initialMR) : null;
  const locationTouched = useRef(false);
  const [values, setValues] = useState(() => ({
    ...initialValues(doctor),
    ...(fixedMR ? { mrId: String(fixedMR.id) } : {}),
    ...(initialLocation || {}),
  }));
  const [baseline, setBaseline] = useState(() => ({
    ...initialValues(doctor),
    ...(fixedMR ? { mrId: String(fixedMR.id) } : {}),
    ...(initialLocation || {}),
  }));
  const [hydratedMRs, setHydratedMRs] = useState([]);
  const [inheritedPolicy, setInheritedPolicy] = useState(null);
  const [policyRevision, setPolicyRevision] = useState(0);
  const policyLoading = Boolean(values.mrId) && inheritedPolicy?.mrId !== values.mrId;
  useEffect(() => {
    if (!values.mrId) return undefined;
    const controller = new AbortController();
    setInheritedPolicy(null);
    doctorMRChoices({ include_saved: values.mrId, limit: 1 }, controller.signal).then((result) => {
      const selected = result.items.find((item) => item.id === values.mrId);
      if (controller.signal.aborted) return;
      setInheritedPolicy({ mrId: values.mrId, days: selected?.doctorDaysLimit });
      if (selected) {
        setHydratedMRs((old) => [selected, ...old.filter((row) => row.id !== selected.id)]);
        const derived = canAutoFillLocation && !locationTouched.current ? defaultLocationPatch(selected) : null;
        if (derived) {
          setValues((current) => (current.mrId === selected.id && !current.zoneId && !current.hqId && !current.areaId)
            ? { ...current, ...derived }
            : current);
          if (!hasSavedLocation && String(selected.id) === initialMRId) {
            setBaseline((current) => (!current.zoneId && !current.hqId && !current.areaId)
              ? { ...current, ...derived }
              : current);
          }
        }
      }
    }).catch(() => { if (!controller.signal.aborted) setInheritedPolicy({ mrId: values.mrId, days: null }); });
    return () => controller.abort();
  }, [values.mrId, policyRevision, canAutoFillLocation, hasSavedLocation, initialMRId]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setPolicyRevision((n) => n + 1); };
    const timer = window.setInterval(refresh, 45000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  const confirm = usePlatformConfirm();
  const selectedMR = [...hydratedMRs, ...mrs].find((mr) => String(mr.id) === values.mrId);
  const { requiredLevels, locationChanged, locationRequired, partialAutoFillUnchanged, submittedLocation } = resolveDoctorLocationState({
    doctor, fixedMR, selectedMR, values, baseline,
  });
  async function changeLevel(key, next) {
    if (next === values[key]) return;
    const descendants = LOCATION.slice(LOCATION.indexOf(key) + 1).filter((child) => values[child]);
    const owner = !fixedMR && Boolean(values[key]) && values.mrId;
    if (descendants.length || owner) {
      const parts = [...descendants.map((child) => child === 'hqId' ? 'HQ' : 'Area'), ...(owner ? ['assigned MR'] : [])];
      const ok = await confirm(`Changing the ${key === 'zoneId' ? 'Zone' : key === 'hqId' ? 'HQ' : 'Area'} clears the selected ${parts.join(', ')} because ${parts.length === 1 ? 'it' : 'they'} may no longer match this location. Cancel keeps every current selection.`, { actionLabel: 'Change and clear' });
      if (!ok) return;
    }
    locationTouched.current = true;
    const patch = { [key]: next };
    for (const child of LOCATION.slice(LOCATION.indexOf(key) + 1)) patch[child] = '';
    if (owner) patch.mrId = '';
    patchAddress(patch);
  }
  const zoneReq = (_, params, signal) => doctorTerritoryChoices('zones', params, signal);
  const hqReq = (_, params, signal) => doctorTerritoryChoices('headquarters', { ...params, zoneId: values.zoneId }, signal);
  const areaReq = (_, params, signal) => doctorTerritoryChoices('areas', { ...params, zoneId: values.zoneId, hqIds: [values.hqId] }, signal);
  function renderLevel(key, label, kind, request, parentReady, savedName, hint) {
    const levelRequired = locationRequired && requiredLevels.includes(key);
    return <div className="doctor-form__field" key={key}>
      <label className="doctor-form__label" htmlFor={`doctor-${key}`}>{label} {levelRequired && <span className="doctor-form__required" aria-hidden="true">*</span>}</label>
      <MRReferenceSelect key={`${key}-${values.zoneId}-${key === 'areaId' ? values.hqId : ''}`} id={`doctor-${key}`} name={key} kind={kind} label={label} value={values[key]}
        savedName={savedName} onChange={(next) => changeLevel(key, next)}
        requestChoices={request} placeholder={parentReady ? `Select ${label}` : hint} required={levelRequired} disabled={!parentReady || saving || blocked || (Boolean(doctor) && !mappingAccess.area)}
        isDisabled={territoryDisabled} invalid={Boolean(errors[key])} describedBy={errors[key] ? `doctor-${key}-error` : undefined}
        emptyGuidance={`No ${label} choices are available here.`} testId={`select-doctor-${key}`} />
      {errors[key] && <p id={`doctor-${key}-error`} className="doctor-form__error" role="alert">{errors[key]}</p>}
    </div>;
  }
  const [errors, setErrors] = useState({});
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [mrReview, setMrReview] = useState(null);
  const [reconcileBlocked, setReconcileBlocked] = useState(false);
  useEffect(() => {
    onDraftChange?.({ dirty: JSON.stringify(values) !== JSON.stringify(baseline), busy: saving });
  }, [values, baseline, saving, onDraftChange]);
  const [activeTab, setActiveTab] = useState('identity');
  const savedEmail = String(doctor?.email ?? '').trim().toLowerCase();
  const [emailCheck, setEmailCheck] = useState({ status: 'idle', candidate: '' });
  const emailWork = useRef({ sequence: 0, timer: null, controller: null });
  const emailValue = useRef(values.email);
  const emailConflict = errors.email === DOCTOR_EMAIL_CONFLICT;
  const emailAvailable = emailCheck.status === 'available' && !emailConflict;
  const formRef = useRef(null);
  const tabRefs = useRef([]);
  const pendingFocus = useRef(null);
  const activeMRs = mrs.filter((mr) => mr.usable);
  const mrOptions = selectedMR && !activeMRs.includes(selectedMR) ? [...activeMRs, selectedMR] : activeMRs;
  const missingMR = Boolean(values.mrId) && (!selectedMR || selectedMR.deleted || !selectedMR.zoneId);
  const address = useAddressSelection({ values, onChange: patchAddress, lookupPIN: lookupDoctorPIN, editing: Boolean(doctor), disabled: blocked || saving });
  const catalogue = useAddressCatalogue(address);
  function cancelEmailCheck() {
    emailWork.current.sequence++;
    clearTimeout(emailWork.current.timer);
    emailWork.current.controller?.abort();
  }
  async function validateEmailAvailability() {
    const candidate = emailValue.current.trim().toLowerCase();
    if (!candidate || candidate.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)) return;
    if (doctor && candidate === savedEmail) return;
    cancelEmailCheck();
    const sequence = emailWork.current.sequence;
    const controller = new AbortController();
    emailWork.current.controller = controller;
    setEmailCheck({ candidate, status: 'checking' });
    try {
      const available = await checkDoctorEmail(candidate, doctor?.id, controller.signal);
      if (sequence !== emailWork.current.sequence || controller.signal.aborted) return;
      setEmailCheck({ candidate, status: available ? 'available' : 'conflict' });
      if (!available) setErrors((current) => ({ ...current, email: DOCTOR_EMAIL_CONFLICT }));
    } catch {
      if (sequence !== emailWork.current.sequence || controller.signal.aborted) return;
      setEmailCheck({ candidate, status: 'failed' });
    }
  }
  useEffect(() => {
    const candidate = values.email.trim().toLowerCase();
    if (candidate && !(doctor && candidate === savedEmail)) {
      emailWork.current.timer = setTimeout(() => { void validateEmailAvailability(); }, 450);
    }
    return cancelEmailCheck;
  }, [values.email, doctor?.id, savedEmail]);
  function patchAddress(patch) {
    if ('email' in patch) {
      cancelEmailCheck();
      emailValue.current = patch.email;
      setEmailCheck({ status: 'idle', candidate: '' });
    }
    setValues((current) => ({ ...current, ...patch }));
    setErrors((current) => {
      const next = { ...current, ...Object.fromEntries(Object.keys(patch).map((key) => [key, undefined])) };
      if ('phone' in patch || 'email' in patch) {
        for (const key of ['phone', 'email']) {
          if (next[key] === 'Enter either a phone number or an email address.') delete next[key];
        }
      }
      return next;
    });
    setSaveError('');
  }

  useEffect(() => {
    if (pendingFocus.current) {
      formRef.current?.elements.namedItem(pendingFocus.current)?.focus();
      pendingFocus.current = null;
    }
  }, [activeTab, errors]);

  function handleTabKey(event, index) {
    const next = event.key === 'ArrowRight' ? (index + 1) % TABS.length
      : event.key === 'ArrowLeft' ? (index + TABS.length - 1) % TABS.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    setActiveTab(TABS[next].id);
    tabRefs.current[next]?.focus();
  }

  function change(key, value) {
    address.change(key, value);
  }

  function renderField(key, label, options = {}) {
    const { type = 'text', placeholder, autoComplete, span, inputMode, min, step, selectOptions } = options;
    const errorId = `doctor-${key}-error`;
    const id = `doctor-${key}`;
    const required = REQUIRED.has(key) || (key === 'gstNumber' && values.invoiceType === 'gst');
    const describedBy = [errors[key] && errorId, key === 'pincode' && address.postal.message && 'doctor-pin-feedback', key === 'email' && emailCheck.status !== 'idle' && 'doctor-email-feedback'].filter(Boolean).join(' ') || undefined;
    const common = {
      id, name: key, className: 'doctor-form__control', value: values[key],
      onChange: (event) => change(key, event.target.value), autoComplete: autoComplete || 'off',
      onBlur: () => {
        if (key === 'orderDiscount' && values[key]) {
          try { change(key, discountRate(values[key])); } catch { /* Keep invalid drafts editable. */ }
        } else if (key === 'paymentLimit' && /^\d{1,13}(?:\.\d{1,2})?$/.test(values[key])) change(key, roundRate(values[key]));
        else if (key === 'email') void validateEmailAvailability();
      },
      'aria-required': required, 'aria-invalid': Boolean(errors[key]),
      'aria-describedby': describedBy, 'data-testid': `input-doctor-${key}`,
    };
    let input = <input {...common} type={type} placeholder={placeholder} inputMode={inputMode} min={min} step={step} />;
    if (['country', 'state', 'city'].includes(key)) {
      input = <GeographyControl address={address} catalogue={catalogue} field={key} id={id} label={label}
        required={required} invalid={Boolean(errors[key])} describedBy={describedBy} iconRetry hideEmptyHint />;
    } else if (selectOptions) {
      input = <select {...common} data-testid={`select-doctor-${key}`}>
        <option value="">{placeholder || 'Select an option'}</option>
        {selectOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>;
    } else if (key === 'phone') {
      input = <PhoneInput prefix="doctor" country={values.dialCountry} onCountryChange={(value) => change('dialCountry', value)}
        countryError={errors.dialCountry} controlClassName="doctor-form__control"
         inputProps={{ ...common, placeholder, disabled: saving || blocked }} />;
    } else if (key === 'alternatePhone') {
      input = <div className="doctor-form__input-row">
        <input {...common} type="tel" placeholder={placeholder} inputMode="tel" autoComplete="tel" />
      </div>;
    }
    return <div className={`doctor-form__field${span ? ' doctor-form__field--wide' : ''}${key === 'pincode' ? ' doctor-form__field--pincode' : ''}`} key={key}>
       {['country', 'state', 'city'].includes(key) ? <GeographyLabel field={key} id={id} label={label} required={required} className="doctor-form__label" catalogue={catalogue} address={address} iconRetry /> : FIELD_INFO[key] ? <InfoDisclosure id={`doctor-${key}-help`} title={label} text={FIELD_INFO[key]} testId={`button-doctor-${key}-info`}>
         <label className="doctor-form__label" htmlFor={id}>{label} {required && <span className="doctor-form__required" aria-hidden="true">*</span>}</label>
       </InfoDisclosure> : <label className="doctor-form__label" htmlFor={id}>{label} {required && <span className="doctor-form__required" aria-hidden="true">*</span>}</label>}
      {input}
      {key === 'phone' && errors.dialCountry && <p id="doctor-dialCountry-error" className="doctor-form__error" role="alert">{errors.dialCountry}</p>}
      {errors[key] && <p id={errorId} className="doctor-form__error" role="alert" data-testid={`error-doctor-${key}`}>{errors[key]}</p>}
      {key === 'email' && <p id="doctor-email-feedback" className={`doctor-form__hint${emailAvailable ? ' doctor-form__hint--available' : ''}`} role="status" aria-live="polite" aria-atomic="true" data-testid="status-doctor-email-availability">
        {emailCheck.status === 'checking' ? 'Checking email…'
          : emailCheck.status === 'failed' ? 'Email availability could not be confirmed. Leave the field to retry, or save to check again.'
            : emailAvailable ? 'Available' : ''}
      </p>}
    </div>;
  }

  async function handleSubmit(event, assignmentConfirmed = false) {
    event?.preventDefault();
    if (saving || blocked || reconcileBlocked) return;
    const cleaned = Object.fromEntries(FIELDS.map((key) => [key, values[key].trim()]));
    cleaned.name = normalizeMasterName(values.name);
    const nextErrors = validate(cleaned);
    if (address.postal.required) nextErrors.pincode = 'Choose a PIN location or confirm catalogue selection.';
    if (locationRequired) {
      if (cleaned.areaId && !cleaned.hqId) nextErrors.hqId = 'Choose an HQ before selecting an Area.';
      if ((cleaned.hqId || cleaned.areaId) && !cleaned.zoneId) nextErrors.zoneId = 'Choose a Zone first.';
      for (const key of requiredLevels) {
        if (!cleaned[key]) {
          nextErrors[key] = key === 'zoneId'
            ? 'Choose a Zone for this assignment.'
            : key === 'hqId'
              ? 'Choose an HQ covered by the selected MR.'
              : 'Choose an Area covered by the selected MR.';
        }
      }
    }
    if (cleaned.mrId && (!selectedMR || selectedMR.deleted || !selectedMR.zoneId || (!selectedMR.usable && cleaned.mrId !== doctor?.mrId))) nextErrors.mrId = 'Select an active server MR with a usable Zone.';
    const normalizedReg = cleaned.registrationNumber.toLocaleLowerCase();
    if (normalizedReg && records.some((record) => String(record.id) !== String(doctor?.id) && String(record.registrationNumber).toLocaleLowerCase() === normalizedReg)) {
      nextErrors.registrationNumber = 'This registration number already belongs to another doctor.';
    }
    const candidateEmail = cleaned.email.toLowerCase();
    const emailNeedsCheck = Boolean(candidateEmail && !nextErrors.email && !(doctor && candidateEmail === savedEmail));
    if (emailNeedsCheck && (emailConflict || (emailCheck.candidate === candidateEmail && emailCheck.status === 'conflict'))) {
      nextErrors.email = DOCTOR_EMAIL_CONFLICT;
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      const first = ERROR_FIELDS.find((key) => nextErrors[key]);
      pendingFocus.current = first;
      setActiveTab(TABS.find((tab) => tab.fields.includes(first)).id);
      return;
    }
    const mrChanged = Boolean(doctor) && cleaned.mrId !== String(doctor.mrId ?? '');
    if (mrChanged && !assignmentConfirmed) { setMrReview((old) => old || { reviewed: false }); return; }
    setSaveError('');
    address.pause();
    setSaving(true);
    try {
      if (emailNeedsCheck && !(emailCheck.candidate === candidateEmail && emailCheck.status === 'available')) {
        cancelEmailCheck();
        setEmailCheck({ candidate: candidateEmail, status: 'checking' });
        let available;
        try {
          available = await checkDoctorEmail(candidateEmail, doctor?.id);
        } catch {
          setEmailCheck({ candidate: candidateEmail, status: 'failed' });
          setSaveError('Email availability could not be confirmed. Preserve your draft and try again.');
          return;
        }
        setEmailCheck({ candidate: candidateEmail, status: available ? 'available' : 'conflict' });
        if (!available) {
          setErrors((current) => ({ ...current, email: DOCTOR_EMAIL_CONFLICT }));
          pendingFocus.current = 'email';
          setActiveTab('identity');
          return;
        }
      }
      const payload = {
        ...cleaned,
        ...submittedLocation,
        phone: cleaned.phone ? normalizePhone(cleaned.phone, cleaned.dialCountry) : '',
        alternatePhone: cleaned.alternatePhone ? normalizePhone(cleaned.alternatePhone, cleaned.dialCountry) : '',
        orderDiscount: cleaned.orderDiscount === '' ? '0.00' : discountRate(cleaned.orderDiscount),
        // Compatibility field is ignored by the server; never create an override.
        daysLimit: 0,
        paymentLimit: cleaned.paymentLimit === '' ? '0.00' : roundRate(cleaned.paymentLimit),
        ...(doctor ? { expected_area_version: doctor.areaVersion } : {}),
      };
      // Restricted MR reads intentionally omit Website. Do not replace an
      // unseen saved value with this shared form's blank initial default.
      if (fixedMR) delete payload.website;
      const result = await onSave(payload);
      if (result?.success) setMrReview(null);
      if (!result?.success && (result?.reconcile || result?.ambiguous)) { setReconcileBlocked(true); setMrReview(null); }
      if (!result?.success) presentMasterFailure(result, { fields: ERROR_FIELDS, tabs: TABS, setErrors, setActiveTab, pendingFocus, setMessage: setSaveError, fallback: 'This doctor could not be saved. Your draft is preserved.' });
    } catch (error) {
      if (error?.ambiguous || !error?.status || error?.status === 409) { setReconcileBlocked(true); setMrReview(null); }
      presentMasterFailure(error, { fields: ERROR_FIELDS, tabs: TABS, setErrors, setActiveTab, pendingFocus, setMessage: setSaveError, fallback: 'This doctor could not be saved. Your draft is preserved.' });
    } finally {
      setSaving(false);
    }
  }

  return <form className="doctor-form" ref={formRef} onSubmit={handleSubmit} noValidate data-testid="form-doctor">
    <div className="doctor-form__about"><InfoDisclosure id="doctor-form-about" title="this Doctor form"
      text="Doctor records are shared server records. Adding or editing a doctor does not create a login account. Effective Doctor Days Limit is inherited from the assigned MR."
      testId="button-doctor-form-info"><strong>About this form</strong></InfoDisclosure></div>
    <div className="doctor-form__tabs" role="tablist" aria-label="Doctor profile sections">
      {TABS.map((tab, index) => <button key={tab.id} ref={(node) => { tabRefs.current[index] = node; }} type="button"
        id={`doctor-tab-${tab.id}`} role="tab" aria-controls={`doctor-panel-${tab.id}`} aria-selected={activeTab === tab.id}
        tabIndex={activeTab === tab.id ? 0 : -1}
        className={`doctor-form__tab${activeTab === tab.id ? ' doctor-form__tab--active' : ''}${tab.fields.some((key) => errors[key]) ? ' doctor-form__tab--error' : ''}`}
        onClick={() => setActiveTab(tab.id)} onKeyDown={(event) => handleTabKey(event, index)} data-testid={`tab-doctor-${tab.id}`}>
        {tab.label}{tab.fields.some((key) => errors[key]) && <span className="doctor-form__tab-error" aria-label="Contains errors">!</span>}
      </button>)}
    </div>
    <div className="doctor-form__body">
      {missingMR && <p className="doctor-form__notice" role="status">The previously assigned MR is no longer available. Select an available MR before saving.</p>}
      {reconcileBlocked && <div className="doctor-form__notice doctor-form__notice--error" role="alert" data-testid="status-doctor-reconcile">
        <p>The last save result is uncertain or the record changed. Saving is paused until you reload the current record and review its assignment history. Your draft stays on screen until you reload.</p>
        <a className="doctor-master__text-button" href="/admin/masters/doctor-mr-mapping" target="_blank" rel="noreferrer" data-testid="link-doctor-review-history">Open Doctor MR Mapping to review history</a>
      </div>}
      {saveError && <div className="doctor-form__notice doctor-form__notice--error" role="alert" data-testid="error-doctor-save">
        <p>{saveError}</p><p>Refresh to review the latest records before trying again. Refreshing discards changes on this page.</p>
        <button type="button" className="admin-button admin-button--secondary" onClick={onRefresh} data-testid="button-refresh-doctor-save">Refresh records</button>
      </div>}
      <section className="doctor-form__section" id="doctor-panel-identity" role="tabpanel" aria-labelledby="doctor-tab-identity" tabIndex={0} hidden={activeTab !== 'identity'}>
        {doctor && <p className="doctor-form__hint">Doctor number: {doctor.doctorNumber}</p>}
        <div className="doctor-form__grid">
          {renderField('name', 'Doctor Name', { placeholder: 'Doctor name', autoComplete: 'name' })}
          {renderField('phone', 'Phone No.', { placeholder: 'Phone number' })}
          {renderField('alternatePhone', 'Alternate Phone No.', { placeholder: 'Alternate phone number' })}
          {renderField('email', 'Email ID', { type: 'email', placeholder: 'name@example.com', autoComplete: 'email' })}
          {!fixedMR && renderField('website', 'Website', { type: 'url', placeholder: 'https://example.com', autoComplete: 'url' })}
          {renderField('dateOfJoining', 'Date of joining', { type: 'date' })}
          {renderField('registrationNumber', 'Registration Number', { placeholder: 'Registration number' })}
          {renderField('qualification', 'Qualification', { placeholder: 'Qualification' })}
        </div>
      </section>
      <section className="doctor-form__section" id="doctor-panel-clinic" role="tabpanel" aria-labelledby="doctor-tab-clinic" tabIndex={0} hidden={activeTab !== 'clinic'}>
        <div className="doctor-form__section-head"><h3 className="doctor-form__section-title">Clinic & assignment</h3></div>
        <div className="doctor-form__grid doctor-form__grid--clinic" data-testid="doctor-location">
          {renderField('clinicName', 'Clinic Name', { placeholder: 'Clinic name' })}
          {(() => {
            const derivedLoc = derivedLocationOf(selectedMR);
            const savedLevelName = (key, nameKey) =>
              values[key] && values[key] === String(doctor?.[key] ?? '') ? doctor?.[nameKey]
                : values[key] && values[key] === String(derivedLoc?.[key] ?? '') ? derivedLoc?.[nameKey]
                  : undefined;
            return <>
              {renderLevel('zoneId', 'Zone', 'zones', zoneReq, true, savedLevelName('zoneId', 'zoneName'), '')}
              {renderLevel('hqId', 'HQ', 'headquarters', hqReq, Boolean(values.zoneId), savedLevelName('hqId', 'hqName'), 'Choose a Zone first')}
              {renderLevel('areaId', 'Area', 'areas', areaReq, Boolean(values.hqId), savedLevelName('areaId', 'areaName'), 'Choose an HQ first')}
            </>;
          })()}
           <div className="doctor-form__field doctor-form__field--assignment">{fixedMR ? <><label className="doctor-form__label" htmlFor="doctor-mrId">Assigned MR</label><input id="doctor-mrId" name="mrId" className="doctor-form__control" value={fixedMR.name} readOnly /><p className="doctor-form__hint">Fixed to your authenticated MR account and kept on save. Choose a location your coverage includes.</p>{locationChanged && <p className="doctor-form__notice" role="status">The server rejects this save if your coverage does not include the chosen location. Ownership is never changed for you.</p>}</> : <DoctorMRSelect labelClassName="doctor-form__label" value={values.mrId} savedName={doctor?.mrName}
            location={{ zoneId: values.zoneId, hqId: values.hqId, areaId: values.areaId }} suppressIncompatible={partialAutoFillUnchanged} disabled={saving || blocked || (Boolean(doctor) && !mappingAccess.reassign)}
            onHydrate={(items) => setHydratedMRs((old) => [...items, ...old.filter((row) => !items.some((item) => item.id === row.id))])}
             onChange={(value, item) => {
               locationTouched.current = true;
               const chosen = item || [...hydratedMRs, ...mrs].find((mr) => String(mr.id) === String(value));
               if (chosen) setHydratedMRs((old) => [chosen, ...old.filter((row) => row.id !== chosen.id)]);
               const derived = canAutoFillLocation ? defaultLocationPatch(chosen, values) : null;
               patchAddress({ mrId: value, ...(derived || {}) });
             }} error={errors.mrId} />}
            {errors.mrId && <p className="doctor-form__error" role="alert">{errors.mrId}</p>}
            {!fixedMR && !values.zoneId && <p className="doctor-form__hint">Choose a Zone (and optional HQ or Area) to filter eligible MRs, or select an MR to fill its location automatically when unambiguous.</p>}
            {!fixedMR && values.zoneId && <p className="doctor-form__hint">Showing active MRs whose coverage includes this location. No MR is chosen for you.</p>}
          </div>
          {renderField('status', 'Status', { selectOptions: [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }] })}
        </div>
      </section>
      <section className="doctor-form__section" id="doctor-panel-commercial" role="tabpanel" aria-labelledby="doctor-tab-commercial" tabIndex={0} hidden={activeTab !== 'commercial'}>
        <div className="doctor-form__section-head"><h3 className="doctor-form__section-title">Commercial details</h3></div>
        <div className="doctor-form__grid">
          {renderField('invoiceType', 'Invoice Type', { selectOptions: [{ value: 'normal', label: 'Normal' }, { value: 'gst', label: 'GST' }, { value: 'detailed', label: 'Detailed' }] })}
           {renderField('gstNumber', 'GST Number', { placeholder: values.invoiceType === 'gst' ? 'GSTIN' : 'Optional' })}
          {renderField('drugLicenceNumber', 'Drug Licence No.', { placeholder: 'Drug licence number' })}
          {renderField('orderDiscount', 'Order Discount (in %)', { type: 'text', placeholder: '0.00', inputMode: 'decimal' })}
          <div className="doctor-form__field">
            <div className="doctor-form__policy-label">
              <InfoDisclosure id="doctor-daysLimit-help" title="Effective Doctor Days Limit" text={FIELD_INFO.daysLimit} testId="button-doctor-daysLimit-info">
                <label className="doctor-form__label" htmlFor="doctor-daysLimit">Effective Doctor Days Limit</label>
              </InfoDisclosure>
              <button type="button" className="doctor-form__policy-refresh" disabled={!values.mrId || policyLoading}
                aria-label="Refresh inherited Doctor Days Limit" title="Refresh inherited Doctor Days Limit" aria-busy={policyLoading}
                onClick={() => { setInheritedPolicy(null); setPolicyRevision((n) => n + 1); }} data-testid="button-refresh-doctor-daysLimit">
                <RefreshCw size={15} aria-hidden="true" />
              </button>
            </div>
            <input id="doctor-daysLimit" className="doctor-form__control" readOnly aria-busy={policyLoading} placeholder="0"
              value={!values.mrId ? '' : policyLoading ? 'Loading…' : inheritedPolicy.days == null ? 'Unavailable — refresh the assigned MR setting' : `${inheritedPolicy.days} days`} />
          </div>
          {renderField('paymentLimit', 'Payment Limit', { type: 'number', min: '0', step: '0.01', placeholder: '0', inputMode: 'decimal' })}
        </div>
      </section>
      <section className="doctor-form__section" id="doctor-panel-address" role="tabpanel" aria-labelledby="doctor-tab-address" tabIndex={0} hidden={activeTab !== 'address'}>
        <div className="doctor-form__section-head"><h3 className="doctor-form__section-title">Address</h3></div>
        <div className="doctor-form__grid doctor-form__grid--address">
          {renderField('pincode', 'Pincode', { placeholder: '6-digit pincode', inputMode: 'numeric', autoComplete: 'postal-code' })}
          <PostalSelection address={address} prefix="doctor" fieldClass="doctor-form__field doctor-form__field--wide"
            labelClass="doctor-form__label" hintClass="doctor-form__hint" />
          <div className="doctor-form__geography-row">
            {renderField('country', 'Country', { placeholder: 'Country', autoComplete: 'country-name' })}
            {renderField('state', 'State', { placeholder: 'State', autoComplete: 'address-level1' })}
            {renderField('city', 'City', { placeholder: 'City', autoComplete: 'address-level2' })}
          </div>
          {renderField('addressLine1', 'Address line 1', { placeholder: 'Street address', span: true, autoComplete: 'address-line1' })}
          {renderField('addressLine2', 'Address line 2', { placeholder: 'Apartment, suite or area', span: true, autoComplete: 'address-line2' })}
        </div>
      </section>
    </div>
    <div className="doctor-form__footer">
      <div className="doctor-form__actions">
        <button type="button" className="admin-button admin-button--secondary" onClick={onClose} disabled={saving} data-testid="button-cancel-doctor">Cancel</button>
        <button type="submit" className="admin-button" disabled={saving || blocked || reconcileBlocked} data-testid="button-save-doctor">{saving ? 'Saving…' : doctor ? 'Save changes' : 'Add Doctor'}</button>
      </div>
    </div>
    {mrReview && doctor && (() => {
      const ready = mrReview.reviewed;
      return <Dialog title="Confirm MR change" eyebrow={`Doctor ${doctor.doctorNumber || ''}`.trim()} onClose={() => { if (!saving) setMrReview(null); }} dismissDisabled={saving}
        footer={<><button type="button" className="admin-button admin-button--secondary" disabled={saving} onClick={() => setMrReview(null)} data-testid="button-cancel-mr-review">Back to form</button>
          <button type="button" className="admin-button" disabled={!ready || saving} onClick={() => handleSubmit(null, true)} data-testid="button-confirm-mr-review">{saving ? 'Saving…' : 'Save with MR change'}</button></>}>
        <div className="doctor-mapping__dialog">
          <dl className="doctor-mapping__event-body">
            <div><dt>Doctor</dt><dd>{person(doctor, 'doctorNumber')}</dd></div>
            <div><dt>Current MR</dt><dd>{doctor.mrName ? `${doctor.mrName}${doctor.mrUserId ? ` (${doctor.mrUserId})` : ''}` : 'Missing MR'}</dd></div>
            <div><dt>New MR</dt><dd>{person(selectedMR, 'userId')}{selectedMR?.zoneName ? ` · Zone ${selectedMR.zoneName}` : ''}</dd></div>
          </dl>
          <p className="doctor-form__hint">Linked Patients move with this Doctor. Existing orders and payments stay unchanged.</p>
          <label className="doctor-mapping__confirm"><input type="checkbox" checked={mrReview.reviewed} onChange={(event) => setMrReview((old) => ({ ...old, reviewed: event.target.checked }))} data-testid="checkbox-mr-review" /> I confirm this MR change.</label>
          {saveError && <div className="admin-feedback admin-feedback--error" role="alert">{saveError}</div>}
        </div>
      </Dialog>;
    })()}
  </form>;
}