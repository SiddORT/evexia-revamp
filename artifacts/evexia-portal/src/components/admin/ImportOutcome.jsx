/** Completion comes from the server (including durable recovered outcomes).
 * Keep skipped reasons visible after the consumed review is cleared.
 */
export function countLabel(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function importOutcome(result, message) {
  const skipped = result.skipped ?? 0;
  return <><span>{message}{skipped > 0 ? ` ${countLabel(skipped, 'row')} skipped (existing records unchanged).` : ''}</span>
    {result.skippedRows?.length > 0 && <details open><summary>Skipped rows</summary>
      <ul>{result.skippedRows.map((row) => <li key={row.row}>Row {row.row}: {row.errors.join(' ')}</li>)}</ul>
    </details>}
  </>;
}

export function ImportConfirmation({ valid, invalid, label = 'entries', invalidLabel }) {
  return <>Import {valid} valid {label}; skip {invalid} invalid {invalidLabel || (invalid === 1 ? 'row' : 'rows')}</>;
}
