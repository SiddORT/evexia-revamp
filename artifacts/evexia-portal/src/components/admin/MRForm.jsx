import { useEffect, useRef, useState } from 'react';
import { Copy, Eye, EyeOff } from 'lucide-react';
import InfoDisclosure from './InfoDisclosure.jsx';
import MRReferenceSelect from './MRReferenceSelect.jsx';
import MRCoverageFields from './MRCoverageFields.jsx';
import MRFormCombobox from './MRFormCombobox.jsx';
import PhoneInput from './PhoneInput.jsx';
import useAddressSelection from './useAddressSelection.js';
import { GeographyControl, GeographyLabel, PostalSelection, useAddressCatalogue } from './AddressGeography.jsx';
import { checkMREmail, MR_EMAIL_CONFLICT, coverageScopeOf, emptyMRValues, lookupPincode, mrAssignmentWarnings, mrReportingChoices, mrTerritoryChanged, MR_FIELDS as FIELDS, payloadFromValues, savedMRTerritory, validateMRValues } from '../../services/serverMRs.js';
import '../../mr.css';
import { initialCredentials } from '../../services/initialCredentials.js';
import { presentMasterFailure } from '../../services/masterValidation.js';

const OPTIONAL = new Set(['phone', 'email', 'reportingManagerId', 'reportingStaffId', 'reportingAdminId', 'addressLine2', 'landmark', 'paymentLimit', 'doctorDaysLimit']);
const TABS = [
  { id: 'identity', label: 'Identity & contact', fields: ['name', 'phone', 'dialCountry', 'userId', 'email', 'password', 'confirmPassword'] },
  { id: 'assignment', label: 'Assignment & work', fields: ['zoneId', 'zoneIds', 'hq', 'hqIds', 'areaIds', 'employeeCode', 'dateOfJoining', 'designation_id', 'reportingManagerId', 'reportingStaffId', 'reportingAdminId', 'paymentLimit', 'doctorDaysLimit', 'status'] },
  { id: 'address', label: 'Address', fields: ['pincode', 'country', 'state', 'city', 'addressLine1', 'addressLine2'] },
];
const ORDER = [...FIELDS.slice(0, 6), 'password', 'confirmPassword', ...FIELDS.slice(6, 8), 'hqIds', 'areaIds', ...FIELDS.slice(8)].filter((key) => key !== 'contactRequirement');
const STATUS_CHOICES = [{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }];

