import { symptomRequest, SessionError } from '../auth/adminSession.js';
import { downloadServerBlob } from './downloads.js';
import { hasImportOutcome } from './importOutcome.js';

const count = (value) => Number.isSafeInteger(value) && value >= 0;

async function request(path, options, valid) {
  const data = await symptomRequest(path, options);
  if (!valid(data)) {
    const error = new SessionError('Symptom response could not be confirmed. Review current server records before retrying.');
    error.ambiguous = Boolean(options?.body || path === '/import/commit');
    throw error;
  }
  return data;
}

export const listSymptoms = (params, signal) => symptomRequest('', { params, signal });
export const createSymptom = (values, requestId) => symptomRequest('', {
  body: { requestId, name: values.name.trim(), status: values.status },
});
export const editSymptom = (record, values) => symptomRequest(`/${record.id}/edit`, {
  body: { name: values.name.trim(), status: values.status, expectedVersion: record.version },
});

export const listWaitingSymptoms = (params, signal) => symptomRequest('/waiting', { params, signal });
export const decideWaitingSymptom = (record, action) => symptomRequest(`/waiting/${record.id}/${action}`, { body: {} });

export const sampleSymptoms = (format, signal) => symptomRequest('/sample', {
  params: { format },
  download: true,
  signal,
});

export const exportSymptoms = ({ query = '', status = 'All' } = {}, format = 'csv', signal) => symptomRequest('/export', {
  params: { query, status, format },
  download: true,
  signal,
});

export const reviewSymptoms = (file) => request(
  '/import/review',
  { file, params: { filename: file.name } },
  (p) => p && Array.isArray(p.rows) && p.rows.length >= 1 && p.rows.length <= 1000
    && p.rows.every((row, index) => row.row === index + 2
      && typeof row.values?.name === 'string'
      && typeof row.values?.status === 'string'
      && Array.isArray(row.errors) && row.errors.every((error) => typeof error === 'string'))
    && typeof p.valid === 'boolean' && /^[0-9a-f]{64}$/.test(p.digest)
    && count(p.validCount) && count(p.invalidCount) && p.validCount + p.invalidCount === p.rows.length
    && p.invalidCount === p.rows.filter((row) => row.errors.length).length && p.valid === (p.validCount > 0),
);

export const importSymptoms = (file, digest, expectedCount) => {
  if (!/^[0-9a-f]{64}$/.test(digest || '') || !count(expectedCount) || expectedCount < 1 || expectedCount > 1000) {
    throw new Error('Review this file before confirming import.');
  }
  return request(
    '/import/commit',
    { file, params: { filename: file.name, digest, confirm: true } },
    (p) => p && p.imported === expectedCount && hasImportOutcome(p),
  );
};

export function downloadSymptomFile(blob, format, sample = false) {
  downloadServerBlob(blob, `evexia-symptom-${sample ? 'template' : 'master'}.${format}`);
}
