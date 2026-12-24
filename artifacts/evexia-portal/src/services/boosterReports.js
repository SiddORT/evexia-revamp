import { boosterRequest } from '../auth/adminSession.js';
import { downloadServerBlob, prepareDownload } from './downloads.js';
import { captureExportPreferences, exportPreferenceHeader } from './exportPreferences.js';

const given = (values) => Object.fromEntries(Object.entries(values).filter(([, value]) =>
  Array.isArray(value) ? value.length > 0 : value !== '' && value !== null && value !== undefined));

export const EMPTY_BOOSTER_FILTERS = Object.freeze({
  search: '', zone_id: '', next_dosage: '', from_date: '', to_date: '', category: '', mr_id: [],
});
export const CONVERSION_METRICS = Object.freeze([
  ['due', 'Due'], ['convertedDueMonth', 'Converted in due month'], ['convertedLater', 'Converted later'],
  ['notConverted', 'Not converted'], ['stopped', 'Stopped'],
]);

function validatePage(data, limit) {
  if (!data || !Array.isArray(data.items) || !Number.isSafeInteger(data.total) || data.total < 0
      || data.items.length > limit || !data.scope || typeof data.scope !== 'object') {
    throw new Error('The report response could not be read. Retry.');
  }
  return data;
}

export async function listBoosterNotifications(filters, { offset = 0, limit = 25, signal, admin = false } = {}) {
  const path = admin ? '/api/v1/admin/reports/upcoming-dosage' : '/api/v1/mr/booster-notifications';
  return validatePage(await boosterRequest(path, {
    params: { ...given(filters), offset, limit },
    signal,
  }), limit);
}

export async function getBoosterScope({ signal } = {}) {
  const data = await boosterRequest('/api/v1/mr/booster-notifications/scope', { signal });
  if (!data || typeof data.manager !== 'boolean' || !Array.isArray(data.team)) {
    throw new Error('Booster access scope could not be read.');
  }
  return data;
}

export async function listBoosterMRChoices({ search = '', offset = 0, limit = 50, admin = false, signal } = {}) {
  const path = admin ? '/api/v1/admin/reports/upcoming-dosage/mrs' : '/api/v1/mr/booster-notifications/mrs';
  const data = await boosterRequest(path, { params: given({ search, offset, limit }), signal });
  if (!data || !Array.isArray(data.items) || !Number.isSafeInteger(data.total)) throw new Error('MR choices could not be read.');
  return data;
}

export async function stopBooster(patientId, sourceOrderId) {
  return boosterRequest(`/api/v1/mr/booster-notifications/${encodeURIComponent(patientId)}/stop`, {
    method: 'POST', body: { source_order_id: sourceOrderId },
  });
}

export async function listBoosterConversions({ search, month_from, month_to, mr_id = [], offset = 0, limit = 25 }, { admin = false, signal } = {}) {
  const path = admin ? '/api/v1/admin/reports/booster-conversions' : '/api/v1/mr/booster-notifications/conversions';
  return validatePage(await boosterRequest(path, { params: given({ search, month_from, month_to, mr_id, offset, limit }), signal }), limit);
}

export async function listBoosterConversionEvidence({ month, mr_id, mrId, metric, offset = 0, limit = 25 }, { admin = false, signal } = {}) {
  const path = admin ? '/api/v1/admin/reports/booster-conversions/drilldown' : '/api/v1/mr/booster-notifications/conversions/drilldown';
  const data = await boosterRequest(path, { params: given({ month, mr_id: mr_id ?? mrId, metric, offset, limit }), signal });
  if (!data || !Array.isArray(data.items) || !Number.isSafeInteger(data.total)) throw new Error('Drill-down results could not be read.');
  return data;
}

export function exportUpcomingDosageRows({ format, scope, filters, keys }, { signal } = {}) {
  const path = '/api/v1/admin/reports/upcoming-dosage/export';
  return prepareDownload('booster:upcoming-dosage', async () => {
    const prefs = captureExportPreferences();
    const { blob } = await boosterRequest(path, {
      method: 'POST', body: { format, scope, filters: given(filters), keys },
      signal, binary: true, exportDisplay: exportPreferenceHeader(prefs),
    });
    downloadServerBlob(blob, `upcoming-dosage-notifications.${format}`);
  });
}

export function exportBoosterReport(path, filters, format, filename) {
  return prepareDownload(`booster:${path}:${format}`, async () => {
    const prefs = captureExportPreferences();
    const { blob, count } = await boosterRequest(`${path}/export`, {
      params: { ...given(filters), format },
      binary: true,
      exportDisplay: exportPreferenceHeader(prefs),
    });
    downloadServerBlob(blob, filename);
    return count;
  });
}

