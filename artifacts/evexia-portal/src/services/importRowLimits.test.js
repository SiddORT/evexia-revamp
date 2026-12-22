import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const adminPages = [
  'AllergenImportPage.jsx',
  'CourierImportPage.jsx',
  'DesignationImportPage.jsx',
  'DoctorImportPage.jsx',
  'HeadquarterImportPage.jsx',
  'HsnImportPage.jsx',
  'LanguageImportPage.jsx',
  'ManualAdjustmentImport.jsx',
  'MasterExcelImportPage.jsx',
  'MRImportPage.jsx',
  'PatientImportPage.jsx',
  'ProductCategoryImportPage.jsx',
  'PricingRulesImportPage.jsx',
  'ProductImportPage.jsx',
  'OpeningStockImportPage.jsx',
  'SalesTargetImportPage.jsx',
  'StorageLocationImportPage.jsx',
  'SymptomImportPage.jsx',
  'VendorImportPage.jsx',
  'ZoneImportPage.jsx',
];

test('every import upload screen discloses the 5,000 data-row cap', async () => {
  for (const page of adminPages) {
    const source = await readFile(new URL(`../pages/admin/${page}`, import.meta.url), 'utf8');
    assert.match(source, /max 5,000 data rows per file/i, `${page} must state the row cap`);
  }

  const openingBalancePage = await readFile(
    new URL('../pages/admin/OpeningBalanceImportPage.jsx', import.meta.url),
    'utf8',
  );
  assert.match(openingBalancePage, /ProductCategoryImportPage openingBalance/);

  const stellergo = await readFile(
    new URL('../pages/admin/stellergo/LibraryImport.jsx', import.meta.url),
    'utf8',
  );
  assert.match(stellergo, /MAX_ENTRIES = 5000/);
  assert.match(stellergo, /max \{MAX_ENTRIES\.toLocaleString\(\)\} data rows per file/);

  const previewParser = await readFile(new URL('./mockExcelImport.js', import.meta.url), 'utf8');
  assert.match(previewParser, /nodes\.length > 5001/);
  assert.match(previewParser, /number > 5001/);
  assert.match(previewParser, /Max 5,000 data rows per file/);
});
