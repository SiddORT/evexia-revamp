import { doctorSpotlightRequest, getSession, subscribeSession, reportingIdentityGuard } from '../auth/adminSession.js';
import { releaseBlob } from './downloadRelease.js';

// Retry only an unacknowledged operation. No filenames, narratives or IDs in storage.
const operations = new Map();
subscribeSession(() => {
  const session = getSession();
  if (!session.user || session.user.identity_kind !== 'doctor') operations.clear();
});
export const doctorDownloadHistory = (params, signal) =>
  doctorSpotlightRequest('/download-logs', { params, signal });

export async function releaseDoctorDownload(blob, filename, { key, path, body }, { guard = reportingIdentityGuard(), signal } = {}) {
  guard(); signal?.throwIfAborted();
  const owner = getSession().user?.id;
  const signature = JSON.stringify(body);
  const mapKey = `${owner}/${key}/${signature}`;
  let operation = operations.get(mapKey);
  if (operation?.busy) throw new Error('This download is already being prepared.');
  operation ||= { operationId: crypto.randomUUID(), signature };
  operation.busy = true; operations.set(mapKey, operation);
  let accepted = false;
  try {
    guard(); signal?.throwIfAborted();
    await doctorSpotlightRequest(path, { body: { ...body, operationId: operation.operationId }, signal });
    accepted = true;
    guard(); signal?.throwIfAborted();
    releaseBlob(blob, filename, guard);
  } catch (cause) {
    if (accepted) throw new Error('Download initiation was recorded, but browser handoff was cancelled or failed. A later download will count again.');
    // Explicit non-ambiguous rejection is terminal; ambiguous outcomes retain ID.
    if (!cause?.ambiguous) operations.delete(mapKey);
    throw new Error(`No file was released. ${cause?.ambiguous ? 'Download recording is unconfirmed; retry this same action to reconcile it.' : cause?.message || 'Download recording failed.'}`);
  } finally {
    operation.busy = false;
    if (accepted) {
      operations.delete(mapKey);
      // Handoff has now been attempted. Refresh even if the browser cancelled it.
      window.dispatchEvent(new CustomEvent('doctor-download-recorded'));
    }
  }
}
