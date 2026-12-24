import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { BookOpen, GripVertical, RefreshCw, X } from 'lucide-react';
import AdminLayout from '../../../components/admin/AdminLayout.jsx';
import ConfirmationDialog from '../../../components/admin/ConfirmationDialog.jsx';
import { continueNavigation, setNavigationGuard } from '../../../auth/navigationGuard.js';
import { allergenEligible, getAllergen, getTemplate, itemLabel, listLanguageChoices, saveTemplate, templateErrors, templatePayload } from '../../../services/stellergoTemplates.js';
import AllergenPicker from './AllergenPicker.jsx';
import LanguageSlotPicker from './LanguageSlotPicker.jsx';
import PhotoCell from './PhotoCell.jsx';
import { VisibilityDialog, VisibilityFields, visibilityComplete, visibilityLabel } from './Visibility.jsx';
import { useAdminDateFormatters } from '../../../components/admin/adminPreferences.js';
import { BASE, LIMITS, SavedSummary, codepoints, stamp } from './shared.jsx';
import { businessTextErrors } from '../../../services/masterValidation.js';

const blankDraft = () => ({ id: crypto.randomUUID(), version: 0, name: '', heading: '', languages: [null, null, null], items: [], visibility: { mode: '', zones: [] } });
const ROWS = 10;
const NO_VISIBILITY = 'Choose who can see this template.';
const fromSaved = (t) => ({ visibility: t.visibility, id: t.id, version: t.version, name: t.name, heading: t.heading,
  created_at: t.created_at, updated_at: t.updated_at,
  created_by_name: t.created_by_name, updated_by_name: t.updated_by_name,
  languages: t.languages.map((l) => ({ id: l.id, name: l.name })),
  // Reopened rows keep their frozen snapshot texts/photos until an explicit per-row refresh.
  items: t.items.map((i) => ({ id: i.id, revision: i.revision, texts: { ...i.texts }, photo_id: i.photo_id, source: 'snapshot' })) });
const fromLibrary = (a) => ({ id: a.id, revision: a.revision, name: a.name, texts: { ...a.texts }, photo_id: a.photo?.id || null, source: 'library' });
// Dirty comparison uses only what would be saved: selected entries and their revisions.
const canonical = (d) => JSON.stringify({ n: d.name, h: d.heading, l: d.languages.map((l) => l?.id || null),
  i: d.items.map((i) => [i.id, i.revision]),
  // Saved templates change visibility separately, never through a version save.
  v: d.version || !d.visibility.mode ? null : [d.visibility.mode, d.visibility.zones.map((z) => z.id).sort()] });

function cellErrors(draft) {
  const e = businessTextErrors(draft, ['name', 'heading']);
  if (!draft.name.trim()) e.name = 'Enter a template name.';
  else if (codepoints(draft.name) > LIMITS.name) e.name = `Use at most ${LIMITS.name} characters.`;
  if (!draft.heading.trim()) e.heading = 'Enter the printed heading.';
  else if (codepoints(draft.heading) > LIMITS.heading) e.heading = `Use at most ${LIMITS.heading} characters.`;
  if (!draft.version && !visibilityComplete(draft.visibility)) e.visibility = NO_VISIBILITY;
  draft.languages.forEach((l, i) => { if (!l?.id) e[`lang:${i}`] = 'Choose a language.'; });
  draft.items.forEach((row) => {
    draft.languages.forEach((l) => {
      if (!l?.id) return;
      if (codepoints(row.texts[l.id]) > LIMITS.text) e[`${row.id}:${l.id}`] = `${l.name}: library text exceeds ${LIMITS.text} characters.`;
    });
    if (!row.photo_id) e[`${row.id}:photo`] = 'No verified library photograph. Attach one in the library, then refresh this row.';
  });
  return e;
}

