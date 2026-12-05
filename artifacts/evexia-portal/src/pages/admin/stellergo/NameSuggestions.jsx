import { useEffect, useRef, useState } from 'react';
import { getLanguageDetails, suggestAllergenNames } from '../../../services/stellergoTemplates.js';
import { businessTextError } from '../../../services/masterValidation.js';
import { codepoints, LIMITS } from './shared.jsx';

const draftSnapshot = (draft) => JSON.stringify([draft.id, draft.revision, draft.name, draft.rows.map((r) => [r.id, r.text]).sort()]);
// All network responses and accept actions are bound to the exact draft snapshot,
// not row position. Any authored change invalidates the whole review.
export default function NameSuggestions({ draft, blocked, onAccept }) {
  const ids = draft.rows.map((r) => r.id).sort().join(',');
  const snapshot = draftSnapshot(draft);
  const current = useRef({});
  current.current = { snapshot, blocked };
  const controller = useRef(null);
  const sequence = useRef(0);
  const [languages, setLanguages] = useState({ ids: '', items: [], error: '', loading: true });
  const [retry, setRetry] = useState(0);
  const [review, setReview] = useState(null);
  useEffect(() => {
    const c = new AbortController();
    setLanguages({ ids, items: [], error: '', loading: true });
    getLanguageDetails(ids ? ids.split(',') : [], c.signal).then((items) => {
      if (!c.signal.aborted) setLanguages({ ids, items, error: '', loading: false });
    }).catch(() => {
      if (!c.signal.aborted) setLanguages({ ids, items: [], error: 'Translation language identities could not be loaded. Manual entry is still available.', loading: false });
    });
    return () => c.abort();
  }, [ids, retry]);
  useEffect(() => {
    sequence.current += 1;
    controller.current?.abort();
    setReview((s) => s?.snapshot === snapshot && !blocked ? s : null);
    return () => { sequence.current += 1; controller.current?.abort(); };
  }, [snapshot, blocked, ids, retry]);

  const ready = languages.ids === ids && !languages.loading;
  const english = ready ? languages.items.filter((l) => l.translation_code === 'en') : [];
  const source = english.length === 1 ? draft.rows.find((r) => r.id === english[0].id) : null;
  const targets = ready ? languages.items.filter((l) => l.translation_code && l.translation_code !== 'en') : [];
  const unsupported = ready ? languages.items.filter((l) => !l.translation_code) : [];
  const visible = review?.snapshot === snapshot && !blocked ? review : null;
  async function generate() {
    if (current.current.blocked || visible?.loading) return;
    let error = '';
    if (!source) error = 'Select exactly one English Language Master entry as the source.';
    else if (!source.text.trim()) error = 'Enter the printed English name first. The library search name is not used.';
    else if (businessTextError(source.text) || codepoints(source.text) > LIMITS.text) error = 'Enter a valid printed English name of up to 240 characters.';
    else if (!targets.length) error = 'Select another supported language, or enter names manually.';
    else if (targets.length > 10) error = 'Request at most 10 supported target languages at once; remove extra languages temporarily or enter names manually.';
    if (error) { setReview({ snapshot, error, items: [] }); return; }
    const c = new AbortController();
    controller.current?.abort(); controller.current = c;
    const token = ++sequence.current;
    setReview({ snapshot, loading: true, items: [], error: '' });
    try {
      const items = await suggestAllergenNames({
        english: source.text, source_language_id: source.id, target_language_ids: targets.map((l) => l.id),
      }, c.signal);
      if (!c.signal.aborted && token === sequence.current && current.current.snapshot === snapshot && !current.current.blocked)
        setReview({ snapshot, items, loading: false, error: '' });
    } catch (e) {
      if (!c.signal.aborted && token === sequence.current && current.current.snapshot === snapshot && !current.current.blocked)
        setReview({ snapshot, items: [], loading: false, error: e.message || 'Suggestions are unavailable. Enter names manually.' });
    }
  }
  function accept(item) {
    if (current.current.blocked || current.current.snapshot !== snapshot || !visible
        || !item.text.trim() || businessTextError(item.text) || codepoints(item.text) > LIMITS.text) return;
    onAccept(item.language_id, item.text);
    const next = { ...draft, rows: draft.rows.map((r) => r.id === item.language_id ? { ...r, text: item.text } : r) };
    setReview({ ...visible, snapshot: draftSnapshot(next), items: visible.items.filter((r) => r.language_id !== item.language_id) });
  }
  return <div className="stg-name-assist" aria-label="Translation assistance">
    <div className="stg-actions">
      <strong>English → selected languages</strong>
      <button type="button" className="admin-button admin-button--secondary" disabled={blocked || !ready || !!languages.error || visible?.loading}
        onClick={generate} data-testid="button-suggest-allergen-names">{visible?.loading ? 'Suggesting…' : 'Suggest names'}</button>
    </div>
    <p className="stg-meta">Uses the printed English field, not the library search name. Optional meaning-based translations, not transliteration or verified allergen identification.
      Only text you explicitly accept enters this draft. Save revision remains separate. Typing, changing languages or saving clears pending suggestions and review.</p>
    {source && <span className="stg-meta">Translation source: {source.name} printed name.</span>}
    {!source && ready && !languages.error && <span className="stg-meta">Add English below to use translation assistance.</span>}
    {languages.loading && <span role="status" className="stg-meta">Loading translation language identities…</span>}
    {languages.error && <div role="alert" className="stg-err">{languages.error} <button type="button" className="admin-button admin-button--secondary" disabled={blocked} onClick={() => setRetry((n) => n + 1)}>Retry</button></div>}
    {!!unsupported.length && <span className="stg-meta">Manual entry only: {unsupported.map((l) => l.name).join(', ')}.</span>}
    {visible?.loading && <span role="status" className="stg-meta">Requesting suggestions. Your fields will not be changed.</span>}
    {visible?.error && <div role="alert" className="stg-err">{visible.error}</div>}
    {!!visible?.items.length && <div className="stg-name-grid" aria-label="Review suggested names">
      {visible.items.map((item) => {
        const language = languages.items.find((l) => l.id === item.language_id);
        const row = draft.rows.find((r) => r.id === item.language_id);
        const invalid = !item.text.trim() || businessTextError(item.text) || codepoints(item.text) > LIMITS.text;
        return <div key={item.language_id} className="stg-name-suggestion">
          <label className="stg-field">Suggested {language?.name} name
            <textarea value={item.text} maxLength={LIMITS.text} aria-invalid={!!invalid || undefined}
              onChange={(e) => setReview((s) => ({ ...s, items: s.items.map((v) => v.language_id === item.language_id ? { ...v, text: e.target.value } : v) }))} />
          </label>
          {row?.text.trim() && <span className="stg-meta">Current draft: {row.text}</span>}
          {invalid && <span className="stg-err">Enter a valid name of up to 240 characters before accepting.</span>}
          <div className="stg-actions">
            <button type="button" className="admin-button" disabled={blocked || !!invalid} onClick={() => accept(item)}>{row?.text.trim() ? 'Accept and replace draft name' : 'Accept into draft'}</button>
            <button type="button" className="admin-button admin-button--secondary" disabled={blocked} onClick={() => setReview((s) => ({ ...s, items: s.items.filter((v) => v.language_id !== item.language_id) }))}>Dismiss</button>
          </div>
        </div>;
      })}
      <span className="stg-meta">Accept each name individually, then use Save revision when your draft is ready.</span>
    </div>}
  </div>;
}
