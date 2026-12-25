import { reportingRequest } from '../auth/adminSession.js';

export const loadCommunicationLogs = (filters, options) => reportingRequest('communications', filters, options);
export async function inviteAccount(kind, record, release) {
  const data = await reportingRequest(`invitations/${kind}/${record.id}`, {
    expected_version: record.version, ...(release ? { deleted_staff_release: release } : {}),
  });
  if (kind === 'doctor' && !release && data?.status === 'release_required'
      && typeof data.confirmation_token === 'string' && data.confirmation_token
      && typeof data.former_staff_code === 'string' && typeof data.message === 'string') return data;
  if (!data?.id || !['pending', 'sending', 'smtp_accepted', 'failed', 'unknown'].includes(data.status)
      || typeof data.message !== 'string') {
    throw new Error('Invitation outcome is unknown. Check Communication Logs before sending again.');
  }
  return data;
}