export default function MRForm({ mr, onSave, onClose, onRefresh }) {
  const [values, setValues] = useState(() => emptyMRValues(mr));
  // Enrollment credentials are deliberately separate from the MR profile.
  const [credentials, setCredentials] = useState(() => mr ? null : initialCredentials({ mr: true }));
  const [passwordVisible, setPasswordVisible] = useState(true);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState('');
  const copySequence = useRef(0);
  const [errors, setErrors] = useState({});
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [coveragePending, setCoveragePending] = useState(false);
  const [managerCheck, setManagerCheck] = useState(null);
  const [managerLabel, setManagerLabel] = useState('');
  const savedParentType = mr?.reportingAdminId ? 'admin' : mr?.reportingStaffId ? 'staff' : mr?.reportingManagerId ? 'mr' : '';
  const [parentType, setParentType] = useState(savedParentType);
  const currentParentType = values.reportingAdminId ? 'admin' : values.reportingStaffId ? 'staff' : values.reportingManagerId ? 'mr' : '';
  const parentField = parentType === 'admin' ? 'reportingAdminId' : 'reportingManagerId';
  const parentValue = parentType === currentParentType ? values[parentField] || '' : '';
  const managerKey = JSON.stringify([mr?.id || '', parentType, parentValue]);
  const retainedManager = Boolean(parentValue && parentValue === mr?.[parentField]);
  const managerNeedsCheck = Boolean(parentValue && !retainedManager);
  const parentSwitchPending = parentType !== currentParentType;
  const managerReady = !parentSwitchPending && (!managerNeedsCheck || (managerCheck?.key === managerKey && managerCheck.eligible));
  const managerInvalid = managerNeedsCheck && managerCheck?.key === managerKey && !managerCheck.eligible;
  const requestManagers = (_kind, params, signal) => mrReportingChoices({
    ...params, editedId: mr?.id, parentType,
  }, signal);
  const parentErrors = errors.reportingManagerId || errors.reportingStaffId || errors.reportingAdminId;
  const retainedLabel = mr?.reportingAdminId ? mr.reportingAdminName : mr?.reportingStaffId ? mr.reportingStaffName : mr?.reportingManagerName;
  function clearParent() {
    setParentType(''); setManagerCheck(null); setManagerLabel('');
    patchAddress({ reportingManagerId: '', reportingStaffId: '', reportingAdminId: '' });
  }
  const [activeTab, setActiveTab] = useState('identity');
  const [emailCheck, setEmailCheck] = useState({ status: 'idle', candidate: '' });
  const emailWork = useRef({ sequence: 0, timer: null, controller: null });
  const emailValue = useRef(values.email);
  const emailConflict = !mr && errors.email === MR_EMAIL_CONFLICT;
  const emailAvailable = !mr && emailCheck.status === 'available' && !emailConflict;
  const formRef = useRef(null);
  const tabRefs = useRef([]);
  const pendingFocus = useRef(null);
  const address = useAddressSelection({ values, onChange: patchAddress, lookupPIN: lookupPincode, editing: Boolean(mr), disabled: saving });
  const catalogue = useAddressCatalogue(address);
  function patchAddress(patch) {
    if ('email' in patch) {
      // Invalidate synchronously, before an older response or blur can settle.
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

  function cancelEmailCheck() {
    emailWork.current.sequence++;
    clearTimeout(emailWork.current.timer);
    emailWork.current.controller?.abort();
  }

  async function validateEmailAvailability() {
    if (mr) return;
    const candidate = emailValue.current.trim().toLowerCase();
    if (!candidate || candidate.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)) return;
    cancelEmailCheck();
    const sequence = emailWork.current.sequence;
    const controller = new AbortController();
    emailWork.current.controller = controller;
    setEmailCheck({ candidate, status: 'checking' });
    try {
      const available = await checkMREmail(candidate, controller.signal);
      if (sequence !== emailWork.current.sequence || controller.signal.aborted) return;
      setEmailCheck({ candidate, status: available ? 'available' : 'conflict' });
      if (!available) setErrors((current) => ({ ...current, email: MR_EMAIL_CONFLICT }));
    } catch {
      if (sequence !== emailWork.current.sequence || controller.signal.aborted) return;
      // Advisory failure never establishes availability. Save still performs
      // the authoritative check and preserves this draft on failure.
      setEmailCheck({ candidate, status: 'failed' });
    }
  }

  useEffect(() => {
    if (!mr) emailWork.current.timer = setTimeout(() => { void validateEmailAvailability(); }, 450);
    return cancelEmailCheck;
  }, [values.email, mr]);
  function patchCoverage(patch) {
    setValues((current) => {
      const next = { ...current, ...patch };
      return { ...next, coverageScope: mrTerritoryChanged(next, mr) ? coverageScopeOf(next) : (mr?.coverageScope ?? null) };
    });
    setErrors((current) => ({ ...current, zoneId: undefined, hq: undefined, hqIds: undefined, areaIds: undefined }));
    setSaveError('');
  }
  useEffect(() => {
    if (pendingFocus.current) {
      const field = ['reportingManagerId', 'reportingStaffId', 'reportingAdminId'].includes(pendingFocus.current)
        ? 'parentType' : pendingFocus.current;
      formRef.current?.elements.namedItem(field)?.focus();
      pendingFocus.current = null;
    }
  }, [activeTab, errors]);

  useEffect(() => () => { copySequence.current++; }, []);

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

  function clearCredentialErrors() {
    setErrors((current) => {
      const next = { ...current };
      delete next.password;
      delete next.confirmPassword;
      return next;
    });
    setSaveError('');
  }

  function changeCredential(key, value) {
    if (saving || mr) return;
    copySequence.current++;
    setCopyFeedback('');
    setCredentials((current) => ({ ...current, [key]: value }));
    clearCredentialErrors();
  }

  function generatePassword() {
    if (saving || mr) return;
    const next = initialCredentials({ mr: true });
    copySequence.current++;
    setCopyFeedback('');
    // A failed generation must not destroy an existing manual candidate.
    setCredentials((current) => next.generationError ? { ...current, generationError: next.generationError } : next);
    if (!next.generationError) clearCredentialErrors();
  }

  async function copyPassword() {
    if (saving || mr || !credentials.password) return;
    const sequence = ++copySequence.current;
    setCopyFeedback('');
    try {
      await navigator.clipboard.writeText(credentials.password);
      if (sequence === copySequence.current) setCopyFeedback('Password candidate copied. It is not an account credential until creation succeeds.');
    } catch {
      if (sequence === copySequence.current) setCopyFeedback('Copy was blocked. Show the password, select its text and copy it manually.');
    }
  }

  function renderCredential(key, label) {
    const isPassword = key === 'password';
    const visible = isPassword ? passwordVisible : confirmPasswordVisible;
    const toggleVisible = () => (isPassword ? setPasswordVisible : setConfirmPasswordVisible)((current) => !current);
    const toggleLabel = `${visible ? 'Hide' : 'Show'} ${isPassword ? 'password' : 'confirm password'}`;
    return <div className="mr-form__field" key={key}>
      <label className="mr-form__label" htmlFor={`mr-${key}`}>{label}</label>
      <div className="mr-form__input-row">
        <div className="mr-form__password-wrap">
          <input id={`mr-${key}`} name={key} className="mr-form__control mr-form__control--password"
            type={visible ? 'text' : 'password'}
            value={credentials[key]} onChange={(event) => changeCredential(key, event.target.value)}
            autoComplete="new-password" spellCheck={false} autoCapitalize="none" autoCorrect="off"
            disabled={saving} aria-required={Boolean(credentials.password || credentials.confirmPassword)}
            aria-invalid={Boolean(errors[key])}
            aria-describedby={`mr-password-help${errors[key] ? ` mr-${key}-error` : ''}`}
            data-testid={`input-mr-${key}`} />
          <button type="button" className="mr-form__password-toggle"
            aria-controls={`mr-${key}`} aria-label={toggleLabel}
            title={toggleLabel} disabled={saving}
            aria-pressed={visible} onClick={toggleVisible}
            data-testid={`button-toggle-mr-${key}`}>{visible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}</button>
        </div>
        {isPassword && <button type="button" className="mr-form__preview-action mr-form__credential-action"
          disabled={saving || !credentials.password} onClick={copyPassword}
          aria-label="Copy password" title="Copy password"
          data-testid="button-copy-mr-password"><Copy size={18} aria-hidden="true" /></button>}
      </div>
      {errors[key] && <p id={`mr-${key}-error`} className="mr-form__error" role="alert" data-testid={`error-mr-${key}`}>{errors[key]}</p>}
    </div>;
  }

  function renderField(key, label, options = {}) {
    const { type = 'text', placeholder, autoComplete, span, info, inputMode, min, step, selectOptions, customControl } = options;
    const errorId = `mr-${key}-error`;
    const hintId = `mr-${key}-help`;
    const id = `mr-${key}`;
    const required = !OPTIONAL.has(key);
    const input = (
      <input
        id={id}
        name={key}
        className="mr-form__control"
        type={type}
         readOnly={key === 'userId' && /^MR-\d{3,}$/i.test(mr?.userId || '')}
        value={values[key]}
        onChange={(event) => change(key, event.target.value)}
        onBlur={key === 'email' && !mr ? () => { void validateEmailAvailability(); } : undefined}
        placeholder={placeholder}
        autoComplete={autoComplete || 'off'}
        inputMode={inputMode}
        min={min}
        step={step}
        aria-required={required}
        aria-invalid={Boolean(errors[key])}
         aria-describedby={[errors[key] && errorId, key === 'email' && !mr && 'mr-email-feedback', key === 'pincode' && address.postal.message && 'mr-pin-feedback'].filter(Boolean).join(' ') || undefined}
        data-testid={`input-mr-${key}`}
      />
    );
    return (
      <div className={`mr-form__field${span ? ' mr-form__field--wide' : ''}${key === 'pincode' ? ' mr-form__field--pincode' : ''}`} key={key}>
         {['country', 'state', 'city'].includes(key) ? <GeographyLabel field={key} id={id} label={label} required={required} className="mr-form__label" catalogue={catalogue} address={address} iconRetry /> : info ? <InfoDisclosure id={hintId} title={label} text={info} testId={`button-mr-${key}-info`}>
            <label className="mr-form__label" htmlFor={id}>{label} {required && <span className="mr-form__required" aria-hidden="true">*</span>}</label>
          </InfoDisclosure> : <label className="mr-form__label" htmlFor={id}>{label} {required && <span className="mr-form__required" aria-hidden="true">*</span>}</label>}
        {['country', 'state', 'city'].includes(key) ? <GeographyControl address={address} catalogue={catalogue}
          field={key} id={id} label={label} required={required} invalid={Boolean(errors[key])}
          describedBy={errors[key] ? errorId : undefined} iconRetry hideEmptyHint /> : customControl ? customControl : selectOptions ? (
          <select
            id={id}
            name={key}
            className="mr-form__control"
            value={values[key]}
            onChange={(event) => change(key, event.target.value)}
             aria-required={required}
            aria-invalid={Boolean(errors[key])}
             aria-describedby={errors[key] ? errorId : undefined}
            data-testid={`select-mr-${key}`}
          >
            <option value="">{placeholder || 'Select an option'}</option>
            {selectOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        ) : key === 'phone' ? (
          <PhoneInput prefix="mr" country={values.dialCountry} onCountryChange={(value) => change('dialCountry', value)}
            countryError={errors.dialCountry} controlClassName="mr-form__control"
            inputProps={{ ...input.props, disabled: saving }} />
        ) : input}
        {errors[key] && <p id={errorId} className="mr-form__error" role="alert" data-testid={`error-mr-${key}`}>{errors[key]}</p>}
        {key === 'email' && !mr && <p id="mr-email-feedback" className={`mr-form__hint${emailAvailable ? ' mr-form__hint--available' : ''}`} role="status" aria-live="polite" aria-atomic="true">
          {emailCheck.status === 'checking' ? 'Checking email…'
            : emailCheck.status === 'failed' ? 'Email availability could not be confirmed. Leave the field to retry, or save to check again.'
              : emailAvailable ? 'Available' : ''}
        </p>}
        {key === 'phone' && errors.dialCountry && <p id="mr-dialCountry-error" className="mr-form__error" role="alert">{errors.dialCountry}</p>}
      </div>
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving || coveragePending || !managerReady) return;
    const unchangedTerritory = Boolean(mr && !mrTerritoryChanged(values, mr));
    const cleaned = { ...Object.fromEntries(FIELDS.map((key) => [key, key === 'zoneIds' ? [...values[key]] : values[key].trim()])),
      coverageScope: values.coverageScope, hqIds: [...values.hqIds], areaIds: [...values.areaIds],
      // Editor projections must not rewrite historical assignments on an
      // unrelated save (including all saved Zones and null scope).
      ...(unchangedTerritory ? savedMRTerritory(mr) : {}) };
    const nextErrors = validateMRValues(cleaned, {
      creating: !mr, password: credentials?.password || '', confirm: credentials?.confirmPassword || '',
      unchangedTerritory,
    });
    if (address.postal.required) nextErrors.pincode = 'Choose a PIN location or confirm catalogue selection.';
    if (emailConflict) nextErrors.email = MR_EMAIL_CONFLICT;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      const first = ORDER.find((key) => nextErrors[key]);
      pendingFocus.current = first;
      setActiveTab(TABS.find((tab) => tab.fields.includes(first))?.id || 'identity');
      return;
    }
    setSaveError('');
    address.pause();
    setSaving(true);
    try {
      const result = await onSave(payloadFromValues(cleaned, unchangedTerritory ? mr : null), mr ? null : credentials.password || null);
      if (!result?.success) presentMasterFailure(result, { fields: ORDER, tabs: TABS, setErrors, setActiveTab, pendingFocus, setMessage: setSaveError, fallback: 'This MR could not be saved. Your draft is preserved.' });
    } catch (error) {
      presentMasterFailure(error, { fields: ORDER, tabs: TABS, setErrors, setActiveTab, pendingFocus, setMessage: setSaveError, fallback: 'This MR could not be saved. Your draft is preserved.' });
    } finally {
      setSaving(false);
    }
  }

  return (
      <form className="mr-form" ref={formRef} onSubmit={handleSubmit} noValidate data-testid="form-mr">
        <div className="mr-form__about"><InfoDisclosure id="mr-form-about" title="this MR form"
           text="MR records are shared server records. Adding an MR creates a login account with a server-generated User ID, shown after saving. Editing never changes the password."
          testId="button-mr-form-info"><strong>About this form</strong></InfoDisclosure></div>
        <div className="mr-form__tabs" role="tablist" aria-label="MR profile sections">
          {TABS.map((tab, index) => <button key={tab.id} ref={(node) => { tabRefs.current[index] = node; }} type="button"
            id={`mr-tab-${tab.id}`} role="tab" aria-controls={`mr-panel-${tab.id}`} aria-selected={activeTab === tab.id}
            tabIndex={activeTab === tab.id ? 0 : -1} className={`mr-form__tab${activeTab === tab.id ? ' mr-form__tab--active' : ''}${tab.fields.some((key) => errors[key]) ? ' mr-form__tab--error' : ''}`}
            onClick={() => setActiveTab(tab.id)} onKeyDown={(event) => handleTabKey(event, index)}
            data-testid={`tab-mr-${tab.id}`}>{tab.label}{tab.fields.some((key) => errors[key]) && <span className="mr-form__tab-error" aria-label="Contains errors">!</span>}</button>)}
        </div>
        <div className="mr-form__body">
          {mrAssignmentWarnings(mr).map((warning, index) => <p key={index} className="mr-form__notice" role="status" data-testid="warning-mr-assignment">{String(warning?.message || warning)}</p>)}
          {saveError && <div className="mr-form__notice mr-form__notice--error" role="alert" data-testid="error-mr-save"><p>{saveError}</p><p>If the outcome is uncertain, refresh to check the saved record before trying again. Refreshing discards changes on this page.</p><button type="button" className="admin-button admin-button--secondary" onClick={onRefresh} data-testid="button-refresh-mr-save">Refresh records</button></div>}

          <section className="mr-form__section" id="mr-panel-identity" role="tabpanel" aria-labelledby="mr-tab-identity" tabIndex={0} hidden={activeTab !== 'identity'}>
            <div className={`mr-form__grid${mr ? '' : ' mr-form__grid--identity-create'}`}>
               {renderField('name', 'MR Name', { placeholder: 'MR Name', autoComplete: 'name' })}
                {renderField('phone', 'Phone No.', { placeholder: 'National phone number', autoComplete: 'tel', inputMode: 'tel', info: 'Select the phone country and enter its national number. The country selection is saved with this MR.' })}
               {mr && renderField('userId', 'User ID', { placeholder: 'User ID', info: 'User ID is the MR login name. Changing it signs that MR out of existing sessions.' })}
               {renderField('email', 'Email ID', { type: 'email', placeholder: 'name@company.com', autoComplete: 'email' })}
              {!mr ? <div className="mr-form__field mr-form__field--wide mr-form__password-note">
                <div className="mr-form__credential-grid">
                  {renderCredential('password', 'Password (optional)')}
                  {renderCredential('confirmPassword', 'Confirm password')}
                  <div className="mr-form__field mr-form__credential-actions">
                    <span className="mr-form__label mr-form__label--spacer" aria-hidden="true">&nbsp;</span>
                    <button type="button" className="mr-form__preview-action mr-form__credential-action mr-form__credential-generate"
                      disabled={saving} onClick={generatePassword} data-testid="button-generate-mr-password">Auto-generate password</button>
                  </div>
                </div>
                <p id="mr-password-help" className="mr-form__hint">Generated passwords have 15 characters. Manual passwords need 8–128 characters and matching confirmation. Blank fields use server generation and require email setup before login.</p>
                {credentials.generationError && <p className="mr-form__error" role="alert">{credentials.generationError}</p>}
                <p className="mr-form__hint" role="status" aria-live="polite" aria-atomic="true">{copyFeedback}</p>
              </div> : <div className="mr-form__field mr-form__field--wide"><p className="mr-form__section-note" data-testid="text-mr-password-note">Passwords are not shown or edited here. Use Reset password in MR Master to issue a new one-time password.</p></div>}
            </div>
          </section>

          <section className="mr-form__section" id="mr-panel-assignment" role="tabpanel" aria-labelledby="mr-tab-assignment" tabIndex={0} hidden={activeTab !== 'assignment'}>
            <div className="mr-form__section-head"><h3 id="mr-assignment-title" className="mr-form__section-title">Assignment & work</h3></div>
            <div className="mr-form__grid mr-form__grid--assignment">
              <MRCoverageFields mr={mr} values={values} patch={patchCoverage} errors={errors} disabled={saving} onBusyChange={setCoveragePending} />
              {renderField('employeeCode', 'Employee code', { placeholder: 'Employee code' })}
              {renderField('dateOfJoining', 'Date of joining', { type: 'date' })}
              {renderField('designation_id', 'Designation', { info: 'Job title for this MR. Designations are for reference only and do not control app permissions.', customControl: <MRReferenceSelect id="mr-designation_id" kind="designations" label="Designation" value={values.designation_id} savedName={mr?.designationName} onChange={(v) => change('designation_id', v)} placeholder="Select a designation" invalid={Boolean(errors.designation_id)} describedBy={errors.designation_id ? 'mr-designation_id-error' : undefined} required emptyGuidance="No designations exist yet. Add one in Designation Master first." /> })}
              {renderField('status', 'Status', { customControl: <MRFormCombobox id="mr-status" label="Status"
                value={values.status} selectedLabel={values.status === 'active' ? 'Active' : values.status === 'inactive' ? 'Inactive' : ''}
                choices={STATUS_CHOICES} onChange={(v) => change('status', v)} placeholder="Select status" required
                invalid={Boolean(errors.status)} describedBy={errors.status ? 'mr-status-error' : undefined} /> })}
              <div className="mr-form__field">
                <label className="mr-form__label" htmlFor="mr-parentType">Reports to</label>
                <MRFormCombobox id="mr-parentType" label="Reports to" value={parentType}
                  selectedLabel={{ mr: 'MR', admin: 'Admin', staff: 'Saved Staff link', '': 'No parent' }[parentType]}
                  choices={[{ value: '', label: 'No parent — clear relationship' }, { value: 'mr', label: 'MR' }, { value: 'admin', label: 'Admin' },
                    ...(savedParentType === 'staff' ? [{ value: 'staff', label: 'Saved Staff link', disabled: true }] : [])]}
                  disabled={saving} describedBy="mr-manager-help" onChange={(next) => {
                    if (next === parentType) return;
                    if (!next) clearParent();
                    else { setParentType(next); setManagerCheck(null); }
                  }} />
              </div>
              <div className="mr-form__field">
                <label className="mr-form__label" htmlFor={parentType === 'admin' ? 'mr-reportingAdminId' : 'mr-reportingManagerId'}>
                  {parentType === 'admin' ? 'Reporting Admin' : parentType === 'staff' ? 'Saved Staff parent' : 'Reporting MR'}
                </label>
                {['mr', 'admin'].includes(parentType) ? <MRReferenceSelect key={parentType} refreshKey={managerKey}
                  id={`mr-${parentField}`} kind={parentType === 'admin' ? 'admin' : 'managers'}
                  label={parentType === 'admin' ? 'Reporting Admin' : 'Reporting MR'} value={parentValue}
                  savedName={retainedManager ? retainedLabel || 'Unavailable saved reference' : managerLabel}
                  requestChoices={requestManagers} excludeId={parentType === 'mr' ? mr?.id : undefined} disabled={saving}
                  required
                  isDisabled={(item) => item.deleted || item.status !== 'active'}
                  onResult={(result) => setManagerCheck({ key: managerKey, eligible: result.selectedEligible })}
                  onChange={(v, item) => {
                    if (v === parentValue) return;
                    if (!v) { clearParent(); return; }
                    setManagerCheck(null);
                    setManagerLabel(item ? `${item.name}${item.userId ? ` · User ID: ${item.userId}` : ''}` : '');
                    patchAddress({ reportingManagerId: '', reportingStaffId: '', reportingAdminId: '', [parentField]: v });
                  }}
                  placeholder={parentType === 'admin' ? 'Select protected Admin' : 'Search all MRs by name or User ID'}
                  invalid={Boolean(parentErrors) || managerInvalid}
                  describedBy={`mr-manager-help${parentErrors ? ' mr-parent-error' : ''}`}
                  emptyGuidance={parentType === 'admin' ? 'No active protected Admin account is available.' : 'No active saved MRs match. Search by name or User ID, or continue search.'} />
                  : <input id="mr-reportingManagerId" className="mr-form__control" readOnly disabled
                    value={parentType === 'staff' ? retainedLabel || 'Unavailable saved Staff reference' : 'No reporting parent'} />}
              </div>
              {renderField('paymentLimit', 'Payment limit', { type: 'number', min: '0', step: '0.01', placeholder: 'Defaults to 0.00', inputMode: 'decimal' })}
              {renderField('doctorDaysLimit', 'Doctor days limit', { type: 'number', min: '0', step: '1', placeholder: 'Defaults to 0', inputMode: 'numeric', info: 'Blocks new orders for assigned Doctors once an unpaid balance reaches this number of days. Enter 0 to disable this limit.' })}
            </div>
            <div className="mr-form__reporting-help">
              <p id="mr-manager-help" className="mr-form__hint" role="status">{parentSwitchPending
                ? `Choose a ${parentType === 'admin' ? 'protected Admin account' : 'Reporting MR'} to replace the current relationship, or choose No parent to clear. The current relationship has not changed.`
                : managerInvalid ? 'This selected parent is no longer eligible. Choose another parent or explicitly clear it.'
                  : managerNeedsCheck && !managerReady ? 'Confirming the selected parent. Retry choices if loading fails; your selection is preserved.'
                    : 'Optional. Choose any MR across territories, or Admin to report to the Super Admin.'}</p>
              {parentErrors && <p id="mr-parent-error" className="mr-form__error" role="alert">{parentErrors}</p>}
              {(mr?.reportingManagerId || mr?.reportingStaffId || mr?.reportingAdminId) && <p className="mr-form__hint">
                Saved parent: {retainedLabel || 'Unavailable saved reference'} ({savedParentType === 'staff' ? 'historical Staff' : savedParentType === 'admin' ? 'Admin' : 'MR'}).
                {values.reportingStaffId && ' Retained until explicit replacement or clearing.'}
              </p>}
              <div className="mr-form__parent-actions">
                <button type="button" className="mr-form__clear-parent" disabled={saving || (!currentParentType && !parentType)}
                  onClick={() => { clearParent(); document.getElementById('mr-parentType')?.focus(); }}>Clear reporting parent</button>
                {savedParentType && <button type="button" className="mr-form__clear-parent" disabled={saving}
                  onClick={() => {
                    setParentType(savedParentType); setManagerLabel(''); setManagerCheck(null);
                    patchAddress({ reportingManagerId: mr.reportingManagerId || '', reportingStaffId: mr.reportingStaffId || '', reportingAdminId: mr.reportingAdminId || '' });
                  }}>Keep saved parent</button>}
              </div>
            </div>
          </section>

          <section className="mr-form__section" id="mr-panel-address" role="tabpanel" aria-labelledby="mr-tab-address" tabIndex={0} hidden={activeTab !== 'address'}>
            <div className="mr-form__section-head"><h3 id="mr-address-title" className="mr-form__section-title">Address</h3></div>
            <div className="mr-form__grid mr-form__grid--address">
              {renderField('pincode', 'Pincode', { placeholder: '6-digit pincode', inputMode: 'numeric', autoComplete: 'postal-code', info: 'A complete Indian PIN fills City, State and Country. Multiple matches require selection. Later address changes cancel pending lookup.' })}
              <PostalSelection address={address} prefix="mr" />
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
          <div className="mr-form__actions">
            <button type="button" className="admin-button admin-button--secondary" onClick={onClose} disabled={saving} data-testid="button-cancel-mr">Cancel</button>
             <button type="submit" className="admin-button" disabled={saving || coveragePending || emailConflict || !managerReady} data-testid="button-save-mr">{saving ? 'Saving…' : mr ? 'Save changes' : 'Add MR and create login'}</button>
          </div>
        </div>
      </form>
  );
}