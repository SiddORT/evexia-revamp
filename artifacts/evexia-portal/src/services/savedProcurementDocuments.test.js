import test from 'node:test';
import assert from 'node:assert/strict';
import { renderArchivedDocument } from './savedProcurementDocuments.js';
import { PR_TEMPLATE_KEY, setDefaultPRTemplate } from './prReceiptTemplates.js';
import { setDefaultPOTemplate, makeSampleInvoiceDocument } from './poInvoiceTemplates.js';
import { renderPRReceiptPages } from './prReceiptRender.js';
import { renderPOInvoicePages } from './poInvoiceRender.js';

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    values,
  };
}

function savedPR(overrides = {}) {
  return {
    schemaVersion: 1,
    rendererVersion: 1,
    templateId: 'classic',
    revision: 2,
    latestRevision: 2,
    current: true,
    presentation: { dateFormat: 'DD/MM/YYYY', timeFormat: '12h' },
    model: {
      id: 'receipt-1',
      source: 'server',
      number: 'PR-2026-019',
      poId: 'po-1',
      poNumber: 'PO-2026-014',
      poDate: '2026-02-03',
      receivedDate: '2026-02-08',
      receivedBy: 'Store Manager',
      vendorId: 'vendor-1',
      vendorName: 'Saved Vendor',
      vendorPhone: '9876543210',
      locationId: 'location-1',
      locationName: 'Main Warehouse',
      status: 'active',
      createdAt: '2026-02-08T09:00:00.000Z',
      updatedAt: '2026-02-08T09:00:00.000Z',
      deletedAt: null,
      lines: [{
        lineId: 'line-1',
        productId: 'product-1',
        productName: 'Saved Product',
        orderedQty: 12,
        receivedQty: 4,
        acceptedQty: 4,
        rejectedQty: 0,
        balanceAfterQty: 8,
        batchNo: 'BATCH-001',
        expiryDate: '2027-08-31',
      }],
    },
    ...overrides,
  };
}

function savedPO(overrides = {}) {
  const sample = makeSampleInvoiceDocument('classic');
  return {
    schemaVersion: 1,
    rendererVersion: 1,
    templateId: 'classic',
    revision: 1,
    latestRevision: 1,
    current: true,
    presentation: sample.presentation,
    model: sample.model,
    ...overrides,
  };
}

test.beforeEach(() => {
  globalThis.window = { localStorage: createStorage() };
});

test('current saved PR follows Settings PR template across classic, modern, and compact', () => {
  const record = savedPR({ templateId: 'classic', current: true });
  const before = JSON.stringify(record);
  const renderedByTemplate = new Map();

  for (const templateId of ['classic', 'modern', 'compact']) {
    setDefaultPRTemplate(templateId);
    const rendered = renderArchivedDocument(record, 'pr');
    assert.equal(rendered.templateId, templateId);
    assert.equal(rendered.savedTemplateId, 'classic');
    assert.equal(rendered.archived, true);
    assert.equal(rendered.number, 'PR-2026-019');
    assert.match(rendered.pages[0], /Revision 2 · Current/);

    const expectedPages = renderPRReceiptPages(rendered.model, templateId, record.presentation);
    assert.equal(rendered.pages.length, expectedPages.length);
    for (let i = 0; i < expectedPages.length; i += 1) {
      assert.ok(
        rendered.pages[i].startsWith(expectedPages[i].replace('</svg>', '')),
        `page ${i + 1} should match ${templateId} layout`,
      );
    }
    renderedByTemplate.set(templateId, rendered.pages[0]);
  }

  assert.notEqual(renderedByTemplate.get('classic'), renderedByTemplate.get('modern'));
  assert.notEqual(renderedByTemplate.get('modern'), renderedByTemplate.get('compact'));
  assert.notEqual(renderedByTemplate.get('classic'), renderedByTemplate.get('compact'));
  assert.equal(JSON.stringify(record), before, 'saved record input is not mutated');
});

test('superseded PR revisions and all PO documents preserve their archived template', () => {
  setDefaultPRTemplate('compact');
  setDefaultPOTemplate('modern');

  const supersededPR = renderArchivedDocument(
    savedPR({ templateId: 'classic', revision: 1, latestRevision: 2, current: false }),
    'pr',
  );
  assert.equal(supersededPR.templateId, 'classic');
  assert.match(supersededPR.pages[0], /Revision 1 · Superseded/);
  const expectedSuperseded = renderPRReceiptPages(supersededPR.model, 'classic', supersededPR.presentation);
  assert.ok(supersededPR.pages[0].startsWith(expectedSuperseded[0].replace('</svg>', '')));

  for (const current of [true, false]) {
    const po = renderArchivedDocument(
      savedPO({ templateId: 'classic', revision: current ? 2 : 1, latestRevision: 2, current }),
      'po',
    );
    assert.equal(po.templateId, 'classic');
    const expectedPO = renderPOInvoicePages(po.model, 'classic', po.presentation);
    assert.ok(po.pages[0].startsWith(expectedPO[0].replace('</svg>', '')));
  }
});

test('current saved PR falls back cleanly to its saved template when browser storage fails or is corrupt', () => {
  const record = savedPR({ templateId: 'modern', current: true });

  window.localStorage.setItem(PR_TEMPLATE_KEY, '{broken');
  const corruptFallback = renderArchivedDocument(record, 'pr');
  assert.equal(corruptFallback.templateId, 'modern');
  assert.equal(corruptFallback.savedTemplateId, 'modern');

  window.localStorage.getItem = () => { throw new Error('storage blocked'); };
  const blockedFallback = renderArchivedDocument(record, 'pr');
  assert.equal(blockedFallback.templateId, 'modern');
  assert.equal(blockedFallback.savedTemplateId, 'modern');

  // Re-rendering an already-rendered document after Settings changed and then broke
  // still falls back to the original saved template rather than the stale override.
  window.localStorage = createStorage();
  setDefaultPRTemplate('compact');
  const compactDoc = renderArchivedDocument(record, 'pr');
  assert.equal(compactDoc.templateId, 'compact');
  assert.equal(compactDoc.savedTemplateId, 'modern');

  window.localStorage.setItem(PR_TEMPLATE_KEY, '{broken');
  const recovered = renderArchivedDocument(compactDoc, 'pr');
  assert.equal(recovered.templateId, 'modern');
  assert.equal(recovered.savedTemplateId, 'modern');
});
