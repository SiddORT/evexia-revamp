import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Plus, X } from 'lucide-react';
import AdminLayout from '../../../components/admin/AdminLayout.jsx';
import ConfirmationDialog from '../../../components/admin/ConfirmationDialog.jsx';
import { continueNavigation, setNavigationGuard } from '../../../auth/navigationGuard.js';
import { getTemplate, listLanguageChoices, saveTemplate, templateErrors, templatePayload, uploadPhoto } from '../../../services/stellergoTemplates.js';
import LanguageSlotPicker from './LanguageSlotPicker.jsx';
import PhotoCell from './PhotoCell.jsx';
import { useAdminDateFormatters } from '../../../components/admin/adminPreferences.js';
import { BASE, LIMITS, SavedSummary, codepoints, stamp } from './shared.jsx';
import { businessTextError, businessTextErrors } from '../../../services/masterValidation.js';

const blankDraft = () => ({ id: crypto.randomUUID(), version: 0, name: '', heading: '', languages: [null, null, null], items: [] });
const fromSaved = (t) => ({ id: t.id, version: t.version, name: t.name, heading: t.heading,
  languages: t.languages.map((l) => ({ id: l.id, name: l.name })),
  items: t.items.map((i) => ({ id: i.id, photo_id: i.photo_id, texts: { ...i.texts } })) });
// Dirty comparison uses only what would be saved, so off-selection texts kept in memory do not count.
const canonical = (d) => JSON.stringify({ n: d.name, h: d.heading, l: d.languages.map((l) => l?.id || null),
  i: d.items.map((i) => [i.id, i.photo_id, d.languages.map((l) => (l?.id ? i.texts[l.id] || '' : ''))]) });

function cellErrors(draft) {
  const e = businessTextErrors(draft, ['name', 'heading']);
  if (!draft.name.trim()) e.name = 'Enter a template name.';
  else if (codepoints(draft.name) > LIMITS.name) e.name = `Use at most ${LIMITS.name} characters.`;
  if (!draft.heading.trim()) e.heading = 'Enter the printed heading.';
  else if (codepoints(draft.heading) > LIMITS.heading) e.heading = `Use at most ${LIMITS.heading} characters.`;
  draft.languages.forEach((l, i) => { if (!l?.id) e[`lang:${i}`] = 'Choose a language.'; });
  draft.items.forEach((row) => {
    draft.languages.forEach((l) => {
      if (!l?.id) return;
      if (!row.texts[l.id]?.trim()) e[`${row.id}:${l.id}`] = `Enter ${l.name} text.`;
      else if (businessTextError(row.texts[l.id])) e[`${row.id}:${l.id}`] = businessTextError(row.texts[l.id]);
      else if (codepoints(row.texts[l.id]) > LIMITS.text) e[`${row.id}:${l.id}`] = `${l.name}: use at most ${LIMITS.text} characters (now ${codepoints(row.texts[l.id])}).`;
    });
    if (!row.photo_id) e[`${row.id}:photo`] = 'Upload a verified photograph.';
  });
  return e;
}

