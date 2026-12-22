import { upcomingDosageRequest } from '../auth/adminSession.js';
import { downloadServerBlob, prepareDownload } from './downloads.js';
import { captureExportPreferences, exportPreferenceHeader } from './exportPreferences.js';

export const NEXT_DOSES = Object.freeze(Array.from({ length: 8 }, (_, i) => `B${i + 1}`));
export const EMPTY_FILTERS = Object.freeze({ search: '', zone_id: '', mr_id: '', next_dosage: '', from_date: '', to_date: '' });
const given = (filters) => Object.fromEntries(Object.entries(filters).filter(([, value]) => value));

export async function listUpcomingDosage(filters, { offset, limit, signal }) {
  const data = await upcomingDosageRequest({ params: { ...given(filters), offset, limit }, signal });
  if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total)) {
    throw new Error('The report response could not be read. Retry.');
  }
  return data;
}

export function exportUpcomingDosage(filters, format) {
  return prepareDownload('dosage_report', async () => {
    const { blob, count } = await upcomingDosageRequest({
      params: { ...given(filters), format }, exportDisplay: exportPreferenceHeader(captureExportPreferences()),
    });
    downloadServerBlob(blob, `upcoming-dosage-notifications.${format}`);
    return count;
  });
}
