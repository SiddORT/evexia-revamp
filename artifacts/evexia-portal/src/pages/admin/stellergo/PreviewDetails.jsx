import { useState } from 'react';
import { COVER_FIELDS, SavedSummary } from './shared.jsx';

// Preview-only inspection. Shared editor/rebase summaries remain unchanged.
export default function PreviewDetails({ template: t }) {
  const [page, setPage] = useState(0);
  const size = 10, count = Math.ceil(t.items.length / size);
  return (
    <aside className="stg-aside stg-preview-details">
      <details className="stg-section">
        <summary>Saved details · v{t.version} · {t.items.length} items</summary>
        <div className="stg-section__body">
          <SavedSummary template={t} compact />
          <p className="stg-meta">Cover fields: {COVER_FIELDS.join(', ')}. Patient fields and results remain blank on paper.</p>
          <details>
            <summary>Inspect saved rows</summary>
            <nav className="stg-actions" aria-label="Saved item pages">
              <button type="button" className="admin-button admin-button--secondary" disabled={!page} onClick={() => setPage(page - 1)}>Previous rows</button>
              <span role="status">Rows {page * size + 1}–{Math.min((page + 1) * size, t.items.length)} of {t.items.length}</span>
              <button type="button" className="admin-button admin-button--secondary" disabled={page + 1 >= count} onClick={() => setPage(page + 1)}>Next rows</button>
            </nav>
            <ol start={page * size + 1} className="stg-inspect-rows">
              {t.items.slice(page * size, (page + 1) * size).map((item) => (
                <li key={item.id}>
                  <span className="stg-meta">{item.id}</span>
                  <dl className="stg-dl">{t.languages.map((language) => (
                    <div key={language.id}><dt>{language.name}</dt><dd>{item.texts[language.id] || <span className="stg-meta">Blank</span>}</dd></div>
                  ))}</dl>
                  <span className="stg-meta">Photograph · Wheal (mm): blank · Erythema: blank</span>
                </li>
              ))}
            </ol>
          </details>
        </div>
      </details>
    </aside>
  );
}
