import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPurchaseOrdersCSV, PO_CSV_HEADERS } from './serverPurchaseOrders.js';

test('buildPurchaseOrdersCSV emits readable tabular rows per product line with no JSON', () => {
  const csv = buildPurchaseOrdersCSV([
    {
      number: 'PO-20261217-00000001',
      poDate: '2026-12-17',
      expectedDate: '2026-12-24',
      vendorName: '=Vendor "Alpha"',
      locationName: 'Mumbai Main',
      status: 'open',
      subtotal: 35000,
      gstAmount: 6300,
      total: 41300,
      lines: [
        {
          productId: '11111111-1111-4111-8111-111111111111',
          productCode: 'ALG-000001',
          productName: 'House Dust Mite',
          productCategory: 'Mites',
          concentration: '1:10',
          quantity: '2',
          unitPrice: '100.00',
          gst: '18',
          subtotal: 20000,
          gstAmount: 3600,
          total: 23600,
        },
        {
          productId: '22222222-2222-4222-8222-222222222222',
          productCode: null,
          productName: '+Pollen Mix',
          productCategory: null,
          concentration: null,
          quantity: '1.5',
          unitPrice: '100.00',
          gst: '18',
          subtotal: 15000,
          gstAmount: 2700,
          total: 17700,
        },
      ],
    },
    {
      number: 'PO-20261217-00000002',
      poDate: '2026-12-17',
      expectedDate: '2026-12-25',
      vendorName: 'Beta Labs',
      locationName: 'Pune Store',
      status: 'deleted',
      subtotal: 0,
      gstAmount: 0,
      total: 0,
      lines: [],
    },
  ]);

  assert.ok(csv.startsWith('\uFEFF'), 'starts with UTF-8 BOM');
  assert.ok(!csv.includes('JSON'), 'contains no JSON header or label');
  assert.ok(!csv.includes('[{') && !csv.includes('{"'), 'contains no serialized JSON');

  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines.length, 4, 'header + 2 product lines + 1 fallback empty-order row');
  assert.equal(lines[0], PO_CSV_HEADERS.map((h) => `"${h}"`).join(','));
  assert.equal(PO_CSV_HEADERS[10], 'Product name');
  assert.equal(PO_CSV_HEADERS[11], 'Product category');
  assert.ok(lines[1].includes('"\'=Vendor ""Alpha"""'), 'formula-escapes vendor name and doubles quotes');
  assert.ok(lines[1].includes('"ALG-000001","House Dust Mite","Mites","1:10","2","100.00","18","20000","3600","23600"'));
  assert.ok(lines[2].includes('"22222222-2222-4222-8222-222222222222","\'+Pollen Mix","","","1.5","100.00","18","15000","2700","17700"'));
  assert.equal(lines[3], '"PO-20261217-00000002","2026-12-17","2026-12-25","Beta Labs","Pune Store","deleted","0","0","0","","","","","","","","","",""');
});
