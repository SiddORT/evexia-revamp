import { useCallback, useRef, useState } from 'react';
import Dialog from './Dialog.jsx';
import PhoneInput from './PhoneInput.jsx';
import useAddressSelection from './useAddressSelection.js';
import { GeographyControl, GeographyLabel, PostalSelection, useAddressCatalogue } from './AddressGeography.jsx';
import { getVendor, lookupVendorPIN } from '../../services/serverVendors.js';
import {
  EMPTY_VENDOR, VENDOR_COLUMNS, VENDOR_CONTACT_FIELDS, VENDOR_FIELDS, VENDOR_LENGTHS, vendorDraftErrors,
} from '../../services/vendorFields.js';
import '../../vendor.css';

const pick = (record) => record
  ? Object.fromEntries(Object.keys(EMPTY_VENDOR).map((key) => [key, record[key] ?? EMPTY_VENDOR[key]]))
  : { ...EMPTY_VENDOR };

export default function VendorForm({ vendor, onSave, onClose }) {
  const [values, setValues] = useState(() => pick(vendor));
  const [errors, setErrors] = useState({});
  const [attempted, setAttempted] = useState(false);
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [ambiguous, setAmbiguous] = useState(false);
  const [choiceRequired, setChoiceRequired] = useState(false);
  const [current, setCurrent] = useState(null);
  const busy = useRef(false);
  const formRef = useRef(null);

  const patchValues = useCallback((patch) => {
    setValues((prev) => {
      const next = { ...prev, ...patch };
      if (attempted) setErrors(vendorDraftErrors(next));
      return next;
    });
    setMessage('');
  }, [attempted]);

  function change(key, value) {
    patchValues({ [key]: value });
  }

  const address = useAddressSelection({
    values,
    onChange: patchValues,
    lookupPIN: lookupVendorPIN,
    editing: Boolean(vendor),
    disabled: pending || blocked,
    onChoiceRequired: setChoiceRequired,
  });
  const catalogue = useAddressCatalogue(address);

  const isLegacyVendor = Boolean(vendor && !vendor.addressLine1 && vendor.registeredAddress);

  async function submit(event) {
    event.preventDefault();
    if (busy.current || blocked || choiceRequired) return;
    setAttempted(true);
    const found = vendorDraftErrors(values);
    setErrors(found);
    if (Object.keys(found).length) {
      const first = Object.keys(found)[0];
      formRef.current?.querySelector(`[id="vendor-${first}"]`)?.focus();
      return;
    }
    address.pause();
    const body = {
      ...Object.fromEntries(VENDOR_FIELDS.map((key) => [key, String(values[key] ?? '').trim()])),
      gstNo: values.gstNo.trim().toUpperCase(),
      dialCountry: values.dialCountry,
      status: values.status,
    };
    busy.current = true;
    setPending(true);
    try {
      const result = await onSave(body, current || vendor);
      if (!result.success) {
        setMessage(result.error);
        if (result.fields && typeof result.fields === 'object') setErrors((old) => ({ ...old, ...result.fields }));
        setBlocked(/_stale$/.test(result.code || '') || Boolean(result.ambiguous));
        setAmbiguous(Boolean(result.ambiguous));
      }
    } finally { busy.current = false; setPending(false); }
  }

  async function reload() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      const record = await getVendor(vendor.id);
      setCurrent(record);
      setMessage(`Current server record: ${record.vendorName} (${record.status}), version ${record.version}. Your draft is unchanged; review it before saving.`);
    } catch (cause) { setMessage(cause.message || 'The current record could not be loaded.'); }
    finally { busy.current = false; setPending(false); }
  }

  function discard() {
    address.pause();
    setValues(pick(current || vendor));
    setErrors({});
    setMessage('Current server details loaded.');
    setAttempted(false);
    setBlocked(false);
    setChoiceRequired(false);
  }

  const geographyField = (field, label) => {
    const id = `vendor-${field}`;
    return <div className="admin-vendor-field">
      <GeographyLabel field={field} id={id} label={label} required className="admin-vendor-field__label"
        catalogue={catalogue} address={address} compactHelp iconRetry />
      <GeographyControl address={address} catalogue={catalogue} field={field} id={id} label={label}
        required invalid={Boolean(errors[field])} describedBy={errors[field] ? `vendor-error-${field}` : undefined}
        compactHelp iconRetry hideEmptyHint />
      {errors[field] && <span id={`vendor-error-${field}`} className="admin-vendor-field__error" role="alert">{errors[field]}</span>}
    </div>;
  };

  return <Dialog
    title={vendor ? 'Edit vendor' : 'Add vendor'}
    eyebrow="Vendor Master"
    description="Enter vendor details and registered address. Address Line 2 is optional. Changes are saved to shared server records."
    onClose={pending ? () => {} : onClose}
    className="admin-import-dialog"
    footer={<>
      <button type="button" className="admin-button admin-button--secondary" disabled={pending} onClick={onClose} data-testid="button-cancel-vendor">Cancel</button>
      <button type="submit" form="vendor-master-form" className="admin-button" disabled={pending || blocked || choiceRequired} data-testid="button-save-vendor">{pending ? 'Saving…' : vendor ? 'Save changes' : 'Add vendor'}</button>
    </>}>
    <form ref={formRef} id="vendor-master-form" className="admin-vendor-form" onSubmit={submit} noValidate>
      {VENDOR_CONTACT_FIELDS.map(([key, label]) => {
        const id = `vendor-${key}`;
        const common = {
          id,
          disabled: pending || blocked,
          value: values[key],
          onChange: (event) => change(key, event.target.value),
          'aria-required': 'true',
          'aria-invalid': Boolean(errors[key]),
          'aria-describedby': errors[key] ? `vendor-error-${key}` : undefined,
          'data-testid': `input-vendor-${key}`,
          maxLength: VENDOR_LENGTHS[key],
        };
        const input = key === 'phoneNo'
          ? <PhoneInput prefix="vendor" country={values.dialCountry} onCountryChange={(value) => change('dialCountry', value)} countryError={errors.dialCountry} controlClassName="admin-vendor-phone__control" inputProps={{ ...common, className: 'admin-vendor-phone__control', name: key, autoComplete: 'tel' }} />
          : <input {...common} type={key === 'emailId' ? 'email' : 'text'} autoComplete={key === 'emailId' ? 'email' : 'off'} />;
        return <div key={key} className="admin-vendor-field">
          <label className="admin-vendor-field__label" htmlFor={id}>{label} <span aria-hidden="true">*</span></label>
          {input}
          {errors[key] && <span id={`vendor-error-${key}`} className="admin-vendor-field__error" role="alert">{errors[key]}</span>}
          {key === 'phoneNo' && errors.dialCountry && <span id="vendor-dialCountry-error" className="admin-vendor-field__error" role="alert">{errors.dialCountry}</span>}
        </div>;
      })}
      <div className="admin-vendor-field">
        <label className="admin-vendor-field__label" htmlFor="vendor-status">Status</label>
        <select id="vendor-status" disabled={pending || blocked} className="admin-select" value={values.status} onChange={(event) => change('status', event.target.value)} data-testid="select-vendor-status">
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      <fieldset className="admin-vendor-address-section">
        <legend>Registered Address</legend>
        {isLegacyVendor && <div className="admin-vendor-legacy-address" data-testid="vendor-legacy-address-reference">
          <strong>Existing Registered Address (for reference)</strong>
          <p className="admin-vendor-address">{vendor.registeredAddress}</p>
        </div>}
        <div className="admin-vendor-field">
          <label className="admin-vendor-field__label" htmlFor="vendor-pincode">Pincode / Zipcode <span aria-hidden="true">*</span></label>
          <input
            id="vendor-pincode"
            type="text"
            disabled={pending || blocked}
            value={values.pincode}
            onChange={(event) => address.change('pincode', event.target.value)}
            placeholder="6-digit pincode or postal code"
            autoComplete="postal-code"
            aria-required="true"
            aria-invalid={Boolean(errors.pincode)}
            aria-describedby={errors.pincode ? 'vendor-error-pincode' : undefined}
            data-testid="input-vendor-pincode"
            maxLength={VENDOR_LENGTHS.pincode}
          />
          {errors.pincode && <span id="vendor-error-pincode" className="admin-vendor-field__error" role="alert">{errors.pincode}</span>}
        </div>
        <PostalSelection address={address} prefix="vendor"
          fieldClass="admin-vendor-field admin-vendor-field--wide"
          labelClass="admin-vendor-field__label"
          hintClass="admin-vendor-hint"
          compactHelp />
        <div className="admin-vendor-geography-row">
          {geographyField('country', 'Country')}
          {geographyField('state', 'State')}
          {geographyField('city', 'City')}
        </div>
        <div className="admin-vendor-field admin-vendor-field--wide">
          <label className="admin-vendor-field__label" htmlFor="vendor-addressLine1">Address Line 1 <span aria-hidden="true">*</span></label>
          <input
            id="vendor-addressLine1"
            type="text"
            disabled={pending || blocked}
            value={values.addressLine1}
            onChange={(event) => change('addressLine1', event.target.value)}
            placeholder="Building, street or premises"
            autoComplete="address-line1"
            aria-required="true"
            aria-invalid={Boolean(errors.addressLine1)}
            aria-describedby={errors.addressLine1 ? 'vendor-error-addressLine1' : undefined}
            data-testid="input-vendor-addressLine1"
            maxLength={VENDOR_LENGTHS.addressLine1}
          />
          {errors.addressLine1 && <span id="vendor-error-addressLine1" className="admin-vendor-field__error" role="alert">{errors.addressLine1}</span>}
        </div>
        <div className="admin-vendor-field admin-vendor-field--wide">
          <label className="admin-vendor-field__label" htmlFor="vendor-addressLine2">Address Line 2</label>
          <input
            id="vendor-addressLine2"
            type="text"
            disabled={pending || blocked}
            value={values.addressLine2}
            onChange={(event) => change('addressLine2', event.target.value)}
            placeholder="Floor, suite or area (optional)"
            autoComplete="address-line2"
            aria-invalid={Boolean(errors.addressLine2)}
            aria-describedby={errors.addressLine2 ? 'vendor-error-addressLine2' : undefined}
            data-testid="input-vendor-addressLine2"
            maxLength={VENDOR_LENGTHS.addressLine2}
          />
          {errors.addressLine2 && <span id="vendor-error-addressLine2" className="admin-vendor-field__error" role="alert">{errors.addressLine2}</span>}
        </div>
      </fieldset>

      {message && <div className="admin-feedback admin-feedback--error admin-vendor-form__feedback" role="alert" data-testid="status-vendor-save-error">{message}</div>}
      {ambiguous && <p role="alert" className="admin-vendor-form__feedback">The result is uncertain. Close this draft and refresh the table to check whether the vendor was saved before trying again.</p>}
      {blocked && vendor && !ambiguous && <div className="admin-vendor-form__feedback">
        <button type="button" className="admin-button admin-button--secondary" disabled={pending} onClick={reload} data-testid="button-reload-vendor">Load current server record</button>{' '}
        {current && <>
          <dl>{VENDOR_COLUMNS.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{current[key]}</dd></div>)}<div><dt>Phone Country / Status</dt><dd>{current.dialCountry} / {current.status}</dd></div></dl>
          <button type="button" className="admin-button admin-button--secondary" onClick={discard} data-testid="button-discard-vendor-draft">Discard draft and load current details</button>{' '}
          <button type="button" className="admin-button admin-button--secondary" onClick={() => { setBlocked(false); setMessage('Draft retained against the reviewed current version. Save explicitly to apply it.'); }}>Keep draft against reviewed version</button>
        </>}
      </div>}
    </form>
  </Dialog>;
}
