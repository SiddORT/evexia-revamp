import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import SearchableControl from '../components/admin/SearchableControl.jsx';
import { useAdminPreferences } from '../components/admin/adminPreferences.js';
import { doctorDownloadHistory } from '../services/doctorDownloads.js';
import { when, zoneLabel } from './spotlight/consentUi.jsx';
import { errorText } from './spotlight/spotlightApi.js';
import DoctorFilterBar from './DoctorFilterBar.jsx';

const LIMIT = 25;
export default function DownloadLogs({ authorized }) {
  const prefs = useAdminPreferences();
  const [filters, setFilters] = useState({ from: '', to: '', format: '' });
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const badRange = filters.from && filters.to && filters.from > filters.to;
  useEffect(() => {
    if (!authorized || badRange) return undefined;
    const controller = new AbortController();
    setLoading(true); setError('');
    const params = { limit: LIMIT, offset };
    if (filters.from) params.start = `${filters.from}T00:00:00Z`;
    if (filters.to) {
      const end = new Date(`${filters.to}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 1);
      params.end = end.toISOString();
    }
    if (filters.format) params.format = filters.format;
    doctorDownloadHistory(params, controller.signal).then((page) => {
      if (controller.signal.aborted) return;
      if (!page.items.length && offset > 0) {
        setOffset(Math.max(0, Math.ceil(page.total / LIMIT) - 1) * LIMIT);
      }
      setData(page); setLoading(false);
    }).catch((e) => {
      if (!controller.signal.aborted) { setError(errorText(e, 'Download history could not be loaded.')); setLoading(false); }
    });
    return () => controller.abort();
  }, [authorized, filters, offset, attempt, badRange]);
  const set = (key, value) => { setFilters((f) => ({ ...f, [key]: value })); setOffset(0); };
  return <div className="spot">
    <header className="admin-page-head spot-head">
      <div><h1 tabIndex={-1}>Download Logs</h1><p className="admin-page-head__description">Your own recorded download initiations only.</p></div>
      <button type="button" className="admin-button admin-button--secondary" disabled={!authorized || (loading && !badRange)}
        onClick={() => setAttempt((n) => n + 1)}><RefreshCw size={16} aria-hidden="true" /> Refresh</button>
    </header>
    <p className="spot-help">An initiation is recorded before browser handoff, not proof that a file was saved. Cancelled browser saves still count. Previews do not count. Times shown in {zoneLabel(prefs)}.</p>
    {data && <p className="spot-help">Doctor document recording began {when(data.historyStartedAt, prefs)}. Earlier unrecorded downloads are not reconstructed.</p>}
    <DoctorFilterBar
      id="download-filters"
      activeCount={[filters.from, filters.to, filters.format].filter(Boolean).length}
      onClear={() => { setFilters({ from: '', to: '', format: '' }); setOffset(0); }}
      clearLabel="Clear filters"
    >
      <section className="spot-toolbar spot-toolbar--inner" aria-label="Download filters">
        <div className="spot-filter"><label className="spot-label" htmlFor="dr-download-from">Date from (UTC)</label>
          <input id="dr-download-from" type="date" className="spot-input" value={filters.from} onChange={(e) => set('from', e.target.value)} /></div>
        <div className="spot-filter"><label className="spot-label" htmlFor="dr-download-to">Date through (UTC)</label>
          <input id="dr-download-to" type="date" className="spot-input" value={filters.to} aria-invalid={Boolean(badRange)}
            aria-describedby={badRange ? 'dr-download-range-error' : undefined} onChange={(e) => set('to', e.target.value)} /></div>
        <div className="spot-filter"><label className="spot-label" htmlFor="dr-download-format">Format</label>
          <SearchableControl id="dr-download-format" label="Format" value={filters.format} selectedLabel={filters.format || 'All formats'}
            placeholder="All formats" choices={[{ value: '', label: 'All formats' }, { value: 'PDF', label: 'PDF' }, { value: 'CSV', label: 'CSV' }, { value: 'XLSX', label: 'XLSX' }]}
            onChange={(value) => set('format', value)} minimumMenuWidth={160} /></div>
        <button type="button" className="admin-button admin-button--secondary" onClick={() => { setFilters({ from: '', to: '', format: '' }); setOffset(0); }}>Clear filters</button>
      </section>
    </DoctorFilterBar>
    {badRange ? <p id="dr-download-range-error" className="spot-err" role="alert">Start date must be on or before the end date.</p>
      : loading ? <p role="status">Loading download history…</p>
        : error ? <section className="spot-empty is-error" role="alert"><h2>Download history unavailable</h2><p>{error}</p>
          <button type="button" className="admin-button" onClick={() => setAttempt((n) => n + 1)}>Retry</button></section>
          : !data?.items.length ? <section className="spot-empty"><h2>No recorded downloads</h2><p>No initiations match these filters. Older downloads may not have been recorded.</p></section>
            : <>
              <p className="spot-count" role="status">{data.total} recorded initiation{data.total === 1 ? '' : 's'}</p>
              <div className="spot-table-wrap" tabIndex={0} role="region" aria-label="Your download history">
                <table className="spot-table spot-table--downloads"><thead><tr>
                  <th scope="col" className="spot-col-sr">Sr No.</th>
                  <th scope="col" className="spot-col-when">Date and time</th>
                  <th scope="col" className="spot-col-doc">Document</th>
                  <th scope="col" className="spot-col-mod">Module</th>
                  <th scope="col" className="spot-col-fmt">Format</th>
                  <th scope="col" className="spot-col-ev">Evidence</th>
                </tr></thead>
                  <tbody>{data.items.map((item, index) => <tr key={item.id}>
                    <td className="spot-col-sr">{offset + index + 1}</td>
                    <td className="spot-col-when"><time dateTime={item.created_at}>{when(item.created_at, prefs)}</time></td>
                    <td className="spot-col-doc">{item.label}</td>
                    <td className="spot-col-mod">{item.module}</td>
                    <td className="spot-col-fmt">{item.format}</td>
                    <td className="spot-col-ev">{item.provenance === 'browser_reported' ? 'Browser-reported initiation' : 'Server-prepared initiation'}</td>
                  </tr>)}</tbody></table>
              </div>
            </>}
    {!badRange && !loading && !error && data && <nav className="spot-pager" aria-label="Download history pages">
      <button type="button" className="admin-button admin-button--secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - LIMIT))}>Previous</button>
      <span>Page {Math.floor(offset / LIMIT) + 1} of {Math.max(1, Math.ceil(data.total / LIMIT))}</span>
      <button type="button" className="admin-button admin-button--secondary" disabled={!data.has_more || offset + LIMIT > 1000000} onClick={() => setOffset(offset + LIMIT)}>Next</button>
    </nav>}
  </div>;
}
