import { useEffect, useRef, useState } from 'react';
import { useAdminSession, useMountedAdminOwner } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import { EXTRACT_POLICY, EXTRACT_POSITIONS, extractCategories, loadExtractBulk, saveExtractBulk } from '../../services/serverImmunotherapyExtract.js';
import { EXTRACT_MAX_TARGETS } from '../../services/extractSettingsContract.js';
import { DOSES, quantityError } from '../../services/serverImmunotherapy.js';
import { displayQuantity } from '../../services/quantities.js';
import ExtractMultiSelect from './ExtractMultiSelect.jsx';
import '../../adminSettings.css';

const fields = ['extract', 'dilution'];
const groupLabel = (size) => ['', 'Single — 1 allergen', 'Double — 2 allergens', 'Triple — 3 allergens'][size];
const rankLabel = (rank) => ['', '1st allergen', '2nd allergen', '3rd allergen'][rank];
const savedQuantity = (value) => value === null ? 'Mixed — explicit replacement or Clear required' : value === '' ? 'Not recorded' : displayQuantity(value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// null in the editor means mixed/unresolved, never a server null/blank.
function sharedRows(snapshot) {
  if (!snapshot?.items.length) return null;
  return EXTRACT_POSITIONS.map((_, index) => Object.fromEntries(fields.map((field) => {
    const values = snapshot.items.map((item) => item.rows[index][field] ?? '');
    return [field, values.every((value) => value === values[0]) ? values[0] : null];
  })));
}
async function categoryPage(query, offset, signal) {
  const page = await extractCategories({ query, offset, limit: 100 }, signal);
  if (page.items.length !== Math.min(100, Math.max(0, page.total - offset))
    || page.nextOffset !== (offset + page.items.length < page.total ? offset + page.items.length : null)) {
    throw new Error('Incomplete category page. Retry choices; selections are retained.');
  }
  return page;
}
async function dosagePage(query, offset) {
  const items = DOSES.filter((dose) => dose.toLowerCase().includes(query.trim().toLowerCase()))
    .map((dose) => ({ id: dose, name: dose, status: 'active' }));
  return { items: items.slice(offset), total: items.length, nextOffset: null, catalogueVersion: DOSES.join('/') };
}

export default function ImmunotherapyExtractSettings({ onGuardChange }) {
  const session = useAdminSession(), confirm = usePlatformConfirm();
  const can = useResourceActions('setting_extract');
  const allowed = can.mountedRead, owner = useMountedAdminOwner();
  const [categories, setCategories] = useState([]), [dosages, setDosages] = useState([{ id: 'PD', name: 'PD', status: 'active' }]);
  const [saved, setSaved] = useState(null), [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false), [selecting, setSelecting] = useState('');
  const [blocked, setBlocked] = useState(false), [compared, setCompared] = useState(false), [reloaded, setReloaded] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const sequence = useRef(0), choice = useRef(0), state = useRef({});
  const touched = useRef(new Set());
  const baseline = sharedRows(saved), dirty = Boolean(rows && !same(rows, baseline));
  const count = categories.length * dosages.length;
  const unresolved = rows?.some((row) => fields.some((field) => row[field] === null));
  state.current = { ...state.current, busy, dirty, uncertain: blocked, selecting };
  useEffect(() => {
    setCategories([]); setDosages([{ id: 'PD', name: 'PD', status: 'active' }]); setSaved(null); setRows(null);
    setBusy(false); setBlocked(false); setError(''); setNotice(''); setSelecting('');
    touched.current.clear();
    return () => { sequence.current++; choice.current++; };
  }, [allowed, owner]);
  useEffect(() => {
    onGuardChange?.(async () => {
      if (state.current.busy || state.current.uncertain || state.current.selecting || state.current.choosing) return false;
      const ok = !state.current.dirty || await confirm('Discard unsaved Immunotherapy Extract & Dilution changes?');
      return ok && !state.current.busy && !state.current.uncertain && !state.current.selecting && !state.current.choosing;
    }, { busy: busy || Boolean(selecting), dirty, blocked });
    return () => onGuardChange?.(null);
  }, [onGuardChange, confirm, busy, dirty, blocked, selecting]);

  const selection = (cats = categories, doses = dosages) => ({ categoryIds: cats.map((item) => item.id), dosages: doses.map((item) => item.id) });
  async function load(cats = categories, doses = dosages, keep = true) {
    const seq = ++sequence.current;
    state.current.busy = true; setBusy(true); setError(''); setNotice(''); setCompared(false); setReloaded(false);
    try {
      const snapshot = await loadExtractBulk(selection(cats, doses));
      if (seq !== sequence.current) return;
      setSaved(snapshot);
      if (!keep) { touched.current.clear(); setRows(sharedRows(snapshot)); setBlocked(false); }
      else {
        const shared = sharedRows(snapshot);
        // A field that became mixed while reloading is not an implicit clear
        // merely because the old shared value happened to be blank.
        setRows((old) => old?.map((row, index) => Object.fromEntries(fields.map((field) => [
          field, shared[index][field] === null && !touched.current.has(`${index}/${field}`) ? null : row[field],
        ]))));
        setReloaded(true);
        setNotice('All saved combinations reloaded. Edits retained. Compare the per-combination saved values, then explicitly accept this baseline before saving again.');
      }
    } catch (cause) {
      if (seq === sequence.current) { state.current.uncertain = true; setError(cause.message); setBlocked(true); }
    } finally { if (seq === sequence.current) { state.current.busy = false; setBusy(false); } }
  }
  async function choose(kind, values) {
    if (state.current.busy || state.current.uncertain || state.current.choosing) return;
    const cats = kind === 'categories' ? values : categories, doses = kind === 'dosages' ? values : dosages;
    if (same(selection(cats, doses), selection())) return;
    if (cats.length * doses.length > EXTRACT_MAX_TARGETS) {
      setError(`Choose at most ${EXTRACT_MAX_TARGETS} combinations. Selection unchanged; saves are never split.`); return;
    }
    const current = ++choice.current;
    state.current.choosing = true;
    try {
      document.getElementById(`imm-extract-${kind}`)?.focus();
      if (state.current.dirty && !(await confirm('Discard unsaved quantities and load the newly selected combinations?'))) return;
      if (current !== choice.current || state.current.busy || state.current.uncertain) return;
      sequence.current++;
      setCategories(cats); setDosages(doses); setSaved(null); setRows(null); setError(''); setNotice('');
      if (cats.length && doses.length) await load(cats, doses, false);
    } finally {
      state.current.choosing = false;
      requestAnimationFrame(() => {
        if (current === choice.current && !state.current.busy) document.getElementById(`imm-extract-${kind}`)?.focus();
      });
    }
  }
  function edit(index, field, value) {
    if (state.current.busy) return;
    touched.current.add(`${index}/${field}`);
    setRows((old) => old.map((row, position) => position === index ? { ...row, [field]: value } : row));
    setNotice('');
  }
  async function save() {
    if (state.current.busy || state.current.uncertain || state.current.selecting || state.current.choosing || !saved || !dirty) return;
    if (unresolved) { setError('Replace or deliberately Clear every mixed field before saving. Mixed values are never treated as blanks.'); return; }
    if (rows.some((row) => fields.some((field) => quantityError(row[field])))) {
      setError('Use up to six whole digits and six source decimals in ml. Saves round half-up to two places; positive values must round to at least 0.01. Blank stays not recorded.'); return;
    }
    // Lock synchronously before awaiting confirmation, not only after dispatch.
    state.current.busy = true; setBusy(true);
    const seq = ++sequence.current;
    const body = { ...selection(), policy: EXTRACT_POLICY,
      targets: saved.items.map((item) => ({ categoryId: item.categoryId, dosage: item.dosage, expected_version: item.version })),
      rows: rows.map((row, index) => ({ compositionSize: EXTRACT_POSITIONS[index][0], rank: EXTRACT_POSITIONS[index][1],
        extract: row.extract === '' ? null : row.extract, dilution: row.dilution === '' ? null : row.dilution })) };
    try {
      const scope = `${categories.map((item) => `${item.name}${item.status === 'inactive' ? ' (inactive)' : ''}`).join(', ')} × ${dosages.map((item) => item.name).join(', ')}`;
      if (!(await confirm(`Overwrite all six Extract/Dilution pairs for ${count} combination${count === 1 ? '' : 's'} (${categories.length} categories × ${dosages.length} dosages)?\n\n${scope}\n\nThe same entered table, including explicit blanks, replaces every selected combination. Unselected settings and saved orders stay unchanged.`,
        { title: 'Confirm quantity overwrite', actionLabel: `Save ${count} combinations`, preserveLines: true }))) return;
      if (seq !== sequence.current) return;
      setError(''); setNotice('');
      const snapshot = await saveExtractBulk(body);
      if (seq !== sequence.current) return;
      touched.current.clear(); setSaved(snapshot); setRows(sharedRows(snapshot));
      setNotice(`Confirmed all ${count} combinations and every normalized quantity saved. Unselected settings and saved orders are unchanged.`);
    } catch (cause) {
      if (seq !== sequence.current) return;
      state.current.uncertain = true; setError(cause.message); setBlocked(true); setReloaded(false); setCompared(false);
    } finally { if (seq === sequence.current) { state.current.busy = false; setBusy(false); } }
  }
  async function abandon() {
    if (state.current.busy || state.current.choosing) return;
    state.current.choosing = true;
    try {
      if (!(await confirm('Discard this retained draft and selection? An unconfirmed earlier save may still finish. No save will be replayed; any new selection must load fresh versions.'))) return;
      sequence.current++; setCategories([]); setSaved(null); setRows(null); setBlocked(false); setError(''); setNotice('Draft discarded. Select categories to load a fresh snapshot.');
    } finally { state.current.choosing = false; }
  }
  if (!allowed) return <section className="admin-panel admin-settings__section"><h2>Immunotherapy — Extract & Dilution</h2><p role="alert">Only Super Admin can configure these shared values.</p></section>;
  return <section className="admin-panel admin-settings__section imm-extract-settings" aria-busy={busy}>
    <h2>Extract & Dilution</h2>
    <p className="imm-extract-settings__purpose">One quantity table applies to every selected category–dosage combination. Saved orders stay unchanged.</p>
    <div className="imm-extract-settings__categories">
      <div className="imm-extract-settings__field"><label htmlFor="imm-extract-categories">Allergen Category</label>
        <ExtractMultiSelect id="imm-extract-categories" label="Allergen Category" values={categories} fetchPage={categoryPage}
          disabled={busy || blocked || selecting === 'dosages'} onChange={(values) => choose('categories', values)}
          onBusyChange={(value) => setSelecting((old) => value ? 'categories' : old === 'categories' ? '' : old)}
          scope="Select all eligible active and inactive categories · excludes Dilution · all pages · ignores search · future categories excluded" />
      </div>
      <div className="imm-extract-settings__field"><label htmlFor="imm-extract-dosages">Dosage</label>
        <ExtractMultiSelect id="imm-extract-dosages" label="Dosage" values={dosages} fetchPage={dosagePage}
          disabled={busy || blocked || selecting === 'categories'} onChange={(values) => choose('dosages', values)}
          onBusyChange={(value) => setSelecting((old) => value ? 'dosages' : old === 'dosages' ? '' : old)}
          scope="Select all canonical dosages · PD, DD, B1–B8 · ignores search" />
      </div>
    </div>
    <p className="imm-extract-settings__context" role="status"><strong>{categories.length} categories × {dosages.length} dosages = {count} combinations</strong> · Maximum {EXTRACT_MAX_TARGETS}; never split.</p>
    {!!count && <details><summary>All affected combinations</summary><ul>{categories.map((category) => <li key={category.id}>{category.name}{category.status === 'inactive' ? ' (inactive)' : ''} · {dosages.map((dose) => dose.name).join(', ')}</li>)}</ul></details>}
    {busy && <p className="admin-feedback" role="status">Loading, confirming or saving…</p>}
    {error && <p className="admin-feedback admin-feedback--error" role="alert">{error}</p>}
    {notice && <p className="admin-feedback" role="status">{notice}</p>}
    {rows && <div>
      <div className="imm-extract-settings__form-status">
        <p id="imm-extract-help" className="imm-extract-settings__hint">Ranked by Skin Test Result, highest first. Blank is not recorded, distinct from zero. Every mixed field requires an explicit replacement or Clear.</p>
        <span role="status">{dirty ? 'Unsaved changes' : unresolved ? 'Mixed saved values — no changes entered' : 'Saved snapshot loaded'}</span>
      </div>
      <fieldset disabled={!can.edit || busy || Boolean(selecting)}>
        <legend className="imm-extract-settings__sr-only">Edit six independent ranked quantity pairs</legend>
        <div className="imm-extract-settings__table-wrap" role="region" aria-label="Ranked quantities" tabIndex={0}><table className="imm-extract-settings__table">
          <caption className="imm-extract-settings__sr-only">Shared Extract and Dilution quantities in ml for all {count} selected combinations</caption>
          <thead><tr><th scope="col">Allergens in suborder</th><th scope="col">Extract (ml)</th><th scope="col">Dilution (ml)</th></tr></thead>
          <tbody>{[1, 2, 3].map((size) => <tr key={size}><th scope="row">{groupLabel(size)}</th>
            {fields.map((field) => <td key={field}>{rows.map((row, index) => {
              const [composition, rank] = EXTRACT_POSITIONS[index];
              if (composition !== size) return null;
              return <div key={index}><label htmlFor={`imm-pair-${index}-${field}`}>{rankLabel(rank)}</label>
                <input id={`imm-pair-${index}-${field}`} inputMode="decimal" value={row[field] ?? ''}
                  placeholder={row[field] === null ? 'Mixed — enter a replacement' : 'Not recorded'}
                  aria-label={`${field === 'extract' ? 'Extract' : 'Dilution'} in ml, ${groupLabel(size)}, ${rankLabel(rank)}`}
                  aria-describedby={`imm-extract-help imm-extract-saved-${index}-${field}`}
                  aria-invalid={row[field] !== null && Boolean(quantityError(row[field]))}
                  onChange={(event) => edit(index, field, event.target.value)} />
                <button type="button" className="imm-extract-settings__clear" onClick={() => edit(index, field, '')}
                  aria-label={`Clear ${field}, ${groupLabel(size)}, ${rankLabel(rank)} to not recorded`}>Clear to not recorded</button>
                <small id={`imm-extract-saved-${index}-${field}`} className="imm-extract-settings__saved-value">Saved: {savedQuantity(baseline?.[index]?.[field])}</small>
              </div>;
            })}</td>)}</tr>)}</tbody>
        </table></div>
      </fieldset>
      <details open={blocked}><summary>Compare saved values for each combination</summary>
        <div className="imm-extract-settings__comparison">{saved?.items.map((item) => <div key={`${item.categoryId}/${item.dosage}`}>
          <strong>{categories.find((category) => category.id === item.categoryId)?.name} · {item.dosage} · version {item.version}{item.version === 0 ? ' (not configured)' : ''}</strong>
          <ul>{item.rows.map((row, index) => <li key={index}>{groupLabel(row.compositionSize)}, {rankLabel(row.rank)}: Extract {savedQuantity(row.extract ?? '')}; Dilution {savedQuantity(row.dilution ?? '')}</li>)}</ul>
          {item.legacyRows && <p>Legacy category-only evidence retained (version {item.legacyVersion}); not applied to this dosage.</p>}
        </div>)}</div>
      </details>
      <div className="imm-extract-settings__actions">
        <button type="button" className="admin-button" disabled={!can.edit || busy || Boolean(selecting) || blocked || !dirty || unresolved} onClick={save}>Save all {count} combinations</button>
        <button type="button" className="admin-button admin-button--secondary" disabled={busy || blocked || Boolean(selecting) || !dirty}
          onClick={() => { touched.current.clear(); setRows(sharedRows(saved)); setError(''); setNotice('Quantity edits cancelled; saved mixed fields remain unresolved.'); }}>Cancel quantity edits</button>
        <button type="button" className="admin-button admin-button--secondary" disabled={busy || Boolean(selecting)} onClick={() => load()}>Reload saved quantities</button>
      </div>
    </div>}
    {blocked && <div className="imm-extract-settings__recovery">
      <p role="alert">Selection and edits retained. No automatic retry. Reload all saved combinations and compare before authorizing another write.</p>
      {!rows && <button type="button" className="admin-button" disabled={busy} onClick={() => load(categories, dosages, false)}>Reload saved</button>}
      {rows && reloaded && <><label><input type="checkbox" checked={compared} disabled={busy} onChange={(event) => setCompared(event.target.checked)} /> I compared every saved combination with my retained edits, including blanks and mixed fields.</label>
        <button type="button" className="admin-button admin-button--secondary" disabled={busy || !compared} onClick={() => {
          setBlocked(false); setReloaded(false); setError(''); setNotice('Comparison accepted. Any later save needs a new overwrite confirmation; nothing has been replayed.');
        }}>Use reloaded versions for next save</button></>}
      <button type="button" className="admin-button admin-button--secondary" disabled={busy} onClick={abandon}>Discard draft and choose again</button>
    </div>}
  </section>;
}
