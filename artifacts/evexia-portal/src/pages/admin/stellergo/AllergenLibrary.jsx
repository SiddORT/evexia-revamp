import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { ArrowLeft, Pencil, Plus, RefreshCw } from 'lucide-react';
import AdminLayout from '../../../components/admin/AdminLayout.jsx';
import { useAdminDateFormatters } from '../../../components/admin/adminPreferences.js';
import { allergenGaps, listAllergens } from '../../../services/stellergoTemplates.js';
import { BASE } from './shared.jsx';

const LIMIT = 25;

export default function AllergenLibrary() {
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState({ loading: true, error: '', items: [], total: 0 });
  const { timestamp } = useAdminDateFormatters();

  useEffect(() => {
    const c = new AbortController();
    setState((s) => ({ ...s, loading: true, error: '' }));
    const timer = setTimeout(() => {
      listAllergens({ query: query.trim(), limit: LIMIT, offset }, c.signal)
        .then((d) => { if (!c.signal.aborted) setState({ loading: false, error: '', items: d.items, total: d.total }); })
        .catch((e) => { if (!c.signal.aborted) setState({ loading: false, error: e.message || 'Library could not be loaded.', items: [], total: 0 }); });
    }, 220);
    return () => { clearTimeout(timer); c.abort(); };
  }, [query, offset, nonce]);

  const { loading, error, items, total } = state;
  return (
    <AdminLayout title="Stellergo Kit Test" breadcrumb={{ label: 'Allergen library' }}>
      <div className="stg">
        <div className="stg-head">
          <div>
            <h1>Allergen library</h1>
            <p>Each entry holds its authored names and one verified photograph. Templates pick entries by revision; nothing is translated automatically.</p>
          </div>
          <div className="stg-actions">
            <Link href={BASE} className="admin-button admin-button--secondary" data-testid="link-back-templates"><ArrowLeft size={15} aria-hidden="true" /> Templates</Link>
            <button type="button" className="admin-button admin-button--secondary" disabled={loading} onClick={() => setNonce((n) => n + 1)} data-testid="button-refresh-library"><RefreshCw size={15} aria-hidden="true" /> {loading ? 'Refreshing…' : 'Refresh'}</button>
            <Link href={`${BASE}/allergens/new`} className="admin-button" data-testid="link-add-allergen"><Plus size={15} aria-hidden="true" /> New entry</Link>
          </div>
        </div>
        <section className="admin-panel stg-section">
          <div className="stg-section__body">
            <input className="stg-search" type="search" placeholder="Search entries by name" aria-label="Search allergen library" value={query} maxLength={200}
              onChange={(e) => { setQuery(e.target.value); setOffset(0); }} data-testid="input-search-library" />
          </div>
          {error ? (
            <div className="admin-empty" role="alert" data-testid="status-library-error">
              <strong>Library could not be loaded</strong><p>{error}</p>
              <button type="button" className="admin-button" onClick={() => setNonce((n) => n + 1)} data-testid="button-retry-library">Retry</button>
            </div>
          ) : !loading && !items.length ? (
            <div className="admin-empty" role="status">
              <strong>{query.trim() ? 'No entries match' : 'The library is empty'}</strong>
              <p>{query.trim() ? 'Try another name.' : 'Create an entry, name it in at least one language, then attach its photograph.'}</p>
              {!query.trim() && <Link href={`${BASE}/allergens/new`} className="admin-button">New entry</Link>}
            </div>
          ) : (
            <>
              <div className="admin-table-scroll" tabIndex={0} aria-label="Allergen library entries">
                <table className="admin-table" aria-busy={loading || undefined}>
                  <thead><tr><th scope="col">#</th><th scope="col">Entry</th><th scope="col">Languages</th><th scope="col">Status</th><th scope="col">Revision</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {loading ? Array.from({ length: 4 }, (_, n) => <tr key={n}>{Array.from({ length: 6 }, (__, m) => <td key={m}><div className="stg-skel" /></td>)}</tr>)
                      : items.map((a, n) => {
                        const gaps = allergenGaps(a);
                        const count = Object.values(a.texts).filter((t) => t.trim()).length;
                        return (
                          <tr key={a.id} data-testid={`row-allergen-${a.id}`}>
                            <td className="admin-table__serial">{offset + n + 1}</td>
                            <td><div className="admin-table__name">{a.name}</div>{a.updated_at && <div className="stg-meta">Updated {timestamp(a.updated_at)}</div>}</td>
                            <td>{count} {count === 1 ? 'language' : 'languages'}</td>
                            <td>{!gaps.length ? <span className="stg-chip">Complete</span> : <span className="stg-chip stg-chip--warn" data-testid={`status-incomplete-${a.id}`}>Incomplete: {gaps.join(', ')}</span>}</td>
                            <td><span className="stg-chip stg-chip--ver">r{a.revision}</span></td>
                            <td><div className="stg-row-actions"><Link href={`${BASE}/allergens/${a.id}`} className="admin-button admin-button--secondary" data-testid={`link-edit-allergen-${a.id}`}><Pencil size={14} aria-hidden="true" /> Edit</Link></div></td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
              <div className="stg-pager">
                <span className="stg-meta" data-testid="text-library-range">{total ? `${Math.min(offset + 1, total)}–${Math.min(offset + LIMIT, total)} of ${total}` : ''}</span>
                <span className="stg-actions">
                  <button type="button" className="admin-button admin-button--secondary" disabled={loading || offset === 0} onClick={() => setOffset((o) => Math.max(0, o - LIMIT))} data-testid="button-library-prev">Previous</button>
                  <button type="button" className="admin-button admin-button--secondary" disabled={loading || offset + LIMIT >= total} onClick={() => setOffset((o) => o + LIMIT)} data-testid="button-library-next">Next</button>
                </span>
              </div>
            </>
          )}
        </section>
      </div>
    </AdminLayout>
  );
}
