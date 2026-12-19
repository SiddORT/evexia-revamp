import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { X } from 'lucide-react';
import AdminLayout from '../../../components/admin/AdminLayout.jsx';
import ConfirmationDialog from '../../../components/admin/ConfirmationDialog.jsx';
import { continueNavigation, setNavigationGuard } from '../../../auth/navigationGuard.js';
import { getAllergen, getLanguageLabels, saveAllergen, uploadAllergenPhoto } from '../../../services/stellergoTemplates.js';
import { businessTextError } from '../../../services/masterValidation.js';
import LanguageSlotPicker from './LanguageSlotPicker.jsx';
import NameSuggestions from './NameSuggestions.jsx';
import ZonePicker from './ZonePicker.jsx';
import { PhotoFrame, useLibraryPhoto } from './PhotoCell.jsx';
import { BASE, LIMITS, codepoints } from './shared.jsx';

const LIB = `${BASE}/allergens`;
const MAX_LANGUAGES = 100;
const MAX_ZONES = 100;
const zoneKey = (ids) => [...ids].sort().join(',');
const blank = () => ({ id: crypto.randomUUID(), revision: 0, name: '', rows: [], zones: [], photo: null, photos: [] });
const fromAllergen = (a, names) => ({ id: a.id, revision: a.revision, name: a.name, status: a.status, photo: a.photo, photos: a.photos, zones: (a.zones || []).map((z) => ({ id: z.id, name: z.name, eligible: z.eligible })),
  rows: Object.entries(a.texts).map(([id, text]) => ({ id, name: names[id] || '', text })) });
// Only saved fields count; order of language rows and zones does not.
const canonical = (d) => JSON.stringify({ n: d.name, z: zoneKey(d.zones.map((z) => z.id)), t: d.rows.map((r) => [r.id, r.text]).sort((x, y) => (x[0] < y[0] ? -1 : 1)) });

function errorsOf(d) {
  const e = {};
  if (!d.name.trim()) e.name = 'Enter the library name.';
  else if (businessTextError(d.name)) e.name = businessTextError(d.name);
  else if (codepoints(d.name) > LIMITS.name) e.name = `Use at most ${LIMITS.name} characters.`;
  if (d.zones.length > MAX_ZONES) e.zones = `Use at most ${MAX_ZONES} zones.`;
  if (!d.rows.length) e.rows = 'Add at least one language name.';
  d.rows.forEach((r) => {
    const label = r.name || 'this language';
    if (!r.text.trim()) e[r.id] = `Enter the ${label} name, or remove the language.`;
    else if (businessTextError(r.text)) e[r.id] = businessTextError(r.text);
    else if (codepoints(r.text) > LIMITS.text) e[r.id] = `Use at most ${LIMITS.text} characters (now ${codepoints(r.text)}).`;
  });
  return e;
}

