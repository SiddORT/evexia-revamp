// Technical updatedAt/updatedBy remain available for locking and old backups.
// Never infer a business edit from those clocks, versions or creator identity.
export function hasRecordUpdate(record) {
  const update = record?.recordUpdate;
  return update?.state === 'changed' && typeof update.by === 'string' && !!update.by
    && typeof update.at === 'string' && Number.isFinite(Date.parse(update.at));
}

export function updatedDetails(record, render) {
  return hasRecordUpdate(record) ? render(record.recordUpdate.by, record.recordUpdate.at) : '—';
}

