import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const BOILERPLATE_RE = /REPLACE[_-]WITH|Replace with|Enter an? active|Enter a saved|Your active|Your saved|\buser:/i;

function makeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

globalThis.window = {
  localStorage: makeStorage(),
  dispatchEvent: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
};
globalThis.CustomEvent = class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } };

const { PATIENT_CSV_COLUMNS, exportPatientCSV, patientTemplateCSV, reviewPatientCSV } = await import('./patients.js');
const { exportSalesTargetCSV, salesTargetCSVTemplate } = await import('./salesTargets.js');
const { EXCEL_TEMPLATES, sampleExcel } = await import('./mockExcelImport.js');

test('patient local sample and export omit Doctor ID and keep legacy 17-column import compatibility', () => {
  assert.ok(!PATIENT_CSV_COLUMNS.some(([, label]) => label === 'Doctor ID'));
  const template = patientTemplateCSV();
  const lines = template.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  assert.equal(lines.length, 2, 'Patient template should have header + 1 example row');
  assert.doesNotMatch(template, /Doctor ID/);
  assert.doesNotMatch(template, UUID_RE);
  assert.doesNotMatch(template, BOILERPLATE_RE);

  const doctors = [{ id: 'doc-uuid-internal', registrationNumber: 'MCI-101', status: 'active', mrId: 'mr-1' }];
  const mrs = [{ id: 'mr-1', zoneId: 'z-1' }];
  const zones = [{ id: 'z-1' }];
  const records = [{
    id: 'PAT-000001', name: 'Aarav', gender: 'male', phone: '9876543210', email: 'a@example.com',
    dateOfBirth: '1995-04-15', doctorId: 'doc-uuid-internal', instructionsLanguage: 'English',
    status: 'active', addressLine1: '12 Main St', addressLine2: '', landmark: 'Park',
    pincode: '110001', city: 'Delhi', state: 'Delhi', country: 'India',
  }];
  const exported = exportPatientCSV(records, doctors);
  assert.doesNotMatch(exported, /Doctor ID/);
  assert.doesNotMatch(exported, /doc-uuid-internal/);

  // Round-trip simplified 16-column export into empty snapshot
  const reviewed = reviewPatientCSV(exported, { records: [], doctors, mrs, zones });
  assert.equal(reviewed.length, 1);
  assert.deepEqual(reviewed[0].errors, []);
  assert.equal(reviewed[0].fields.doctorId, 'doc-uuid-internal');

  // Legacy 17-column backup with Doctor ID still imports
  const legacyCsv = [
    '"Patient ID","Patient Name","Gender","Phone No.","Email ID","Date of Birth","Doctor ID","Doctor Registration Number","Instructions Language","Status","Address Line 1","Address Line 2","Landmark","Pincode","City","State","Country"',
    '"PAT-000002","Meera","female","9876543211","m@example.com","1992-05-10","doc-uuid-internal","MCI-101","English","active","14 Main St","","Park","110001","Delhi","Delhi","India"',
  ].join('\r\n');
  const legacyReviewed = reviewPatientCSV(legacyCsv, { records: [], doctors, mrs, zones });
  assert.equal(legacyReviewed.length, 1);
  assert.deepEqual(legacyReviewed[0].errors, []);
  assert.equal(legacyReviewed[0].fields.doctorId, 'doc-uuid-internal');
});

test('sales target local sample has 1 realistic row and export omits internal IDs', () => {
  const template = salesTargetCSVTemplate();
  const lines = template.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  assert.equal(lines.length, 2);
  assert.doesNotMatch(template, UUID_RE);
  assert.doesNotMatch(template, BOILERPLATE_RE);

  const csv = exportSalesTargetCSV([{
    id: 'st-1', mrId: '11111111-1111-4111-8111-111111111111',
    startYear: 2025, endYear: 2026, q1: 100, q2: 200, q3: 300, q4: 400,
  }], []);
  assert.doesNotMatch(csv, UUID_RE);
  assert.doesNotMatch(csv, /Missing MR/);
});

test('mockExcelImport templates have 1 clean example row and no instructional fallbacks', async () => {
  window.localStorage.setItem('evexia.admin.zones.v1', '[]');
  window.localStorage.setItem('evexia.admin.mrs.v1', '[]');
  for (const [kind, template] of Object.entries(EXCEL_TEMPLATES)) {
    assert.equal(template.sample.length, 1, `${kind} should have exactly 1 sample row`);
    const blob = sampleExcel(kind);
    const raw = await blob.text();
    assert.doesNotMatch(raw, UUID_RE, `${kind} sample must not contain UUIDs`);
    assert.doesNotMatch(raw, BOILERPLATE_RE, `${kind} sample must not contain instructional boilerplate`);
  }
});

test('import UI pages reflect simplified name/code columns instead of UUID copy/paste instructions', () => {
  const pagesDir = path.resolve(__dirname, '../pages/admin');
  const componentsDir = path.resolve(__dirname, '../components/admin');
  const files = [
    path.join(pagesDir, 'HeadquarterImportPage.jsx'),
    path.join(componentsDir, 'HeadquarterImportZones.jsx'),
    path.join(pagesDir, 'ProductImportPage.jsx'),
    path.join(pagesDir, 'OpeningStockImportPage.jsx'),
    path.join(pagesDir, 'PricingRulesImportPage.jsx'),
    path.join(pagesDir, 'DoctorImportPage.jsx'),
    path.join(pagesDir, 'MRImportPage.jsx'),
    path.join(pagesDir, 'PatientImportPage.jsx'),
    path.join(pagesDir, 'stellergo/LibraryImport.jsx'),
  ];
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(src, /Copy UUID|Paste the location UUID|Replace sample UUIDs|Replace the sample Zone ID|Find saved active Zone IDs|user:MR-001|user:username/,
      `${path.basename(file)} still contains outdated UUID/prefix copy-paste guidance`);
  }
});