export default function AllergenEditor({ id }) {
  const [, navigate] = useLocation();
  const [load, setLoad] = useState({ loading: !!id, error: '', nonce: 0 });
  const [draft, setDraft] = useState(() => (id ? null : blank()));
  const [baseline, setBaseline] = useState(() => (id ? '' : canonical(blank())));
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [outcome, setOutcome] = useState(null); // { kind: 'unknown'|'conflict'|'error', message }
  const [review, setReview] = useState({ loading: false, data: null, error: '' });
  const [notice, setNotice] = useState('');
  const [leave, setLeave] = useState(null);
  const alive = useRef(true);
  const captured = useRef(null);
  const busy = useRef(false);
  const saveRef = useRef(null);
  const fileRef = useRef(null);
  const uploadingRef = useRef(false);
  const [labels, setLabels] = useState({ loading: false, error: '', nonce: 0 });

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!id) return undefined;
    const c = new AbortController();
    setLoad((s) => ({ ...s, loading: true, error: '' }));
    (async () => {
      const a = await getAllergen(id, c.signal);
      if (c.signal.aborted) return;
      const d = fromAllergen(a, {});
      setDraft(d); setBaseline(canonical(d)); setLoad((s) => ({ ...s, loading: false }));
    })().catch((e) => { if (!c.signal.aborted) setLoad((s) => ({ ...s, loading: false, error: e.message || 'Library entry could not be loaded.' })); });
    return () => c.abort();
  }, [id, load.nonce]);

  // Saved language labels by ID (bounded lookup; includes inactive labels). Failure is explicit, with Retry.
  const labelIds = draft ? draft.rows.filter((r) => !r.name).map((r) => r.id).sort().join(',') : '';
  useEffect(() => {
    if (!labelIds) { setLabels((s) => ({ ...s, loading: false, error: '' })); return undefined; }
    const c = new AbortController();
    setLabels((s) => ({ ...s, loading: true, error: '' }));
    getLanguageLabels(labelIds.split(','), c.signal).then((names) => {
      if (c.signal.aborted) return;
      setDraft((d) => ({ ...d, rows: d.rows.map((r) => (r.name || !names[r.id] ? r : { ...r, name: names[r.id] })) }));
      setLabels((s) => ({ ...s, loading: false, error: '' }));
    }).catch((e) => { if (!c.signal.aborted) setLabels((s) => ({ ...s, loading: false, error: e.message || 'Language labels could not be loaded.' })); });
    return () => c.abort();
  }, [labelIds, labels.nonce]);

  const dirty = !!draft && canonical(draft) !== baseline;
  const frozen = saving || uploading || outcome?.kind === 'unknown';
  const state = useRef({});
  state.current = { dirty, saving, uploading, outcome };
  useEffect(() => setNavigationGuard((target) => {
    const s = state.current;
    if (s.saving || s.uploading) { setNotice('Wait for the save or photograph upload to finish before leaving.'); return true; }
    if (s.outcome?.kind === 'unknown') { setNotice('The save outcome is unknown. Retry the original save or reload the entry before leaving.'); return true; }
    if (!s.dirty && !s.outcome) return false;
    setLeave(target); return true;
  }), []);
  useEffect(() => {
    const warn = (e) => { const s = state.current; if (s.dirty || s.saving || s.uploading) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const errs = useMemo(() => (draft ? errorsOf(draft) : {}), [draft]);
  const photo = useLibraryPhoto(draft?.id, draft?.photo?.id);
  const shown = (k) => (showErrors ? errs[k] : undefined);
  const patch = (fn) => { if (state.current.saving || uploadingRef.current || state.current.outcome?.kind === 'unknown') return; setDraft((d) => fn(d)); };

  async function submit(body) {
    busy.current = true; setSaving(true); setNotice('');
    try {
      const a = await saveAllergen(body);
      if (!alive.current) return;
      captured.current = null;
      const names = Object.fromEntries(draft.rows.map((r) => [r.id, r.name]));
      const d = fromAllergen(a, names);
      setDraft(d); setBaseline(canonical(d)); setOutcome(null); setReview({ loading: false, data: null, error: '' });
      state.current = { ...state.current, dirty: false, outcome: null };
      setNotice(a.photo ? `Saved revision ${a.revision}.` : `Saved revision ${a.revision}. Attach a photograph to make this entry usable in templates.`);
      if (!id) navigate(`${LIB}/${a.id}`);
    } catch (e) {
      if (!alive.current) return;
      if (e?.status === 409) setOutcome({ kind: 'conflict', message: 'This entry changed since you opened it, so your save was not applied. Your form is kept. Load the latest revision to review before deciding.' });
      else if (e?.ambiguous || !e?.status || e.status >= 500) setOutcome({ kind: 'unknown', message: `${e?.message || 'The save outcome is unknown.'} Your form is kept and locked. Load the latest revision to see whether it applied. Retrying sends the same body with the same revision check, so if the first attempt applied, the retry is rejected as changed rather than saving twice.` });
      else { captured.current = null; setOutcome({ kind: 'error', message: e.message || 'Save failed.' }); }
    } finally { busy.current = false; if (alive.current) setSaving(false); }
  }
  function save() {
    if (busy.current || captured.current || uploadingRef.current) return;
    setShowErrors(true);
    if (Object.keys(errs).length) { setNotice('Complete every highlighted field before saving.'); requestAnimationFrame(() => document.querySelector('[aria-invalid="true"]')?.focus()); return; }
    setOutcome(null);
    captured.current = Object.freeze({ id: draft.id, expected_revision: draft.revision, name: draft.name,
      texts: Object.fromEntries(draft.rows.map((r) => [r.id, r.text])), zone_ids: draft.zones.map((z) => z.id) });
    submit(captured.current);
  }
  function retryOriginal() { if (!busy.current && captured.current && outcome?.kind === 'unknown') submit(captured.current); }

  async function loadLatest() {
    setReview({ loading: true, data: null, error: '' });
    try {
      const a = await getAllergen(draft.id);
      let names = {}, labelError = '';
      try { names = await getLanguageLabels(Object.keys(a.texts)); }
      catch (le) { labelError = le.message || 'Language labels could not be loaded.'; }
      if (alive.current) setReview({ loading: false, data: { allergen: a, names, labelError }, error: '' });
    } catch (e) {
      if (alive.current) setReview({ loading: false, data: null, error: e?.status === 404 ? 'No saved revision is visible yet; the original save may still be pending. Retry the original save safely.' : (e.message || 'Latest revision could not be loaded.') });
    }
  }
  // Unknown outcome: the reviewed revision is exactly the captured body, so the save did apply.
  const sameAsCaptured = (a) => !!captured.current && a.revision === captured.current.expected_revision + 1 && a.name === captured.current.name
    && JSON.stringify(Object.entries(a.texts).sort()) === JSON.stringify(Object.entries(captured.current.texts).sort())
    && zoneKey(a.zone_ids || []) === zoneKey(captured.current.zone_ids);
  function acceptSaved() {
    const r = review.data; if (!r || busy.current || !sameAsCaptured(r.allergen)) return;
    const names = Object.fromEntries(draft.rows.map((x) => [x.id, x.name]));
    captured.current = null;
    const d = fromAllergen(r.allergen, { ...r.names, ...names });
    setDraft(d); setBaseline(canonical(d)); setOutcome(null); setReview({ loading: false, data: null, error: '' });
    setNotice(`Your save was applied as revision ${r.allergen.revision}.`);
  }
  // Explicit choices after review: keep authored edits on the newer revision, or adopt the server copy.
  function keepMine() {
    const r = review.data?.allergen; if (!r || busy.current) return;
    captured.current = null;
    setDraft((d) => ({ ...d, revision: r.revision, status: r.status, photo: r.photo, photos: r.photos }));
    setOutcome(null); setReview({ loading: false, data: null, error: '' });
    setNotice(`Form now targets revision ${r.revision}. Saving will create revision ${r.revision + 1}.`);
  }
  function takeLatest() {
    const r = review.data; if (!r || busy.current) return;
    captured.current = null;
    const d = fromAllergen(r.allergen, r.names);
    setDraft(d); setBaseline(canonical(d)); setOutcome(null); setReview({ loading: false, data: null, error: '' });
    setNotice(`Loaded revision ${r.allergen.revision}. Your previous edits were discarded.`);
  }

  async function upload(file) {
    if (busy.current || uploadingRef.current || !draft.revision || captured.current) return;
    uploadingRef.current = true;
    state.current = { ...state.current, uploading: true };
    setUploading(true); setPhotoError('');
    try {
      const a = await uploadAllergenPhoto(draft.id, draft.revision, file);
      if (!alive.current) return;
      // Photo upload never changes names: keep any unsaved name edits, rebase the baseline to the server copy.
      setDraft((d) => ({ ...d, revision: a.revision, status: a.status, photo: a.photo, photos: a.photos }));
      setBaseline(canonical(fromAllergen(a, {})));
      setNotice(`Photograph verified and attached as revision ${a.revision}.`);
    } catch (e) {
      if (!alive.current) return;
      setPhotoError(e?.status === 409 ? 'This entry changed since you opened it. The photograph was not attached. Load the latest revision to review first.'
        : e?.ambiguous ? `${e.message} Load the latest revision to check whether it was attached.` : (e.message || 'Upload failed. The previous photograph is unchanged.'));
      if (e?.status === 409 || e?.ambiguous) setOutcome((o) => o || { kind: 'conflict', message: 'The attachment outcome needs review. Your form is kept.' });
    } finally { uploadingRef.current = false; if (alive.current) setUploading(false); }
  }

  if (load.loading || (!draft && !load.error)) {
    return <AdminLayout title={id ? 'Edit Library Entry' : 'Add Library Entry'} breadcrumb={{ loading: true }}><div className="stg" aria-busy="true">
      <div className="stg-skel" style={{ width: 260, height: 22 }} />{[0, 1, 2].map((n) => <div key={n} className="stg-skel" style={{ height: 48 }} />)}
    </div></AdminLayout>;
  }
  if (load.error) {
    return <AdminLayout title={id ? 'Edit Library Entry' : 'Add Library Entry'} breadcrumb={{ label: '' }}><div className="admin-empty" role="alert">
      <strong>Library entry could not be loaded</strong><p>{load.error}</p>
      <div className="stg-actions"><button type="button" className="admin-button" onClick={() => setLoad((s) => ({ ...s, nonce: s.nonce + 1 }))} data-testid="button-retry-load-allergen">Retry</button>
        <Link href={LIB} className="admin-button admin-button--secondary">Back to library</Link></div>
    </div></AdminLayout>;
  }

  const taken = draft.rows.map((r) => r.id);
  const blocked = frozen || outcome?.kind === 'conflict';
  return (
    <AdminLayout title={draft.revision ? 'Edit Library Entry' : 'Add Library Entry'} breadcrumb={{ label: draft.name || 'Library Entry', editing: !!id }}>
      <div className="stg stg-allergen-editor">
        <div className="stg-head">
          <div>
            <h1>{draft.revision ? 'Edit Library Entry' : 'Add Library Entry'}</h1>
            <p>Review printed names in each language and attach one verified photograph. Only explicitly saved revisions enter the library.</p>
            <span className="stg-meta" data-testid="text-allergen-revision">{draft.revision ? `Revision ${draft.revision}` : 'Not saved yet'}{dirty ? ' · Unsaved changes' : ''}</span>
          </div>
          <div className="stg-actions">
            <button type="button" className="admin-button admin-button--secondary" onClick={() => { if (!intercept()) navigate(LIB); }} data-testid="button-cancel-allergen">Back to library</button>
            <button ref={saveRef} type="button" className="admin-button" disabled={blocked || !dirty} onClick={save} data-testid="button-save-allergen">{saving ? 'Saving…' : `Save revision ${draft.revision + 1}`}</button>
          </div>
        </div>

        {notice && <div className="admin-feedback" role="status" data-testid="status-allergen-notice">{notice}</div>}
        {draft.status === 'inactive' && <div className="stg-banner stg-banner--warn" role="status">
          <strong>Inactive library entry</strong>
          <span>Editing names or attaching a photograph keeps this entry inactive. Activate it from the library to allow new template selections. Saved templates and PDFs are unchanged.</span>
        </div>}
        {labels.error && (
          <div className="stg-banner stg-banner--error" role="alert" data-testid="status-language-labels-error">
            <strong>Language labels not loaded</strong><span>{labels.error} Names below are shown without their language until labels load.</span>
            <div><button type="button" className="admin-button admin-button--secondary" disabled={labels.loading} onClick={() => setLabels((s) => ({ ...s, nonce: s.nonce + 1 }))} data-testid="button-retry-language-labels">{labels.loading ? 'Loading…' : 'Retry labels'}</button></div>
          </div>
        )}
        {draft.revision > 0 && (!draft.photo || !draft.rows.some((r) => r.text.trim())) && (
          <div className="stg-banner stg-banner--warn" role="status" data-testid="status-allergen-incomplete">
            <strong>Incomplete entry</strong><span>{[!draft.rows.some((r) => r.text.trim()) && 'No printed names', !draft.photo && 'no verified photograph'].filter(Boolean).join('; ')}. Templates cannot use this entry until it is complete.</span>
          </div>
        )}
        {outcome && (
          <div className={`stg-banner ${outcome.kind === 'error' ? 'stg-banner--error' : 'stg-banner--warn'}`} role="alert" data-testid={`status-allergen-${outcome.kind}`}>
            <strong>{outcome.kind === 'conflict' ? 'Entry changed' : outcome.kind === 'unknown' ? 'Save outcome unknown' : 'Save failed'}</strong>
            <span>{outcome.message}</span>
            {outcome.kind !== 'error' && <div className="stg-actions">
              {outcome.kind === 'unknown' && <button type="button" className="admin-button" disabled={saving} onClick={retryOriginal} data-testid="button-retry-allergen-save">{saving ? 'Retrying…' : 'Retry original save'}</button>}
              <button type="button" className="admin-button admin-button--secondary" disabled={review.loading || saving} onClick={loadLatest} data-testid="button-load-latest-allergen">{review.loading ? 'Loading…' : 'Load latest for review'}</button>
            </div>}
            {review.error && <div className="stg-snapshot">{review.error}</div>}
            {review.data && <div className="stg-snapshot" data-testid="panel-allergen-review">
              <dl className="stg-dl">
                <dt>Revision</dt><dd>{review.data.allergen.revision}</dd>
                <dt>Name</dt><dd>{review.data.allergen.name}</dd>
                 <dt>Status</dt><dd>{review.data.allergen.status === 'active' ? 'Active' : 'Inactive'}</dd>
                {review.data.labelError && <><dt>Labels</dt><dd className="stg-err">{review.data.labelError} Reload to retry.</dd></>}
                <dt>Zones</dt><dd data-testid="text-review-zones">{(review.data.allergen.zones || []).length ? review.data.allergen.zones.map((z) => `${z.name}${z.eligible === false ? ' (retired)' : ''}`).join(', ') : 'None'}</dd>
                {Object.entries(review.data.allergen.texts).map(([lid, text]) => <Fragment key={lid}><dt>{review.data.names[lid] || 'Language'}</dt><dd>{text}</dd></Fragment>)}
                <dt>Photograph</dt><dd>{review.data.allergen.photo ? 'Verified' : 'None'}</dd>
              </dl>
              {outcome.kind === 'unknown' && (sameAsCaptured(review.data.allergen) ? <div className="stg-actions" style={{ marginTop: 8 }}>
                <span className="stg-meta">Revision {review.data.allergen.revision} matches exactly what you sent.</span>
                <button type="button" className="admin-button" onClick={acceptSaved} data-testid="button-accept-saved-allergen">Accept revision {review.data.allergen.revision} as my save</button>
              </div> : <span className="stg-meta">{review.data.allergen.revision > (captured.current?.expected_revision ?? 0) ? 'This revision differs from what you sent, so another change happened. Retrying will be rejected; choose below.' : 'Your save has not applied. Retry the original save.'}</span>)}
              {(outcome.kind !== 'unknown' || (!sameAsCaptured(review.data.allergen) && review.data.allergen.revision > (captured.current?.expected_revision ?? 0))) && <div className="stg-actions" style={{ marginTop: 8 }}>
                <button type="button" className="admin-button admin-button--danger" onClick={keepMine} data-testid="button-keep-my-allergen">I compared — keep my edits on revision {review.data.allergen.revision}</button>
                <button type="button" className="admin-button admin-button--secondary" onClick={takeLatest} data-testid="button-take-latest-allergen">Discard my edits and use latest</button>
              </div>}
            </div>}
          </div>
        )}

        <div className="stg-entry-overview">
        <section className="stg-section">
          <header><h2>Entry details</h2><span className="stg-meta">Internal search label</span></header>
          <div className="stg-section__body">
            <label className="stg-field">Library name
              <input value={draft.name} maxLength={LIMITS.name} disabled={frozen} aria-invalid={!!shown('name') || undefined} aria-describedby={shown('name') ? 'stg-a-name-error' : undefined}
                onChange={(e) => patch((d) => ({ ...d, name: e.target.value }))} data-testid="input-allergen-name" />
              {shown('name') && <span id="stg-a-name-error" className="stg-err">{shown('name')}</span>}
              <span className="stg-meta">For library search only. Not printed and never sent for translation.</span>
            </label>
          </div>
        </section>

        <section className="stg-section">
          <header><h2>Photograph</h2><span className="stg-meta">{draft.photos.length ? `${draft.photos.length} verified upload${draft.photos.length === 1 ? '' : 's'} on record` : 'None yet'}</span></header>
          <div className="stg-section__body stg-entry-photo">
            <PhotoFrame photo={photo} alt={`${draft.name || 'Entry'} photograph`} testId="img-allergen-photo" empty={draft.revision ? 'No photograph attached' : 'Save the entry first'} />
            <div className="stg-entry-photo__controls">
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" tabIndex={-1} aria-hidden="true" hidden
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
            <div className="stg-actions">
              <button type="button" className="admin-button admin-button--secondary" disabled={!draft.revision || frozen || outcome?.kind === 'conflict'} onClick={() => fileRef.current?.click()}
                aria-invalid={!!photoError || undefined} data-testid="button-upload-allergen-photo">{uploading ? 'Uploading…' : draft.photo ? 'Replace photograph' : 'Attach photograph'}</button>
            </div>
            <span className="stg-meta">{draft.revision ? 'Attaching creates a new revision immediately. Templates keep their saved photograph until a row is refreshed.' : 'Photographs attach to a saved entry; save the names first.'}</span>
            {uploading && <span className="stg-meta" role="status">Previous photograph kept until the new one is verified.</span>}
            {photoError && <span className="stg-err" role="alert">{photoError}</span>}
            </div>
          </div>
        </section>
        </div>

        <section className="stg-section">
          <header><h2>Zones</h2><span className="stg-meta">{draft.zones.length} of up to {MAX_ZONES} · optional · saved with the revision</span></header>
          <div className="stg-section__body">
            <ZonePicker index="entry" value={draft.zones} label="Assigned zones" max={MAX_ZONES} disabled={frozen} invalid={!!shown('zones')}
              onChange={(zones) => patch((d) => ({ ...d, zones: zones.slice(0, MAX_ZONES) }))} />
            {shown('zones') && <span className="stg-err" role="alert">{shown('zones')}</span>}
            <span className="stg-meta">Choose from Zone Master. Retired zones already saved on this entry stay until you remove them; only active zones can be added.</span>
          </div>
        </section>

        <section className="stg-section">
          <header><h2>Printed names</h2><span className="stg-meta">{draft.rows.length} of up to {MAX_LANGUAGES} languages · review before saving</span></header>
          <div className="stg-section__body">
            <NameSuggestions draft={draft} blocked={blocked} onAccept={(languageId, text) => {
              if (busy.current || uploadingRef.current || captured.current || state.current.outcome?.kind === 'conflict') return;
              patch((d) => ({ ...d, rows: d.rows.map((r) => r.id === languageId ? { ...r, text } : r) }));
            }} />
            <div className="stg-name-grid">
            {draft.rows.map((r) => (
              <div key={r.id} className="stg-lang-row" data-testid={`row-allergen-lang-${r.id}`}>
                <label className="stg-field">{r.name || (labels.loading ? 'Loading language…' : 'Language label unavailable')}{r.name.normalize('NFKC').trim().toLowerCase() === 'english' ? ' · Printed translation source' : ' · Printed name'}
                  <textarea maxLength={LIMITS.text} disabled={frozen} value={r.text} aria-invalid={!!shown(r.id) || undefined} aria-describedby={shown(r.id) ? `stg-a-err-${r.id}` : undefined}
                    onChange={(e) => patch((d) => ({ ...d, rows: d.rows.map((x) => (x.id === r.id ? { ...x, text: e.target.value } : x)) }))} data-testid={`input-allergen-text-${r.id}`} />
                  {shown(r.id) && <span id={`stg-a-err-${r.id}`} className="stg-err">{shown(r.id)}</span>}
                </label>
                <button type="button" className="admin-icon-button" aria-label={`Remove ${r.name || 'language'} name`} disabled={frozen}
                  onClick={() => patch((d) => ({ ...d, rows: d.rows.filter((x) => x.id !== r.id) }))} data-testid={`button-remove-allergen-lang-${r.id}`}><X size={15} aria-hidden="true" /></button>
              </div>
            ))}
            </div>
            {shown('rows') && <span className="stg-err" role="alert">{shown('rows')}</span>}
            {draft.rows.length < MAX_LANGUAGES && (
              <LanguageSlotPicker index="add" value={null} takenIds={taken} label="Add a language" chooseLabel="Choose language" disabled={frozen} invalid={!!shown('rows')}
                onChoose={(l) => patch((d) => (d.rows.some((x) => x.id === l.id) ? d : { ...d, rows: [...d.rows, { id: l.id, name: l.name, text: '' }] }))} />
            )}
          </div>
        </section>

      </div>
      {leave && <ConfirmationDialog title="Discard unsaved entry changes?" description="Your unsaved edits to this library entry will be lost. Saved revisions are not affected." actionLabel="Discard and leave" destructive
        returnFocusRef={saveRef} onClose={() => setLeave(null)} onConfirm={() => { const t = leave; setLeave(null); state.current = { ...state.current, dirty: false, outcome: null }; setBaseline(canonical(draft)); setOutcome(null); continueNavigation(t, navigate); }} />}
    </AdminLayout>
  );

  function intercept() {
    const s = state.current;
    if (s.saving || s.uploading) { setNotice('Wait for the save or upload to finish before leaving.'); return true; }
    if (s.outcome?.kind === 'unknown') { setNotice('The save outcome is unknown. Retry the original save before leaving.'); return true; }
    if (s.dirty || s.outcome) { setLeave({ kind: 'href', href: LIB }); return true; }
    return false;
  }
}
