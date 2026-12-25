import { useResourceActions } from '../../../auth/useMasterActions.js';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { ArrowLeft, Download, LoaderCircle, Pencil, Plus, Power, PowerOff, RefreshCw, Upload } from 'lucide-react';
import AdminLayout from '../../../components/admin/AdminLayout.jsx';
import SearchableSelect from '../../../components/admin/SearchableSelect.jsx';
import { useAdminDateFormatters } from '../../../components/admin/adminPreferences.js';
import { allergenGaps, exportLibrary, listAllergens, listLibraryLanguages, listLibraryZones } from '../../../services/stellergoTemplates.js';
import LanguageSlotPicker from './LanguageSlotPicker.jsx';
import ZonePicker from './ZonePicker.jsx';
import useLibraryStatus from './useLibraryStatus.jsx';
import useLibrarySeed from './useLibrarySeed.jsx';
import { BASE } from './shared.jsx';

const LIMIT = 25;

export default function AllergenLibrary() {
  const [query, setQuery] = useState('');
  const [language, setLanguage] = useState(null);
  const [status, setStatus] = useState('all');
  const [zone, setZone] = useState(null);
  const [exporting, setExporting] = useState({ format: '', message: '', error: '' });
  const exportRequest = useRef(null);
  useEffect(() => () => exportRequest.current?.abort(), []);
  const [offset, setOffset] = useState(0);
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState({ loading: true, error: '', items: [], total: 0 });
  const { timestamp } = useAdminDateFormatters();
  const can = useResourceActions('stellergo');
  const activation = useLibraryStatus(() => {
    setState((s) => ({ ...s, loading: true }));
    setNonce((n) => n + 1);
  });
  const seed = useLibrarySeed(() => {
    setState((s) => ({ ...s, loading: true }));
    setNonce((n) => n + 1);
  }, nonce, activation.locked);

  useEffect(() => {
    const c = new AbortController();
    setState((s) => ({ ...s, loading: true, error: '' }));
    const timer = setTimeout(() => {
      listAllergens({ query: query.trim(), languageId: language?.id, status, zoneId: zone?.id, limit: LIMIT, offset }, c.signal)
        .then((d) => {
          if (c.signal.aborted) return;
          if (offset && offset >= d.total) { setOffset(Math.max(0, Math.ceil(d.total / LIMIT) - 1) * LIMIT); return; }
          setState({ loading: false, error: '', items: d.items, total: d.total });
        })
        .catch((e) => { if (!c.signal.aborted) setState({ loading: false, error: e.message || 'Library could not be loaded.', items: [], total: 0 }); });
    }, 220);
    return () => { clearTimeout(timer); c.abort(); };
  }, [query, language?.id, status, zone?.id, offset, nonce]);

  async function runExport(format) {
    if (exportRequest.current) return;
    const controller = new AbortController();
    exportRequest.current = controller;
    const label = format === 'xlsx' ? 'XLSX' : 'CSV';
    setExporting({ format, message: '', error: '' });
    try {
      await exportLibrary({ query: query.trim(), languageId: language?.id, status, zoneId: zone?.id }, format, controller.signal);
      if (!controller.signal.aborted) setExporting({ format: '', message: `${label} download started with every entry matching the filters captured when Export was clicked, not only this page.`, error: '' });
    } catch (e) {
      if (!controller.signal.aborted) setExporting({ format: '', message: '', error: `${label} export failed: ${e?.message || 'The download could not be prepared.'}` });
    } finally { if (exportRequest.current === controller) exportRequest.current = null; }
  }

  const { loading, error, items, total } = state;
  const filtered = !!query.trim() || !!language || !!zone || status !== 'all';
  return (
    <AdminLayout title="Allergen Library">
      <div className="stg">
        <div className="stg-head">
          <div>
            <h1>Allergen Library</h1>
          </div>
          <div className="stg-actions">
            <Link href={BASE} className="admin-button admin-button--secondary" data-testid="link-back-templates"><ArrowLeft size={15} aria-hidden="true" /> Templates</Link>
            {can.protected && seed.control}
              <button type="button" className="admin-button admin-button--secondary" disabled={loading || activation.locked} onClick={() => setNonce((n) => n + 1)} data-testid="button-refresh-library"><RefreshCw size={15} aria-hidden="true" /> {loading ? 'Refreshing…' : 'Refresh'}</button>
            {can.import && <Link href={`${BASE}/allergens/import`} className="admin-button admin-button--secondary" data-testid="link-import-library"><Upload size={15} aria-hidden="true" /> Import</Link>}
            {can.export && <>
            <button type="button" className="admin-button admin-button--secondary" disabled={!!exporting.format} onClick={() => runExport('csv')} data-testid="button-export-library-csv"><Download size={15} aria-hidden="true" /> {exporting.format === 'csv' ? 'Preparing CSV…' : 'Export CSV'}</button>
            <button type="button" className="admin-button admin-button--secondary" disabled={!!exporting.format} onClick={() => runExport('xlsx')} data-testid="button-export-library-xlsx"><Download size={15} aria-hidden="true" /> {exporting.format === 'xlsx' ? 'Preparing XLSX…' : 'Export XLSX'}</button>
            </>}
            {can.add && <Link href={`${BASE}/allergens/new`} className="admin-button" data-testid="link-add-allergen"><Plus size={15} aria-hidden="true" /> New entry</Link>}
          </div>
        </div>
        {activation.recovery}
        {can.protected && seed.modal}
        {exporting.message && <div className="admin-feedback" role="status" data-testid="status-library-export">{exporting.message}</div>}
        {exporting.error && <div className="stg-banner stg-banner--error" role="alert" data-testid="status-library-export-error"><strong>Export failed</strong><span>{exporting.error}</span></div>}
        <section className="admin-panel stg-section">
          <div className="stg-section__body stg-library-filters">
            <label className="stg-field">Name search<input className="stg-search" type="search" placeholder="Search entries by name" value={query} maxLength={200}
              onChange={(e) => { setQuery(e.target.value); setOffset(0); }} data-testid="input-search-library" /></label>
            <LanguageSlotPicker index="library-filter" value={language} takenIds={[]} label="Language"
              loadChoices={listLibraryLanguages} filter onChoose={(l) => { setLanguage(l); setOffset(0); }} />
            <ZonePicker index="library-filter" filter value={zone} label="Zone" loadChoices={listLibraryZones}
              onChange={(z) => { setZone(z); setOffset(0); }} />
            <div className="stg-field"><label htmlFor="library-filter-status">Status</label><SearchableSelect id="library-filter-status" label="Status" value={status === 'all' ? '' : status} options={[{ value: '', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} onChange={(value) => { setStatus(value || 'all'); setOffset(0); }} placeholder="All" testId="select-library-status" viewportMenu /></div>
          </div>
          {error ? (
            <div className="admin-empty" role="alert" data-testid="status-library-error">
              <strong>Library could not be loaded</strong><p>{error}</p>
              <button type="button" className="admin-button" onClick={() => setNonce((n) => n + 1)} data-testid="button-retry-library">Retry</button>
            </div>
          ) : !loading && !items.length ? (
            <div className="admin-empty" role="status">
              <strong>{filtered ? 'No entries match these filters' : 'The library is empty'}</strong>
              <p>{filtered ? 'Try another name, language, zone or status.' : 'Create an entry, name it in at least one language, then attach its photograph.'}</p>
              {!filtered && can.add && <Link href={`${BASE}/allergens/new`} className="admin-button">New entry</Link>}
            </div>
          ) : (
            <>
              <div className="admin-table-scroll" tabIndex={0} aria-label="Allergen library entries">
                <table className="admin-table stg-library-table" aria-busy={loading || undefined}>
                  <thead><tr><th scope="col" data-col="serial">#</th><th scope="col" data-col="entry">Entry</th><th scope="col" data-col="languages">Languages</th><th scope="col" data-col="zones">Zones</th><th scope="col" data-col="status">Status</th><th scope="col" data-col="completeness">Completeness</th><th scope="col" data-col="revision">Revision</th><th scope="col" data-col="updated">Updated</th><th scope="col" data-col="actions"><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {loading ? Array.from({ length: 4 }, (_, n) => <tr key={n}>{Array.from({ length: 9 }, (__, m) => <td key={m}><div className="stg-skel" /></td>)}</tr>)
                      : items.map((a, n) => {
                        const gaps = allergenGaps(a);
                        const count = Object.values(a.texts).filter((t) => t.trim()).length;
                        return (
                          <tr key={a.id} data-testid={`row-allergen-${a.id}`}>
                            <td className="admin-table__serial" data-col="serial">{offset + n + 1}</td>
                            <td data-col="entry"><div className="admin-table__name">{a.name}</div></td>
                            <td data-col="languages">{count} {count === 1 ? 'language' : 'languages'}</td>
                            <td data-col="zones" data-testid={`text-zones-${a.id}`}>{(a.zones || []).length ? <div className="stg-langs">{a.zones.map((z) => <span key={z.id} className={`stg-chip${z.eligible === false ? ' stg-chip--warn' : ''}`}>{z.name}{z.eligible === false ? ' (retired)' : ''}</span>)}</div> : <span className="stg-meta">Unassigned</span>}</td>
                             <td data-col="status"><span className={`stg-chip${a.status === 'inactive' ? ' stg-chip--warn' : ''}`}>{a.status === 'active' ? 'Active' : 'Inactive'}</span></td>
                            <td data-col="completeness">{!gaps.length ? <span className="stg-chip">Complete</span> : <span className="stg-chip stg-chip--warn" data-testid={`status-incomplete-${a.id}`}>Incomplete: {gaps.join(', ')}</span>}</td>
                            <td data-col="revision"><span className="stg-chip stg-chip--ver">r{a.revision}</span></td>
                            <td data-col="updated">{a.updated_at ? timestamp(a.updated_at) : '—'}</td>
                            <td data-col="actions"><div className="stg-row-actions">
                              {can.status && <button type="button" className="admin-icon-button" disabled={activation.locked || loading}
                                aria-label={`${a.status === 'active' ? 'Deactivate' : 'Activate'} ${a.name}`} title={a.status === 'active' ? 'Deactivate' : 'Activate'}
                                onClick={() => activation.change(a)} data-testid={`button-status-allergen-${a.id}`}>
                                {activation.pendingId === a.id ? <LoaderCircle size={16} aria-hidden="true" />
                                  : a.status === 'active' ? <PowerOff size={16} aria-hidden="true" /> : <Power size={16} aria-hidden="true" />}
                              </button>}
                              {can.edit && <Link href={`${BASE}/allergens/${a.id}`} className="admin-icon-button" aria-label={`Edit ${a.name}`} title="Edit" data-testid={`link-edit-allergen-${a.id}`}><Pencil size={16} aria-hidden="true" /></Link>}
                            </div></td>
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
