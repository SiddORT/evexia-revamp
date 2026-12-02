/** Completion comes from the server (including durable recovered outcomes).
 * Keep skipped reasons visible after the consumed review is cleared.
 */
export function importOutcome(result, message) {
  return <><span>{message} {result.skipped ?? 0} invalid entries skipped; existing records were not overwritten.</span>
    {result.skippedRows?.length > 0 && <details open><summary>Skipped entry details</summary>
      <ul>{result.skippedRows.map((row) => <li key={row.row}>Row {row.row}: {row.errors.join(' ')}</li>)}</ul>
    </details>}
  </>;
}

export function ImportConfirmation({ valid, invalid, label = 'entries', invalidLabel }) {
  return <>Import {valid} valid {label}; skip {invalid} invalid {invalidLabel || (invalid === 1 ? 'row' : 'rows')}</>;
}