export default function StellergoEditor({ id }) {
  const [, navigate] = useLocation();
  const [load, setLoad] = useState({ loading: !!id, error: '', nonce: 0 });
  const [draft, updateDraft] = useState(() => (id ? null : blankDraft()));
  // Serialize draft mutations immediately, including multiple actions before React renders.
  const draftRef = useRef(draft);
  const setDraft = (change) => {
    const next = typeof change === 'function' ? change(draftRef.current) : change;
    draftRef.current = next;
    updateDraft(next);
  };
  const [baseline, setBaseline] = useState(() => (id ? '' : canonical(blankDraft())));
  const [savedIds, setSavedIds] = useState(() => new Set());
  const [pending, setPending] = useState({});
  const [rowErrors, setRowErrors] = useState({});
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [outcome, setOutcome] = useState(null); // { kind: 'unknown'|'conflict'|'error', message }
  const [snapshot, setSnapshot] = useState({ loading: false, data: null, error: '' });
  const [leave, setLeave] = useState(null);
  const [notice, setNotice] = useState('');
  const [catalogue, setCatalogue] = useState(null);
  const [rowPage, setRowPage] = useState(0);
  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const [dragLang, setDragLang] = useState({ from: null, over: null });
  const [dragRow, setDragRow] = useState({ from: null, over: null });
  const dragLangFrom = useRef(null);
  const dragRowFrom = useRef(null);
  const alive = useRef(true);
  const saveRef = useRef(null);
  const busy = useRef(false);
  const refreshing = useRef(new Set());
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
    if (s.anyPending || s.saving) { setNotice(s.saving ? 'Wait for the save to finish before leaving.' : 'Wait for library refreshes to finish before leaving.'); return true; }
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
      if (l?.id && codepoints(row.texts[l.id]) > LIMITS.text) over.push(`Row ${n + 1}: ${l.name} library text exceeds ${LIMITS.text} characters.`);
    }));
    if (!draft.version && !visibilityComplete(draft.visibility)) over.push(NO_VISIBILITY);
    return [...templateErrors(draft), ...over];
  }, [draft]);
  const { timestamp } = useAdminDateFormatters();
  const shown = (key) => (showErrors ? errs[key] : undefined);

  const patch = (fn) => { if (frozenRef.current) return; setDraft((d) => fn(d)); };
  const setLang = (i, lang) => patch((d) => { const languages = [...d.languages]; languages[i] = lang; return { ...d, languages }; });
  const reorderLanguage = (from, to) => patch((d) => {
    if (from === to || from < 0 || to < 0 || from >= d.languages.length || to >= d.languages.length) return d;
    const languages = [...d.languages];
    const [moved] = languages.splice(from, 1);
    languages.splice(to, 0, moved);
    return { ...d, languages };
  });
  const reorderItem = (from, to) => patch((d) => {
    if (from === to || from < 0 || to < 0 || from >= d.items.length || to >= d.items.length) return d;
    const items = [...d.items];
    const [moved] = items.splice(from, 1);
    items.splice(to, 0, moved);
    return { ...d, items };
  });
  const showRow = (index) => setRowPage(Math.floor(index / ROWS));
  // Typed positions reach any page; the view follows the moved row.
  const moveTo = (from, input) => {
    const to = Math.min(Math.max(Math.trunc(Number(input.value)) || from + 1, 1), draftRef.current.items.length) - 1;
    input.value = String(from + 1);
    if (to === from || frozenRef.current) return;
    reorderItem(from, to);
    showRow(to);
  };
  const clearLangDrag = () => { dragLangFrom.current = null; setDragLang({ from: null, over: null }); };
  const clearRowDrag = () => { dragRowFrom.current = null; setDragRow({ from: null, over: null }); };
  function addAllergens(entries) {
    if (!alive.current || frozenRef.current || busy.current) {
      return { error: 'The editor is locked. Nothing was added.' };
    }
    const current = draftRef.current;
    const seen = new Set(current.items.map((r) => r.id));
    const additions = entries.filter((a) => {
      if (seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    });
    if (additions.some((a) => !allergenEligible(a))) {
      return { error: 'A selected entry is no longer eligible. Nothing was added. Review the library and select again.' };
    }
    if (current.items.length + additions.length > 200) {
      return { error: `The template allows 200 items. ${additions.length} selected entries need space, but only ${200 - current.items.length} spaces remain. Nothing was added; reduce your selection.` };
    }
    setDraft({ ...current, items: [...current.items, ...additions.map(fromLibrary)] });
    if (additions.length) showRow(current.items.length);
    setNotice(`${additions.length} library ${additions.length === 1 ? 'entry added' : 'entries added'} to the unsaved draft. Save the template explicitly to keep these changes.`);
    return { added: additions.length };
  }
  const removeUnsaved = (rowId) => { if (savedIds.has(rowId) || refreshing.current.has(rowId)) return; patch((d) => ({ ...d, items: d.items.filter((r) => r.id !== rowId) })); };

  // Explicit per-row refresh: adopts the current library revision (texts + photo) for this row only.
  async function refreshRow(rowId) {
    if (refreshing.current.has(rowId) || frozenRef.current) return;
    refreshing.current.add(rowId);
    setPending((p) => ({ ...p, [rowId]: true })); setRowErrors((p) => ({ ...p, [rowId]: '' }));
    try {
      const a = await getAllergen(rowId);
      if (!alive.current) return;
      if (a.status !== 'active') {
        setRowErrors((p) => ({ ...p, [rowId]: 'This library entry is inactive. Your draft row and its content are unchanged. Review the selection before saving a new template version; previously saved templates and PDFs remain readable.' }));
        return;
      }
      patch((d) => ({ ...d, items: d.items.map((r) => (r.id === rowId ? fromLibrary(a) : r)) }));
      setNotice(`Row refreshed to library revision ${a.revision}. Review it before saving.`);
    } catch (e) {
      if (alive.current) setRowErrors((p) => ({ ...p, [rowId]: e.message || 'Library entry could not be loaded. The row is unchanged.' }));
    } finally {
      refreshing.current.delete(rowId);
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
        const failedRow = /^Row (\d+)/.exec(e.message || '');
        if (failedRow) showRow(Number(failedRow[1]) - 1);
        setOutcome({ kind: 'conflict', message: `${e.message ? `${e.message} ` : ''}This save was not applied and your draft is kept. Either a newer template version exists or a selected library entry changed. Open the saved snapshot to compare, or refresh the affected rows below and review them before saving again.` });
      } else if (e?.ambiguous || !e?.status || e.status >= 500) {
        setOutcome({ kind: 'unknown', message: `${e?.message || 'The save outcome is unknown.'} Your draft is kept and locked. Retry the original save; it reuses the same request and cannot create a duplicate version.` });
      } else {
        // Definite rejection: nothing was saved, so the next save gets a fresh request.
        captured.current = null;
        const invalidRow = /^Row (\d+)/.exec(e.message || '');
        if (invalidRow) showRow(Number(invalidRow[1]) - 1);
        setOutcome({ kind: 'error', message: e.message || 'Save failed.' });
      }
    }
  }

  function save() {
    if (busy.current || refreshing.current.size || captured.current) return;
    setShowErrors(true);
    if (summary.length || Object.keys(errs).length) {
      setNotice('Complete every highlighted field before saving.');
      const invalid = draft.items.findIndex((row) => Object.keys(errs).some((key) => key.startsWith(`${row.id}:`)));
      if (invalid >= 0) showRow(invalid);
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
  // Explicit review after a catalogue conflict: release the captured body so a reviewed draft can be saved with a new request.
  function releaseConflict() {
    if (outcome?.kind !== 'conflict' || busy.current) return;
    captured.current = null; setOutcome(null); setSnapshot({ loading: false, data: null, error: '' });
    setNotice('Captured save released. Saving again sends your reviewed rows as a new request.');
  }
  // Deliberate rebase after a stale conflict only: keep authored edits, target the
  // inspected newer version, and drop the captured body so the next save gets a new request_id.
  function rebase() {
    const t = snapshot.data;
    if (!t || outcome?.kind !== 'conflict' || busy.current) return;
    captured.current = null;
    setDraft((d) => ({
      ...d,
      visibility: t.visibility,
      version: t.version,
      created_at: t.created_at,
      updated_at: t.updated_at,
      created_by_name: t.created_by_name,
      updated_by_name: t.updated_by_name,
    }));
    setSavedIds(new Set(t.items.map((i) => i.id)));
    setOutcome(null); setSnapshot({ loading: false, data: null, error: '' });
    setNotice(`Draft now targets saved version ${t.version}. Saving will replace it with version ${t.version + 1}.`);
  }

  const title = id ? 'Edit Stellergo Template' : 'Add Stellergo Template';
  if (load.loading || (!draft && !load.error)) {
    return <AdminLayout title={title} breadcrumb={{ loading: true }}><div className="stg" aria-busy="true">
      <div className="stg-skel" style={{ width: 260, height: 22 }} />
      {[0, 1, 2, 3].map((n) => <div key={n} className="stg-skel" style={{ height: 48 }} />)}
    </div></AdminLayout>;
  }
  if (load.error) {
    return <AdminLayout title={title} breadcrumb={{ label: '' }}><div className="admin-empty" role="alert">
      <strong>Template could not be loaded</strong><p>{load.error}</p>
      <div className="stg-actions"><button type="button" className="admin-button" onClick={() => setLoad((s) => ({ ...s, nonce: s.nonce + 1 }))} data-testid="button-retry-load">Retry</button>
        <Link href={BASE} className="admin-button admin-button--secondary">Back to templates</Link></div>
    </div></AdminLayout>;
  }

  const pages = Math.max(1, Math.ceil(draft.items.length / ROWS));
  const page = Math.min(rowPage, pages - 1);
  const first = page * ROWS;
  const takenIds = draft.languages.map((l) => l?.id).filter(Boolean);
  const blocked = frozen || anyPending || outcome?.kind === 'unknown' || outcome?.kind === 'conflict';
  return (
    <AdminLayout title={title} breadcrumb={{ label: draft.name || (id ? 'Template' : ''), editing: !!id }}>
      <div className="stg">
        <div className="stg-head">
          <div>
            <h1>{title}</h1>
            <span className="stg-meta">{draft.version ? `Editing from saved version ${draft.version}` : 'Not saved yet'}{dirty ? ' · Unsaved changes' : ''}</span>
          </div>
          <div className="stg-actions">
            <button type="button" className="admin-button admin-button--secondary" onClick={() => { if (!interceptLocal()) navigate(BASE); }} data-testid="button-cancel-editor">Cancel</button>
            <button ref={saveRef} type="button" className="admin-button" disabled={blocked} onClick={save} data-testid="button-save-template">
              {saving ? 'Saving…' : anyPending ? 'Refreshing rows…' : `Save version ${draft.version + 1}`}
            </button>
          </div>
        </div>

        {notice && <div className="admin-feedback" role="status" data-testid="status-editor-notice">{notice}</div>}
        {outcome && (
          <div className={`stg-banner ${outcome.kind === 'error' ? 'stg-banner--error' : 'stg-banner--warn'}`} role="alert" data-testid={`status-save-${outcome.kind}`}>
            <strong>{outcome.kind === 'conflict' ? 'Saved version changed' : outcome.kind === 'unknown' ? 'Save outcome unknown' : 'Save failed'}</strong>
            <span>{outcome.message}</span>
            {outcome.kind !== 'error' && <div className="stg-actions">
              {outcome.kind === 'conflict' && <button type="button" className="admin-button admin-button--secondary" onClick={releaseConflict} data-testid="button-release-conflict">I reviewed the rows — allow a new save</button>}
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
          <header><h2>Visibility</h2></header>
          <div className="stg-section__body">
            {draft.version ? (
              <div className="stg-actions">
                <span data-testid="text-visibility">{visibilityLabel(draft.visibility)}</span>
                <button type="button" className="admin-button admin-button--secondary" disabled={frozen} onClick={() => setVisibilityOpen(true)} data-testid="button-change-visibility">Change visibility</button>
              </div>
            ) : (
              <VisibilityFields id="new-visibility" value={draft.visibility} disabled={frozen} invalid={!!shown('visibility')}
                onChange={(visibility) => patch((d) => ({ ...d, visibility }))} />
            )}
            {shown('visibility') && <span className="stg-err" role="alert">{shown('visibility')}</span>}
          </div>
        </section>

        <section className="stg-section">
          <header><h2>Languages</h2><span className="stg-meta">Exactly three, in column order. Drag to reorder. Text is never translated automatically.</span></header>
          <div className="stg-section__body">
            <div className="stg-slots" onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragLang((s) => (s.over === null ? s : { ...s, over: null })); }}>
              {draft.languages.map((l, i) => (
                <div
                  key={i}
                  className="stg-slot-wrap"
                  draggable={!frozen}
                  data-dragging={dragLang.from === i || undefined}
                  data-drag-over={(dragLang.over === i && dragLang.from !== null && dragLang.from !== i) || undefined}
                  data-testid={`slot-language-${i}`}
                  onDragStart={(e) => {
                    if (frozen || e.target.closest('.stg-picker, input, textarea')) { e.preventDefault(); return; }
                    dragLangFrom.current = i;
                    setDragLang({ from: i, over: i });
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('application/x-stellergo-lang', String(i));
                  }}
                  onDragOver={(e) => {
                    if (frozen || dragLangFrom.current === null) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    setDragLang((s) => (s.over === i ? s : { ...s, over: i }));
                  }}
                  onDrop={(e) => {
                    if (frozen || dragLangFrom.current === null) return;
                    e.preventDefault();
                    const from = dragLangFrom.current;
                    clearLangDrag();
                    if (from !== null && from !== i) reorderLanguage(from, i);
                  }}
                  onDragEnd={clearLangDrag}
                >
                  <LanguageSlotPicker
                    index={i}
                    value={l}
                    takenIds={takenIds}
                    invalid={!!shown(`lang:${i}`)}
                    disabled={frozen}
                    onChoose={(lang) => setLang(i, lang)}
                    dragHandle={
                      <span
                        className="stg-drag-handle"
                        data-disabled={frozen || undefined}
                        title={frozen ? undefined : `Drag to reorder column ${i + 1}`}
                        aria-label={`Drag to reorder language column ${i + 1}`}
                        data-testid={`drag-language-${i}`}
                      >
                        <GripVertical size={15} aria-hidden="true" />
                      </span>
                    }
                  />
                  {shown(`lang:${i}`) && <span className="stg-err">{shown(`lang:${i}`)}</span>}
                </div>
              ))}
            </div>
            <span className="stg-meta">Names come from each library revision. Missing names can be saved and print as blank cells. To adopt names added later, explicitly refresh the row and save a new version.</span>
          </div>
        </section>

        <section className="stg-section">
          <header><h2>Test items</h2><span className="stg-meta">{draft.items.length} {draft.items.length === 1 ? 'row' : 'rows'} · Drag rows to reorder · Wheal and Erythema columns print blank</span></header>
          <div className="admin-table-scroll" tabIndex={0} aria-label="Test item rows">
            <table className="stg-grid">
              <thead><tr>
                <th scope="col">#</th>
                {draft.languages.map((l, i) => <th key={i} scope="col">{l?.name || `Language ${i + 1}`}</th>)}
                <th scope="col">Photo</th><th scope="col">Library revision</th><th scope="col"><span className="sr-only">Row controls</span></th>
              </tr></thead>
              <tbody onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragRow((s) => (s.over === null ? s : { ...s, over: null })); }}>
                {draft.items.slice(first, first + ROWS).map((row, pageIndex) => {
                  const index = first + pageIndex;
                  const isNew = !savedIds.has(row.id);
                  const label = itemLabel(row, draft.languages);
                  const canDragRow = !frozen && draft.items.length > 1;
                  const dropEdge = dragRow.over === index && dragRow.from !== null && dragRow.from !== index
                    ? (dragRow.from < index ? 'after' : 'before')
                    : undefined;
                  return (
                    <tr
                      key={row.id}
                      draggable={canDragRow}
                      data-new={isNew}
                      data-dragging={dragRow.from === index || undefined}
                      data-drag-over={dropEdge}
                      data-testid={`row-item-${row.id}`}
                      onDragStart={(e) => {
                        if (!canDragRow || e.target.closest('button, a, input, textarea')) { e.preventDefault(); return; }
                        dragRowFrom.current = index;
                        setDragRow({ from: index, over: index });
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('application/x-stellergo-row', row.id);
                      }}
                      onDragOver={(e) => {
                        if (frozen || dragRowFrom.current === null) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        setDragRow((s) => (s.over === index ? s : { ...s, over: index }));
                      }}
                      onDrop={(e) => {
                        if (frozen || dragRowFrom.current === null) return;
                        e.preventDefault();
                        const from = dragRowFrom.current;
                        clearRowDrag();
                        if (from !== null && from !== index) reorderItem(from, index);
                      }}
                      onDragEnd={clearRowDrag}
                    >
                      <td className="stg-serial">
                        <span className="stg-serial__inner">
                          <span
                            className="stg-drag-handle"
                            data-disabled={!canDragRow || undefined}
                            title={canDragRow ? `Drag to reorder row ${index + 1}` : undefined}
                            aria-label={`Drag to reorder row ${index + 1}`}
                            data-testid={`drag-row-${row.id}`}
                          >
                            <GripVertical size={15} aria-hidden="true" />
                          </span>
                          <input key={`${row.id}-${index}`} className="stg-position" type="number" min={1} max={draft.items.length} defaultValue={index + 1}
                            disabled={frozen} aria-label={`Position of row ${index + 1}; type a new position and press Enter`} data-testid={`input-position-${row.id}`}
                            onBlur={(e) => moveTo(index, e.target)} onKeyDown={(e) => {
                              if (e.key !== 'Enter') return;
                              e.preventDefault(); moveTo(index, e.target);
                              requestAnimationFrame(() => document.querySelector(`[data-testid="input-position-${row.id}"]`)?.focus());
                            }} />
                        </span>
                      </td>
                      {draft.languages.map((l, i) => (
                        <td key={i} className="stg-cell">
                          {l?.id ? <>
                            <span className="stg-readonly" aria-invalid={!!shown(`${row.id}:${l.id}`) || undefined} tabIndex={shown(`${row.id}:${l.id}`) ? -1 : undefined}
                              aria-describedby={shown(`${row.id}:${l.id}`) ? `stg-error-${row.id}-${l.id}` : undefined} data-testid={`text-row-${row.id}-lang-${i}`}>
                              {row.texts[l.id] || <span className="stg-meta">Blank when saved and printed</span>}
                            </span>
                            {shown(`${row.id}:${l.id}`) && <span id={`stg-error-${row.id}-${l.id}`} className="stg-err">{shown(`${row.id}:${l.id}`)}</span>}
                          </> : <span className="stg-meta">Choose language {i + 1} first</span>}
                        </td>
                      ))}
                      <td>
                        <PhotoCell templateId={draft.id} version={draft.version || undefined} row={row} serial={index + 1} />
                        {shown(`${row.id}:photo`) && <span className="stg-err" role="alert">{shown(`${row.id}:photo`)}</span>}
                      </td>
                      <td>
                        <span className="stg-chip stg-chip--ver" data-testid={`text-row-revision-${row.id}`}>r{row.revision}</span>
                        <div className="stg-meta">{row.source === 'snapshot' ? 'Saved snapshot' : 'From library'}</div>
                        <button type="button" className="admin-button admin-button--secondary" style={{ marginTop: 6 }} disabled={frozen || !!pending[row.id]} onClick={() => refreshRow(row.id)}
                          aria-label={`Refresh row ${index + 1} ${label} from library`} data-testid={`button-refresh-row-${row.id}`}>
                          <RefreshCw size={13} aria-hidden="true" /> {pending[row.id] ? 'Refreshing…' : 'Refresh'}
                        </button>
                        {rowErrors[row.id] && <span className="stg-err" role="alert">{rowErrors[row.id]}</span>}
                      </td>
                      <td>
                        <div className="stg-ctrl">
                          {isNew && <button type="button" className="admin-icon-button" aria-label={`Remove unsaved row ${index + 1}`} disabled={!!pending[row.id] || frozen} onClick={() => removeUnsaved(row.id)} data-testid={`button-remove-row-${row.id}`}><X size={15} aria-hidden="true" /></button>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!draft.items.length && <tr><td colSpan={7}><div className="admin-empty" style={{ padding: 20 }}>
                  <strong>No test items yet</strong><p>Add allergens from the library.</p>
                </div></td></tr>}
              </tbody>
            </table>
          </div>
          <div className="stg-pager">
            <span className="stg-meta" data-testid="text-rows-range">{draft.items.length ? `${first + 1}–${Math.min(first + ROWS, draft.items.length)} of ${draft.items.length}` : ''}</span>
            <span className="stg-actions">
              <button type="button" className="admin-button admin-button--secondary" disabled={page === 0} onClick={() => setRowPage(page - 1)} data-testid="button-rows-prev">Previous</button>
              <button type="button" className="admin-button admin-button--secondary" disabled={page >= pages - 1} onClick={() => setRowPage(page + 1)} data-testid="button-rows-next">Next</button>
            </span>
          </div>
          <div className="stg-section__body">
            <div className="stg-actions">
              <AllergenPicker selectedIds={draft.items.map((r) => r.id)} languages={draft.languages} onAddSelected={addAllergens} disabled={frozen} full={draft.items.length >= 200} />
              <Link href={`${BASE}/allergens`} className="admin-button admin-button--secondary" data-testid="link-open-library"><BookOpen size={15} aria-hidden="true" /> Library</Link>
            </div>
          </div>
        </section>
        {draft.version > 0 && stamp(draft, timestamp) && <span className="stg-meta">{stamp(draft, timestamp)}</span>}
      </div>
      {visibilityOpen && <VisibilityDialog template={draft} onClose={() => setVisibilityOpen(false)}
        onSaved={(visibility) => { setDraft((d) => ({ ...d, visibility })); setVisibilityOpen(false); setNotice('Visibility saved.'); }} />}
      {leave && <ConfirmationDialog title="Discard unsaved template changes?" description="Your unsaved edits to this template will be lost. Saved versions are not affected." actionLabel="Discard and leave" destructive
        returnFocusRef={saveRef} onClose={() => setLeave(null)} onConfirm={() => { const t = leave; setLeave(null); state.current = { ...state.current, dirty: false, outcome: null }; setBaseline(canonical(draft)); setOutcome(null); continueNavigation(t, navigate); }} />}
    </AdminLayout>
  );

  function interceptLocal() {
    const s = state.current;
    if (s.anyPending || s.saving) { setNotice('Wait for row refreshes or the save to finish before leaving.'); return true; }
    if (s.outcome?.kind === 'unknown') { setNotice('The save outcome is unknown. Retry the original save before leaving.'); return true; }
    if (s.dirty || s.outcome) { setLeave({ kind: 'href', href: BASE }); return true; }
    return false;
  }
}
