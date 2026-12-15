import { vendorCountry, normalizeVendorPhone } from './vendorPhone.js';
import { businessTextErrors, masterNameError, normalizeMasterName, textLength } from './masterValidation.js';

// Pure field metadata for the shared-server Vendor Master (no browser storage).
export const VENDOR_COLUMNS = [
  ['vendorName', 'Vendor Name'], ['gstNo', 'GST No.'], ['registeredAddress', 'Registered Address'],
  ['contactPersonName', 'Contact Person Name'], ['emailId', 'Email ID'], ['phoneNo', 'Phone No.'],
];

export const VENDOR_CONTACT_FIELDS = [
  ['vendorName', 'Vendor Name'],
  ['gstNo', 'GST No.'],
  ['contactPersonName', 'Contact Person Name'],
  ['emailId', 'Email ID'],
  ['phoneNo', 'Phone No.'],
];

export const VENDOR_ADDRESS_FIELDS = [
  ['pincode', 'Pincode / Zipcode'],
  ['country', 'Country'],
  ['state', 'State'],
  ['city', 'City'],
  ['addressLine1', 'Address Line 1'],
  ['addressLine2', 'Address Line 2'],
];

export const VENDOR_IMPORT_COLUMNS = [
  ['vendorName', 'Vendor Name'],
  ['gstNo', 'GST No.'],
  ['pincode', 'Pincode'],
  ['country', 'Country'],
  ['state', 'State'],
  ['city', 'City'],
  ['addressLine1', 'Address Line 1'],
  ['addressLine2', 'Address Line 2'],
  ['contactPersonName', 'Contact Person Name'],
  ['emailId', 'Email ID'],
  ['phoneNo', 'Phone No.'],
  ['dialCountry', 'Dial Country'],
  ['status', 'Status'],
];

export const VENDOR_FIELDS = [
  ...VENDOR_CONTACT_FIELDS.map(([key]) => key),
  ...VENDOR_ADDRESS_FIELDS.map(([key]) => key),
  'dialCountry',
  'status',
];

export const EMPTY_VENDOR = {
  vendorName: '',
  gstNo: '',
  pincode: '',
  country: '',
  state: '',
  city: '',
  addressLine1: '',
  addressLine2: '',
  contactPersonName: '',
  emailId: '',
  phoneNo: '',
  dialCountry: 'IN',
  status: 'active',
};

export const VENDOR_LENGTHS = {
  vendorName: 200,
  gstNo: 15,
  pincode: 12,
  country: 100,
  state: 100,
  city: 100,
  addressLine1: 300,
  addressLine2: 300,
  contactPersonName: 200,
  emailId: 320,
  phoneNo: 30,
};

const REQUIRED_FIELDS = [
  ...VENDOR_CONTACT_FIELDS,
  ['pincode', 'Pincode / Zipcode'],
  ['country', 'Country'],
  ['state', 'State'],
  ['city', 'City'],
  ['addressLine1', 'Address Line 1'],
];

const ALL_TEXT_FIELDS = [...VENDOR_CONTACT_FIELDS, ...VENDOR_ADDRESS_FIELDS];

export function vendorDraftErrors(values) {
  const errors = businessTextErrors(values, ['addressLine1', 'addressLine2', 'city', 'state', 'country']);
  const trimmed = Object.fromEntries(ALL_TEXT_FIELDS.map(([key]) => [key, String(values[key] ?? '').trim()]));
  trimmed.vendorName = normalizeMasterName(values.vendorName);
  trimmed.contactPersonName = normalizeMasterName(values.contactPersonName);
  for (const [key, label] of REQUIRED_FIELDS) {
    if (!trimmed[key]) errors[key] = `${label} is required.`;
  }
  for (const [key, label] of ALL_TEXT_FIELDS) {
    if (textLength(trimmed[key]) > VENDOR_LENGTHS[key]) {
      errors[key] = `${label} must be at most ${VENDOR_LENGTHS[key]} characters.`;
    }
  }
  for (const [key, label, personal] of [['vendorName', 'vendor name', false], ['contactPersonName', 'contact person name', true]]) {
    const error = masterNameError(values[key], label, { personal });
    if (error) errors[key] = error;
  }
  if (trimmed.gstNo && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(trimmed.gstNo.toUpperCase())) {
    errors.gstNo = 'Enter a valid 15-character GST number.';
  }
  if (trimmed.emailId && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed.emailId)) {
    errors.emailId = 'Enter a valid email address.';
  }
  if (trimmed.pincode && !errors.pincode) {
    const indian = trimmed.country.toLowerCase() === 'india';
    const validPin = indian
      ? /^\d{6}$/.test(trimmed.pincode)
      : /^[a-zA-Z0-9][a-zA-Z0-9 -]{1,11}$/.test(trimmed.pincode);
    if (!validPin) {
      errors.pincode = indian ? 'Enter a valid 6-digit Indian pincode.' : 'Enter a valid postal code.';
    }
  }
  if (!vendorCountry(values.dialCountry)) errors.dialCountry = 'Choose a supported phone country.';
  else if (trimmed.phoneNo && !normalizeVendorPhone(trimmed.phoneNo, values.dialCountry)) {
    errors.phoneNo = `Enter a valid phone number for ${vendorCountry(values.dialCountry).name}.`;
  }
  if (!['active', 'inactive'].includes(values.status)) errors.status = 'Choose Active or Inactive.';
  return errors;
}

export const vendorPhone = (record) => {
  const code = vendorCountry(record.dialCountry)?.code;
  if (!code) throw new Error('Vendor phone country is unsupported. Refresh the record.');
  return `${code} ${record.phoneNo}`;
};
export const vendorTel = (record) => vendorPhone(record).replace(/[^\d+]/g, '');
