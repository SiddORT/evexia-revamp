import { dashboardCalculations } from '../documents/dashboardCalculations.js';
import { getSession, reportingIdentityGuard } from '../auth/adminSession.js';
import { isSuperAdminIdentity } from '../auth/capabilities.js';
import { downloadBlob, prepareDownload } from './downloads.js';
import { buildTextDocumentPdf } from './textDocumentPdf.js';

export function downloadDashboardCalculations({ signal } = {}) {
  const identityGuard = reportingIdentityGuard();
  const guard = () => {
    identityGuard();
    signal?.throwIfAborted();
    if (!isSuperAdminIdentity(getSession().user)) throw new Error('Only Super Admin may download this guide.');
  };
  guard();
  return prepareDownload('dashboard-calculations-guide', async () => {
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
    return downloadBlob(new Blob([bytes], { type: 'application/pdf' }),
      'EVEXIA-Dashboard-Calculations.pdf',
      { source: 'documents', kind: 'guide', format: 'PDF' }, { guard, signal });
  });
}
