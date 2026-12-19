import { useAdminDateFormatters } from '../../../components/admin/adminPreferences.js';

export const BASE = '/admin/stellergo-kit-test';
export const LIMITS = { name: 160, heading: 160, text: 240 };
// Server lengths are Unicode code points (Python), not UTF-16 units.
export const codepoints = (value) => [...(value || '')].length;
export const COVER_FIELDS = ['Date', 'Name', 'Age', 'Sex', 'Telephone', 'Referred By', 'Histamine', 'Saline', 'Reporting Doctor', 'Signature'];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const humanActor = (value) => (typeof value === 'string' && value.trim() && !UUID_RE.test(value.trim()) ? value.trim() : '');

// `timestamp` must come from useAdminDateFormatters().
export function stamp(t, timestamp, { includeVersion = true } = {}) {
  const raw = t.updated_at || t.saved_at || t.created_at;
  const when = raw ? timestamp(raw) : '';
  const who = humanActor(t.updated_by_name) || humanActor(t.created_by_name);
  if (!when && !who) return '';
  if (!includeVersion) {
    if (who && when) return `By ${who} on ${when}`;
    return who ? `By ${who}` : when;
  }
  return `Version ${t.version} saved${who ? ` by ${who}` : ''}${when ? ` on ${when}` : ''}`;
}

// Accessible text summary of a saved template (never a draft).
// `full` opens the complete table (used before an explicit rebase).
export function SavedSummary({ template: t, compact = false, full = false }) {
  const { timestamp } = useAdminDateFormatters();
  const line = stamp(t, timestamp, { includeVersion: !compact });
  return (
    <div>
      <dl className="stg-dl">
        <dt>Name</dt><dd>{t.name}</dd>
        <dt>Heading</dt><dd>{t.heading}</dd>
        <dt>Version</dt><dd>{t.version}</dd>
        <dt>Languages</dt><dd>{t.languages.map((l) => l.name).join(', ')}</dd>
        <dt>Items</dt><dd>{t.items.length}</dd>
        {line && <><dt>Saved</dt><dd>{line}</dd></>}
        {!compact && <><dt>Cover fields</dt><dd>{COVER_FIELDS.join(', ')} (blank on paper)</dd></>}
      </dl>
      {!compact && (
        <details open={full || undefined} style={{ marginTop: 10 }}>
          <summary className="stg-meta">Item text table ({t.items.length} rows)</summary>
          <div className="admin-table-scroll" tabIndex={0}>
            <table className="stg-sr-table" style={{ marginTop: 6 }}>
              <caption className="stg-meta" style={{ textAlign: 'left' }}>Printed rows; photograph, Wheal (mm) and Erythema columns. Result columns are blank on paper.</caption>
              <thead><tr><th scope="col">#</th>{t.languages.map((l) => <th key={l.id} scope="col">{l.name}</th>)}<th scope="col">Photo</th><th scope="col">Wheal (mm)</th><th scope="col">Erythema</th></tr></thead>
              <tbody>{t.items.map((i, n) => <tr key={i.id}><td>{n + 1}</td>{t.languages.map((l) => <td key={l.id}>{i.texts[l.id]}</td>)}<td>Photograph</td><td aria-label="blank" /><td aria-label="blank" /></tr>)}</tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