export default function StellergoEditor({ id }) {
  const [, navigate] = useLocation();
  const [load, setLoad] = useState({ loading: !!id, error: '', nonce: 0 });
  const [draft, setDraft] = useState(() => (id ? null : blankDraft()));
  const [baseline, setBaseline] = useState(() => (id ? '' : canonical(blankDraft())));
  const [savedIds, setSavedIds] = useState(() => new Set());
  const [pending, setPending] = useState({});
  const [photoErrors, setPhotoErrors] = useState({});
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [outcome, setOutcome] = useState(null); // { kind: 'unknown'|'conflict'|'error', message }
  const [snapshot, setSnapshot] = useState({ loading: false, data: null, error: '' });
  const [leave, setLeave] = useState(null);
  const [notice, setNotice] = useState('');
  const [catalogue, setCatalogue] = useState(null);
  const alive = useRef(true);
  const saveRef = useRef(null);
  const busy = useRef(false);
  const uploading = useRef(new Set());
  const captured = useRef(null);
  const frozenRef = useRef(false);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    if (!id) return undefined;
    const c = new AbortController();
    setLoad((s) => ({ ...s, loading: true, error: '' }));
    getTemplate(id, c.signal).then((t) => {
      if (c.signal.aborted) return;
      const d = fromSaved(t);
      setDraft(d); setBaseline(canonical(d)); setSavedIds(new Set(t.items.map((i) => i.id)));
      setLoad((s) => ({ ...s, loading: false }));
    }).catch((e) => { if (!c.signal.aborted) setLoad((s) => ({ ...s, loading: false, error: e.message || 'Template could not be loaded.' })); });
    return () => c.abort();
  }, [id, load.nonce]);

  const [catalogueError, setCatalogueError] = useState('');
  const [catalogueNonce, setCatalogueNonce] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    setCatalogueError('');
    listLanguageChoices({ limit: 3 }, c.signal)
      .then((d) => { if (!c.signal.aborted) setCatalogue(d.total); })
      .catch((e) => { if (!c.signal.aborted) { setCatalogue(null); setCatalogueError(e.message || 'Active language count could not be checked.'); } });
    return () => c.abort();
  }, [catalogueNonce]);

  const dirty = !!draft && canonical(draft) !== baseline;
  const anyPending = Object.values(pending).some(Boolean);
  // Freeze edits while saving or while an unknown outcome may still commit the captured body.
  const frozen = saving || outcome?.kind === 'unknown';
  frozenRef.current = frozen;
  const state = useRef({});
  state.current = { dirty, anyPending, saving, outcome };

  useEffect(() => setNavigationGuard((target) => {
    const s = state.current;
    if (s.anyPending || s.saving) { setNotice(s.saving ? 'Wait for the save to finish before leaving.' : 'Wait for photograph uploads to finish before leaving.'); return true; }
    if (s.outcome?.kind === 'unknown') { setNotice('The save outcome is unknown. Retry the original save or open the saved snapshot before leaving.'); return true; }
    if (!s.dirty && !s.outcome) return false;
    setLeave(target); return true;
  }), []);
  useEffect(() => {
    const warn = (e) => { const s = state.current; if (s.dirty || s.anyPending || s.saving) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const errs = useMemo(() => (draft ? cellErrors(draft) : {}), [draft]);
  const summary = useMemo(() => {
    if (!draft) return [];
    const over = [];
    if (codepoints(draft.name) > LIMITS.name) over.push(`Template name: use at most ${LIMITS.name} characters.`);
    if (codepoints(draft.heading) > LIMITS.heading) over.push(`Printed heading: use at most ${LIMITS.heading} characters.`);
    draft.items.forEach((row, n) => draft.languages.forEach((l) => {
      if (l?.id && codepoints(row.texts[l.id]) > LIMITS.text) over.push(`Row ${n + 1}: ${l.name} text exceeds ${LIMITS.text} characters.`);
    }));
    return [...templateErrors(draft), ...over];
  }, [draft]);
  const { timestamp } = useAdminDateFormatters();
  const shown = (key) => (showErrors ? errs[key] : undefined);

  const patch = (fn) => { if (frozenRef.current) return; setDraft((d) => fn(d)); };
  const setLang = (i, lang) => patch((d) => { const languages = [...d.languages]; languages[i] = lang; return { ...d, languages }; });
  const moveLanguage = (index, delta) => patch((d) => {
    const languages = [...d.languages];
    [languages[index], languages[index + delta]] = [languages[index + delta], languages[index]];
    return { ...d, languages };
  });
  const setText = (rowId, langId, value) => patch((d) => ({ ...d, items: d.items.map((r) => (r.id === rowId ? { ...r, texts: { ...r.texts, [langId]: value } } : r)) }));
  const move = (index, delta) => patch((d) => { const items = [...d.items]; const [r] = items.splice(index, 1); items.splice(index + delta, 0, r); return { ...d, items }; });
  const addRow = () => patch((d) => ({ ...d, items: [...d.items, { id: crypto.randomUUID(), photo_id: null, texts: {} }] }));
  const removeUnsaved = (rowId) => { if (savedIds.has(rowId) || uploading.current.has(rowId)) return; patch((d) => ({ ...d, items: d.items.filter((r) => r.id !== rowId) })); };

  async function upload(rowId, file) {
    // Synchronous guard closes the same-row double-pick race before state commits.
    if (uploading.current.has(rowId) || frozenRef.current) return;
    uploading.current.add(rowId);
    setPending((p) => ({ ...p, [rowId]: true })); setPhotoErrors((p) => ({ ...p, [rowId]: '' }));
    try {
      const asset = await uploadPhoto(draft.id, file);
      if (!alive.current) return;
      patch((d) => ({ ...d, items: d.items.map((r) => (r.id === rowId ? { ...r, photo_id: asset.id } : r)) }));
    } catch (e) {
      if (alive.current) setPhotoErrors((p) => ({ ...p, [rowId]: e.message || 'Upload failed. The previous photo is unchanged.' }));
    } finally {
      uploading.current.delete(rowId);
      if (alive.current) setPending((p) => ({ ...p, [rowId]: false }));
    }
  }

  async function submit(body) {
    busy.current = true; setSaving(true); setNotice('');
    try {
      const saved = await saveTemplate(body);
      if (!alive.current) return;
      captured.current = null;
      const d = fromSaved(saved);
      setDraft(d); setBaseline(canonical(d)); setSavedIds(new Set(saved.items.map((i) => i.id)));
      setOutcome(null); setSnapshot({ loading: false, data: null, error: '' });
      busy.current = false; setSaving(false);
      state.current = { ...state.current, dirty: false, saving: false, outcome: null };
      navigate(`${BASE}/${saved.id}`);
    } catch (e) {
      busy.current = false;
      if (!alive.current) return;
      setSaving(false);
      if (e?.status === 409) {
        setOutcome({ kind: 'conflict', message: 'A newer saved version exists, so this save was not applied. Your draft is kept. Open the saved snapshot and compare every row before deciding whether to overwrite it.' });
      } else if (e?.ambiguous || !e?.status || e.status >= 500) {
        setOutcome({ kind: 'unknown', message: `${e?.message || 'The save outcome is unknown.'} Your draft is kept and locked. Retry the original save; it reuses the same request and cannot create a duplicate version.` });
      } else {
        // Definite rejection: nothing was saved, so the next save gets a fresh request.
        captured.current = null;
        setOutcome({ kind: 'error', message: e.message || 'Save failed.' });
      }
    }
  }

  function save() {
    if (busy.current || uploading.current.size || captured.current) return;
    setShowErrors(true);
    if (summary.length || Object.keys(errs).length) {
      setNotice('Complete every highlighted field before saving.');
      requestAnimationFrame(() => document.querySelector('[aria-invalid="true"]')?.focus());
      return;
    }
    setOutcome(null);
    // Capture the exact body (with its request_id) once; retries reuse it unchanged.
    captured.current = Object.freeze(structuredClone(templatePayload(draft)));
    submit(captured.current);
  }
  function retryOriginal() {
    if (busy.current || !captured.current || outcome?.kind !== 'unknown') return;
    submit(captured.current);
  }

  async function openSnapshot() {
    setSnapshot({ loading: true, data: null, error: '' });
    try {
      const t = await getTemplate(draft.id);
      if (alive.current) setSnapshot({ loading: false, data: t, error: '' });
    } catch (e) {
      if (alive.current) setSnapshot({ loading: false, data: null, error: e?.status === 404
        ? 'No saved version is visible yet; the original request may still be pending. Retry original save safely.'
        : (e.message || 'Saved snapshot could not be loaded.') });
    }
  }
  // Deliberate rebase after a stale conflict only: keep authored edits, target the
  // inspected newer version, and drop the captured body so the next save gets a new request_id.
  function rebase() {
    const t = snapshot.data;
    if (!t || outcome?.kind !== 'conflict' || busy.current) return;
    captured.current = null;
    setDraft((d) => ({ ...d, version: t.version })); setSavedIds(new Set(t.items.map((i) => i.id)));
    setOutcome(null); setSnapshot({ loading: false, data: null, error: '' });
    setNotice(`Draft now targets saved version ${t.version}. Saving will replace it with version ${t.version + 1}.`);
  }

  const title = id ? 'Edit Stellergo template' : 'New Stellergo template';
  if (load.loading || (!draft && !load.error)) {
    return <AdminLayout title="Stellergo Kit Test" breadcrumb={{ loading: true }}><div className="stg" aria-busy="true">
      <div className="stg-skel" style={{ width: 260, height: 22 }} />
      {[0, 1, 2, 3].map((n) => <div key={n} className="stg-skel" style={{ height: 48 }} />)}
    </div></AdminLayout>;
  }
  if (load.error) {
    return <AdminLayout title="Stellergo Kit Test" breadcrumb={{ label: '' }}><div className="admin-empty" role="alert">
      <strong>Template could not be loaded</strong><p>{load.error}</p>
      <div className="stg-actions"><button type="button" className="admin-button" onClick={() => setLoad((s) => ({ ...s, nonce: s.nonce + 1 }))} data-testid="button-retry-load">Retry</button>
        <Link href={BASE} className="admin-button admin-button--secondary">Back to templates</Link></div>
    </div></AdminLayout>;
  }

  const takenIds = draft.languages.map((l) => l?.id).filter(Boolean);
  const blocked = frozen || anyPending || outcome?.kind === 'unknown' || outcome?.kind === 'conflict';
  return (
    <AdminLayout title="Stellergo Kit Test" breadcrumb={{ label: draft.name || (id ? 'Template' : ''), editing: !!id }}>
      <div className="stg">
        <div className="stg-head">
          <div>
            <h1>{title}</h1>
            <p>Blank allergy report template. Authored text and photographs only; patient details and results are filled on paper.</p>
            <span className="stg-meta">{draft.version ? `Editing from saved version ${draft.version}` : 'Not saved yet'}{dirty ? ' · Unsaved changes' : ''}</span>
          </div>
          <div className="stg-actions">
            <button type="button" className="admin-button admin-button--secondary" onClick={() => { if (!interceptLocal()) navigate(BASE); }} data-testid="button-cancel-editor">Cancel</button>
            <button ref={saveRef} type="button" className="admin-button" disabled={blocked} onClick={save} data-testid="button-save-template">
              {saving ? 'Saving…' : anyPending ? 'Waiting for uploads…' : `Save version ${draft.version + 1}`}
            </button>
          </div>
        </div>

        {notice && <div className="admin-feedback" role="status" data-testid="status-editor-notice">{notice}</div>}
        {outcome && (
          <div className={`stg-banner ${outcome.kind === 'error' ? 'stg-banner--error' : 'stg-banner--warn'}`} role="alert" data-testid={`status-save-${outcome.kind}`}>
            <strong>{outcome.kind === 'conflict' ? 'Saved version changed' : outcome.kind === 'unknown' ? 'Save outcome unknown' : 'Save failed'}</strong>
            <span>{outcome.message}</span>
            {outcome.kind !== 'error' && <div className="stg-actions">
              {outcome.kind === 'unknown' && <button type="button" className="admin-button" disabled={saving} onClick={retryOriginal} data-testid="button-retry-original-save">{saving ? 'Retrying…' : 'Retry original save'}</button>}
              <button type="button" className="admin-button admin-button--secondary" disabled={snapshot.loading || saving} onClick={openSnapshot} data-testid="button-open-snapshot">{snapshot.loading ? 'Loading snapshot…' : 'Open saved snapshot'}</button>
            </div>}
            {snapshot.error && <div className="stg-snapshot">{snapshot.error}</div>}
            {snapshot.data && <div className="stg-snapshot">
              <SavedSummary template={snapshot.data} full />
              <div className="stg-actions" style={{ marginTop: 8 }}>
                {outcome.kind === 'conflict' && snapshot.data.version > draft.version &&
                  <button type="button" className="admin-button admin-button--danger" onClick={rebase} data-testid="button-rebase-draft">I compared every row — keep my draft and replace version {snapshot.data.version}</button>}
                <a className="admin-button admin-button--secondary" href={`${import.meta.env.BASE_URL.replace(/\/$/, '')}${BASE}/${snapshot.data.id}`} target="_blank" rel="noopener" data-testid="link-snapshot-new-tab">Open preview in new tab</a>
              </div>
            </div>}
          </div>
        )}
        {catalogueError && (
          <div className="stg-banner stg-banner--error" role="alert" data-testid="status-catalogue-error">
            <strong>Active language count not checked</strong>
            <span>{catalogueError} This does not mean fewer than three languages are available.</span>
            <div><button type="button" className="admin-button admin-button--secondary" onClick={() => setCatalogueNonce((n) => n + 1)} data-testid="button-retry-catalogue">Retry check</button></div>
          </div>
        )}
        {!catalogueError && catalogue !== null && catalogue < 3 && (
          <div className="stg-banner stg-banner--warn" role="status" data-testid="status-catalogue-warning">
            <strong>Fewer than three active languages</strong>
            <span>The Language Master has {catalogue} active {catalogue === 1 ? 'language' : 'languages'}. Add or reactivate languages so three can be chosen. Already saved language choices stay valid.</span>
            <div><Link href="/admin/languages" className="admin-button admin-button--secondary">Open Language Master</Link></div>
          </div>
        )}
        {showErrors && summary.length > 0 && (
          <div className="stg-banner stg-banner--error" role="alert" data-testid="status-validation-summary">
            <strong>{summary.length} {summary.length === 1 ? 'item needs' : 'items need'} attention</strong>
            <ul className="stg-summary">{summary.map((m) => <li key={m}>{m}</li>)}</ul>
          </div>
        )}

        <section className="stg-section">
          <header><h2>Template</h2><span className="stg-meta">Printed on page 1</span></header>
          <div className="stg-section__body stg-fields">
            <label className="stg-field">Template name
              <input value={draft.name} maxLength={LIMITS.name} disabled={frozen} aria-invalid={!!shown('name') || undefined} aria-describedby={shown('name') ? 'stg-name-error' : undefined} onChange={(e) => patch((d) => ({ ...d, name: e.target.value }))} data-testid="input-template-name" />
              {shown('name') && <span id="stg-name-error" className="stg-err">{shown('name')}</span>}
            </label>
            <label className="stg-field">Printed heading
              <input value={draft.heading} maxLength={LIMITS.heading} disabled={frozen} aria-invalid={!!shown('heading') || undefined} aria-describedby={shown('heading') ? 'stg-heading-error' : undefined} onChange={(e) => patch((d) => ({ ...d, heading: e.target.value }))} data-testid="input-template-heading" />
              {shown('heading') && <span id="stg-heading-error" className="stg-err">{shown('heading')}</span>}
            </label>
          </div>
        </section>

        <section className="stg-section">
          <header><h2>Languages</h2><span className="stg-meta">Exactly three, in column order. Text is never translated automatically.</span></header>
          <div className="stg-section__body">
            <div className="stg-slots">
              {draft.languages.map((l, i) => (
                <div key={i}>
                  <LanguageSlotPicker index={i} value={l} takenIds={takenIds} invalid={!!shown(`lang:${i}`)} disabled={frozen} onChoose={(lang) => setLang(i, lang)} />
                  <div className="stg-actions" style={{ marginTop: 6 }}>
                    <button type="button" className="admin-icon-button" aria-label={`Move language column ${i + 1} earlier`} disabled={frozen || i === 0} onClick={() => moveLanguage(i, -1)}><ArrowLeft size={15} aria-hidden="true" /></button>
                    <button type="button" className="admin-icon-button" aria-label={`Move language column ${i + 1} later`} disabled={frozen || i === 2} onClick={() => moveLanguage(i, 1)}><ArrowRight size={15} aria-hidden="true" /></button>
                  </div>
                  {shown(`lang:${i}`) && <span className="stg-err">{shown(`lang:${i}`)}</span>}
                </div>
              ))}
            </div>
            <span className="stg-meta">Changing a language keeps text typed for the previous one in this editor; only the three selected columns are saved.</span>
          </div>
        </section>

        <section className="stg-section">
          <header><h2>Test items</h2><span className="stg-meta">{draft.items.length} {draft.items.length === 1 ? 'row' : 'rows'} · Wheal and Erythema columns print blank</span></header>
          <div className="admin-table-scroll" tabIndex={0} aria-label="Test item rows">
            <table className="stg-grid">
              <thead><tr>
                <th scope="col">#</th>
                {draft.languages.map((l, i) => <th key={i} scope="col">{l?.name || `Language ${i + 1}`}</th>)}
                <th scope="col">Photo</th><th scope="col"><span className="sr-only">Row controls</span></th>
              </tr></thead>
              <tbody>
                {draft.items.map((row, index) => {
                  const isNew = !savedIds.has(row.id);
                  return (
                    <tr key={row.id} data-new={isNew} data-testid={`row-item-${row.id}`}>
                      <td className="stg-serial">{index + 1}</td>
                      {draft.languages.map((l, i) => (
                        <td key={i} className="stg-cell">
                          {l?.id ? <>
                            <textarea maxLength={LIMITS.text} disabled={frozen} aria-label={`Row ${index + 1} ${l.name}`} value={row.texts[l.id] || ''} aria-invalid={!!shown(`${row.id}:${l.id}`) || undefined} aria-describedby={shown(`${row.id}:${l.id}`) ? `stg-error-${row.id}-${l.id}` : undefined}
                              onChange={(e) => setText(row.id, l.id, e.target.value)} data-testid={`input-row-${row.id}-lang-${i}`} />
                            {shown(`${row.id}:${l.id}`) && <span id={`stg-error-${row.id}-${l.id}`} className="stg-err">{shown(`${row.id}:${l.id}`)}</span>}
                          </> : <span className="stg-meta">Choose language {i + 1} first</span>}
                        </td>
                      ))}
                      <td><PhotoCell templateId={draft.id} row={row} serial={index + 1} pending={!!pending[row.id]} disabled={frozen}
                        error={photoErrors[row.id] || shown(`${row.id}:photo`)} onUpload={(f) => upload(row.id, f)} /></td>
                      <td>
                        <div className="stg-ctrl">
                          <button type="button" className="admin-icon-button" aria-label={`Move row ${index + 1} up`} disabled={index === 0 || frozen} onClick={() => move(index, -1)} data-testid={`button-move-up-${row.id}`}><ArrowUp size={15} aria-hidden="true" /></button>
                          <button type="button" className="admin-icon-button" aria-label={`Move row ${index + 1} down`} disabled={index === draft.items.length - 1 || frozen} onClick={() => move(index, 1)} data-testid={`button-move-down-${row.id}`}><ArrowDown size={15} aria-hidden="true" /></button>
                          {isNew && <button type="button" className="admin-icon-button" aria-label={`Remove unsaved row ${index + 1}`} disabled={!!pending[row.id] || frozen} onClick={() => removeUnsaved(row.id)} data-testid={`button-remove-row-${row.id}`}><X size={15} aria-hidden="true" /></button>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!draft.items.length && <tr><td colSpan={6}><div className="admin-empty" style={{ padding: 20 }}>
                  <strong>No test items yet</strong><p>Add a row for each allergen tested. Every row needs text in all three languages and a photograph.</p>
                </div></td></tr>}
              </tbody>
            </table>
          </div>
          <div className="stg-pager">
            <span className="stg-meta">Saved rows stay in place and can be reordered; only rows added in this session can be removed.</span>
            <button type="button" className="admin-button admin-button--secondary" disabled={frozen || draft.items.length >= 200} onClick={addRow} data-testid="button-add-row"><Plus size={15} aria-hidden="true" /> Add row</button>
          </div>
        </section>
        {draft.version > 0 && stamp(draft, timestamp) && <span className="stg-meta">{stamp(draft, timestamp)}</span>}
      </div>
      {leave && <ConfirmationDialog title="Discard unsaved template changes?" description="Your unsaved edits to this template will be lost. Saved versions are not affected." actionLabel="Discard and leave" destructive
        returnFocusRef={saveRef} onClose={() => setLeave(null)} onConfirm={() => { const t = leave; setLeave(null); state.current = { ...state.current, dirty: false, outcome: null }; setBaseline(canonical(draft)); setOutcome(null); continueNavigation(t, navigate); }} />}
    </AdminLayout>
  );

  function interceptLocal() {
    const s = state.current;
    if (s.anyPending || s.saving) { setNotice('Wait for uploads or the save to finish before leaving.'); return true; }
    if (s.outcome?.kind === 'unknown') { setNotice('The save outcome is unknown. Retry the original save before leaving.'); return true; }
    if (s.dirty || s.outcome) { setLeave({ kind: 'href', href: BASE }); return true; }
    return false;
  }
}
