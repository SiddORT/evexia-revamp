import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import TablePagination from '../admin/TablePagination.jsx';
import { TemplateLabels } from './AllergyTemplateSelector.jsx';
import { MAX_ROWS } from './allergyResults.js';

function RowDetails({ attention, context, children }) {
  const host = useRef(null);
  useEffect(() => { if (attention && host.current) host.current.open = true; }, [attention]);
  return <details ref={host} className="atr-evidence">
    <summary aria-label={`Details and corrections · ${context}`}>Details / corrections</summary>
    <div className="atr-measurement-details">{children}</div>
  </details>;
}

// Only presentation is paginated. The appointment owner retains the complete
// draft, validation, participant review and save/retry state.
export default function AllergyMeasurementTable({ draft, errors, disabled, onRowChange, onAssociateControl, onLanguageChange, onAdd, onRemove }) {
  const [requestedPage, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useState('');
  const [focusTarget, setFocusTarget] = useState(null);
  const host = useRef(null);
  const searchInput = useRef(null);
  const { rows, template } = draft;
  const query = search.trim().toLowerCase();
  // Keep original indices and row objects: search is a view, never a draft edit.
  const matchingRows = rows.map((row, index) => ({ row, index })).filter(({ row }) => {
    const item = template?.items.find((i) => i.id === row.template_item_id);
    return !query || [row.name, ...Object.values(item?.texts || {})].some((name) => name.toLowerCase().includes(query));
  });
  const pageCount = Math.max(1, Math.ceil(matchingRows.length / pageSize));
  const page = Math.max(1, Math.min(requestedPage, pageCount));
  const start = (page - 1) * pageSize;
  const visibleEntries = matchingRows.slice(start, start + pageSize);
  const visibleRows = visibleEntries.map(({ row }) => row);
  const erroneousRows = rows.filter((r) => ['name', 'wheal', 'erythema'].some((f) => errors[`${r.key}.${f}`]));
  const offPageErrors = erroneousRows.filter((r) => !visibleRows.includes(r)).length;
  const controlErrors = ['histamine', 'saline'].flatMap((c) =>
    ['wheal', 'erythema'].filter((f) => errors[`${c}.${f}`]).map((f) => `${c}-${f}`));

  useEffect(() => { setPage((current) => Math.max(1, Math.min(current, pageCount))); }, [pageCount]);
  useEffect(() => { setPage(1); setSearch(''); }, [template?.id, template?.version]);
  useEffect(() => {
    if (!focusTarget) return;
    const row = host.current?.querySelector(`[data-row-key="${focusTarget}"]`);
    if (!row) return;
    const input = row.querySelector('[aria-invalid="true"]') || row.querySelector('input, select, summary');
    if (!input) return;
    let ancestor = input.parentElement;
    while (ancestor && ancestor !== row) {
      if (ancestor.tagName === 'DETAILS') ancestor.open = true;
      ancestor = ancestor.parentElement;
    }
    input.focus();
    setFocusTarget(null);
  }, [focusTarget, page, rows, search]);

  function revealRow(row) {
    setSearch('');
    setPage(Math.floor(rows.indexOf(row) / pageSize) + 1);
    setFocusTarget(row.key);
  }
  function revealControl(id) {
    const input = document.getElementById(`atr-input-${id}`);
    const details = input?.closest('details');
    if (details) details.open = true;
    input?.focus();
  }
  function addRow() {
    const key = onAdd();
    setSearch('');
    setPage(Math.ceil((rows.length + 1) / pageSize));
    setFocusTarget(key);
  }
  function removeRow(row) {
    const index = rows.indexOf(row);
    const neighbour = rows[index + 1] || rows[index - 1];
    onRemove(row.key);
    setSearch('');
    if (neighbour) {
      setPage(Math.floor((rows[index + 1] ? index : index - 1) / pageSize) + 1);
      setFocusTarget(neighbour.key);
    }
    else host.current?.querySelector('[data-testid="button-add-row"]')?.focus();
  }
  function clearSearch() {
    setSearch(''); setPage(1);
    searchInput.current?.focus();
  }

  return <div className="atr-measurements" ref={host}>
    <div className="atr-measurement-toolbar">
      {template && <label className="sch-field atr-measurement-language">Naming language
        <select value={template.language_id} disabled={disabled} onChange={(e) => onLanguageChange(e.target.value)} data-testid="select-measurement-language">
          {template.languages.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </label>}
      <label className="sch-field atr-measurement-search">Search allergens
        <input ref={searchInput} type="search" value={search} disabled={disabled} placeholder={template ? 'Clinical name or saved label' : 'Clinical name'}
          onChange={(e) => { setSearch(e.target.value); setPage(1); setFocusTarget(null); }} data-testid="input-measurement-search" />
      </label>
      {search && <button type="button" className="admin-button admin-button--secondary sch-small" disabled={disabled} onClick={clearSearch}>Clear search</button>}
    </div>
    {(erroneousRows.length > 0 || controlErrors.length > 0 || errors.rows) && <div className="sch-error" role="status">
      <p>Check the complete draft before saving: {erroneousRows.length} {erroneousRows.length === 1 ? 'row needs' : 'rows need'} correction
        {offPageErrors > 0 ? ` (${offPageErrors} outside this view)` : ''}{controlErrors.length > 0 ? `; ${controlErrors.length} control fields need correction` : ''}.
        {' '}All pages are validated and saved together.</p>
      {query && erroneousRows.length > 0 && <p>Error navigation clears search to reveal the original row.</p>}
      {errors.rows && <p>{errors.rows}</p>}
      <div className="sch-actions">
        {controlErrors.length > 0 && <button type="button" className="admin-button admin-button--secondary sch-small" onClick={() => revealControl(controlErrors[0])}>Go to first control error</button>}
        {erroneousRows.length > 0 && <button type="button" className="admin-button admin-button--secondary sch-small" onClick={() => revealRow(erroneousRows[0])}>Go to first row error</button>}
        {offPageErrors > 0 && <button type="button" className="admin-button admin-button--secondary sch-small" onClick={() => revealRow(erroneousRows.find((r) => !visibleRows.includes(r)))}>Go to next hidden row error</button>}
      </div>
    </div>}
    {rows.length === 0 ? <div className="sch-empty"><p><strong>No allergen rows.</strong></p><p>Add rows manually or select a saved template on the entry page.</p></div>
      : matchingRows.length === 0 ? <div className="sch-empty" role="status"><p><strong>No matching allergen rows.</strong></p><p>Clear search to show all {rows.length} draft rows. Your entries are kept.</p></div>
      : <div className="atr-table-scroll atr-measurement-scroll" role="region" aria-label="Allergy measurement entry and review" tabIndex={0}>
        <table className="atr-table atr-measurement-table">
          <caption className="atr-sr">Appointment draft measurements, matches {start + 1} to {Math.min(start + pageSize, matchingRows.length)} of {matchingRows.length}, {rows.length} total rows. Original row numbers are retained. Shared controls are entered separately above.</caption>
          <colgroup><col className="atr-measurement-number" /><col /><col className="atr-measurement-value" /><col className="atr-measurement-value" /></colgroup>
          <thead><tr><th scope="col">#</th><th scope="col">Allergen / saved language labels</th><th scope="col">Wheal</th><th scope="col">Erythema</th></tr></thead>
          <tbody>{visibleEntries.map(({ row: r, index: i }) => {
            const context = `row ${i + 1}${r.name ? ` · ${r.name}` : ''}`;
            const nameError = errors[`${r.key}.name`];
            const source = r.control ? draft[r.control] : r;
            const nameInput = <label className="sch-field"><span className={template ? undefined : 'atr-sr'}>Allergen name · row {i + 1}</span>
              <input value={r.name} aria-label={`Allergen name · ${context}`} aria-invalid={nameError ? 'true' : undefined}
                aria-describedby={nameError ? `atr-error-name-${r.key}` : undefined}
                onChange={(e) => onRowChange(r.key, 'name', e.target.value)} data-testid={`input-row-name-${i}`} /></label>;
            return <tr key={r.key} data-row-key={r.key} data-testid={`row-entry-${i}`}>
              <th scope="row">{i + 1}</th>
              <td>
                {template ? <><strong className="atr-reviewed-name">{r.control ? `Shared ${r.control === 'histamine' ? 'Histamine' : 'Saline'} control` : r.name || 'Clinical name unresolved'}</strong>
                  <TemplateLabels template={template} itemId={r.template_item_id} /></> : nameInput}
                {nameError && <small className="atr-measurement-error" id={`atr-error-name-${r.key}`}>{nameError}</small>}
                {source.suggested && <small className="atr-unc">Parsed suggestion · unreviewed, not saved</small>}
                <RowDetails attention={!!nameError} context={context}>
                  {template && <><label className="sch-field">Item {i + 1} represents
                    <select value={r.control || ''} aria-label={`Item represents · ${context}`} aria-invalid={nameError ? 'true' : undefined}
                      aria-describedby={nameError ? `atr-error-name-${r.key}` : undefined}
                      onChange={(e) => onAssociateControl(r.key, e.target.value, e.currentTarget.closest('details')?.querySelector('summary'))}>
                      <option value="">Allergen</option><option value="histamine">Shared Histamine control</option><option value="saline">Shared Saline control</option>
                    </select></label>{!r.control && nameInput}</>}
                  {source.source_report_id ? <p className="atr-src">{r.control ? 'Shared control source' : 'Source'} report {source.source_report_id} · page {source.source_page ?? '?'}, row {source.source_row ?? '?'}</p>
                    : <p className="atr-src">No report source associated. Check and review this entry manually.</p>}
                  {template && <p className="atr-src">Saved template version {template.version} · item {i + 1}. Labels above are unchanged; the clinical name is independently corrected.</p>}
                </RowDetails>
                {!template && <button type="button" className="sch-icon atr-measurement-remove" aria-label={`Remove ${context}`} onClick={() => removeRow(r)} data-testid={`button-remove-row-${i}`}><Trash2 size={15} aria-hidden="true" /></button>}
              </td>
              {r.control ? <td colSpan={2}><p className="sch-meta">Uses {r.control === 'histamine' ? 'Histamine' : 'Saline'} controls above. No duplicate measurements.</p></td>
                : ['wheal', 'erythema'].map((field) => {
                  const error = errors[`${r.key}.${field}`];
                  const label = field === 'wheal' ? 'Wheal' : 'Erythema';
                  return <td key={field}><label className="sch-field">
                    <span className="atr-sr">{label} · {context}</span>
                    <input inputMode="decimal" value={r[field]} placeholder="Missing" aria-label={`${label} · ${context}`}
                      aria-invalid={error ? 'true' : undefined} aria-describedby={error ? `atr-error-${r.key}-${field}` : undefined}
                      onChange={(e) => onRowChange(r.key, field, e.target.value)} data-testid={`input-row-${field}-${i}`} />
                    {error && <small id={`atr-error-${r.key}-${field}`}>{error}</small>}
                  </label></td>;
                })}
            </tr>;
          })}</tbody>
        </table>
      </div>}
    <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={matchingRows.length} total={rows.length}
      label="draft rows" pageScope="Allergy measurements" disabled={disabled} testId="text-measurement-range"
      onPageChange={(next) => setPage(Math.max(1, Math.min(next, pageCount)))}
      onPageSizeChange={(size) => { setPageSize(size); setPage(Math.floor(start / size) + 1); }} />
    {!template && <><button type="button" className="admin-button admin-button--secondary sch-small" disabled={disabled || rows.length >= MAX_ROWS} onClick={addRow} data-testid="button-add-row"><Plus size={14} aria-hidden="true" /> Add allergen row</button>
      {query && <p className="sch-meta">Adding or removing a row clears search to show the new row or its neighbour. All draft rows are kept when searching.</p>}</>}
  </div>;
}
