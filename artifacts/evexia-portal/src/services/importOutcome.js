/** Additive results permit old durable journals that predate skipped details. */
export function hasImportOutcome(value, { legacy = false } = {}) {
  if (legacy && value.skipped === undefined && value.skippedRows === undefined) return true;
  return Number.isSafeInteger(value.skipped) && value.skipped >= 0 &&
    Array.isArray(value.skippedRows) && value.skippedRows.length <= 1000 &&
    value.skippedRows.every((row) => Number.isSafeInteger(row?.row) && row.row >= 2 &&
      Array.isArray(row.errors) && row.errors.length > 0 &&
      row.errors.every((error) => typeof error === 'string'));
}
