import { dashboardCalculations } from '../documents/dashboardCalculations.js';
import { getSession, reportingIdentityGuard, reportingRequest } from '../auth/adminSession.js';
import { hasCapability } from '../auth/capabilities.js';
import { downloadBlob, prepareDownload } from './downloads.js';
import { buildTextDocumentPdf } from './textDocumentPdf.js';
import { viewDocumentPdf } from './viewDocumentPdf.js';

function guideGuard(signal, action) {
  const identityGuard = reportingIdentityGuard();
  const guard = () => {
    identityGuard();
    signal?.throwIfAborted();
    if (!hasCapability(getSession().user, 'document', action)) throw new Error('The required Documents permission is not granted.');
  };
  guard();
  return guard;
}

// Shared authored blocks and pagination for both browser viewing and download.
function createDashboardCalculationsPdf(guard) {
  guard();
  const guide = dashboardCalculations;
  const blocks = [
    { text: `1. ${guide.title}`, heading: true, size: 18 },
    { text: `Documentation revision: ${guide.revision}` },
    { text: guide.intro },
  ];
  for (const section of guide.sections) {
    blocks.push({ text: section.title, heading: true });
    for (const text of section.paragraphs || []) blocks.push({ text });
    for (const item of section.items || []) {
      blocks.push({ text: item.title, heading: true, size: 11 });
      blocks.push({ text: item.text });
    }
    // A wide on-screen matrix is serialized as labelled row entries, keeping
    // the exact cells/column order while allowing full-width wrapping.
    if (section.table) {
      for (const row of section.table.rows) {
        blocks.push({ text: row[0], heading: true });
        row.forEach((cell, index) => blocks.push({ text: `${section.table.columns[index]}: ${cell}` }));
      }
    }
  }
  const bytes = buildTextDocumentPdf({ title: guide.title, revision: guide.revision, blocks });
  guard();
  return new Blob([bytes], { type: 'application/pdf' });
}

export function downloadDashboardCalculations({ signal } = {}) {
  const guard = guideGuard(signal, 'download');
  return prepareDownload('dashboard-calculations-guide', () => {
    const blob = createDashboardCalculationsPdf(guard);
    return downloadBlob(blob,
      'EVEXIA-Dashboard-Calculations.pdf',
      { source: 'documents', kind: 'guide', format: 'PDF' }, { guard, signal });
  });
}

export function viewDashboardCalculations({ signal } = {}) {
  const guard = guideGuard(signal, 'view');
  return viewDocumentPdf({
    id: 'dashboard-calculations', title: dashboardCalculations.title, guard, signal,
    authorize: async () => {
      const result = await reportingRequest('documents/preview', {}, { signal });
      if (result !== true) throw new Error('Document preview authorization could not be confirmed.');
    },
    createPdf: () => createDashboardCalculationsPdf(guard),
  });
}
