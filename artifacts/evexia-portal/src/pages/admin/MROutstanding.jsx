import { useEffect, useState } from 'react';
import { Link, useSearch } from 'wouter';
import { ArrowLeft, Download, RotateCcw, Search } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { isSuperAdminIdentity } from '../../auth/capabilities.js';
import { sessionEpoch } from '../../auth/adminSession.js';
import useAdminDashboard from '../../components/admin/dashboard/useAdminDashboard.js';
import { formatCount, formatINR } from '../../services/serverAdminDashboard.js';
import { outstandingCSV, outstandingInputs, outstandingLocation, outstandingScope, outstandingSelectionLabels } from '../../services/adminOutstandingReport.js';
import '../../components/admin/dashboard/dashboard.css';

const PAGE_SIZE = 50;
const money = (metric) => metric?.complete ? formatINR(metric.amount) : 'Unavailable';

function OutstandingContent({ inputs }) {
  const report = useAdminDashboard(inputs);
  const { data, busy, error } = report;
  const [paging, setPaging] = useState({ key: '', page: 0 });
  const [exportError, setExportError] = useState('');
  const [selection, setSelection] = useState(null);
  const [selectionError, setSelectionError] = useState('');
  const due = data?.mrDue;
  const listKey = data ? `${data.asOf}/${due.search}` : '';
  const selectionKey = data ? `${report.owner}/${data.asOf}/${JSON.stringify(data.filters)}` : '';
  useEffect(() => {
    setSelection(null); setSelectionError('');
    if (!data) return undefined;
    const controller = new AbortController();
    const epoch = sessionEpoch();
    outstandingSelectionLabels(data.filters, controller.signal).then((labels) => {
      if (!controller.signal.aborted && sessionEpoch() === epoch) setSelection({ key: selectionKey, labels });
    }).catch((error) => {
      if (!controller.signal.aborted && sessionEpoch() === epoch) setSelectionError(error.message);
    });
    return () => controller.abort();
  }, [selectionKey]);
  const labels = selection?.key === selectionKey ? selection.labels : null;
  const pages = Math.max(1, Math.ceil((due?.total || 0) / PAGE_SIZE));
  const page = paging.key === listKey ? Math.min(paging.page, pages - 1) : 0;
  const setPage = (value) => setPaging({ key: listKey, page: value });
  const exportable = report.canExport() && Boolean(labels);
  const download = () => {
    setExportError('');
    if (!exportable || !report.canExport()) return;
    let url;
    try {
      const csv = outstandingCSV(data, labels);
      if (!report.canExport()) return;
      url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `mr-outstanding-${data.dateFrom}-${data.dateTo}.csv`;
      document.body.append(link);
      // No awaited work or scheduled download: session/scope must still match
      // in the same trusted click that initiates the browser handoff.
      try { if (report.canExport()) link.click(); } finally { link.remove(); }
    } catch {
      setExportError('The CSV could not be downloaded. Refresh the report and retry.');
    } finally {
      if (url) window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };
  return <div className="dash" aria-busy={busy}>
    <div className="admin-page-head dash-head">
      <div><p className="admin-page-head__eyebrow">Super Admin report</p><h1>MR outstanding</h1>
        <p className="admin-page-head__description">Dashboard Due · highest first · not ledger balance</p></div>
      <div className="dash-header-actions">
        <Link className="admin-button admin-button--secondary" href={data ? outstandingLocation(data, report.query.trim()).replace('/admin/mr-outstanding?', '/admin?') : `/admin?${new URLSearchParams({ ...inputs.filters, search: report.query.trim() })}`} data-testid="link-back-dashboard"><ArrowLeft size={14} aria-hidden="true" />Back to Dashboard</Link>
        <button className="admin-button admin-button--secondary" type="button" disabled={busy} onClick={report.reload} data-testid="button-refresh-outstanding"><RotateCcw size={14} aria-hidden="true" />Refresh</button>
        <button className="admin-button" type="button" disabled={!exportable} onClick={download} data-testid="button-export-outstanding"><Download size={14} aria-hidden="true" />Export CSV</button>
      </div>
    </div>
    {error && <section className="admin-panel dash-report-message" role="alert">
      <h2>{error.status === 403 ? 'Access denied' : 'Report could not be refreshed'}</h2><p>{error.message}</p>
      {data && <p>The previous snapshot is shown. Export is unavailable until a successful refresh.</p>}
      <button type="button" className="admin-button admin-button--secondary" onClick={report.reload} disabled={busy} data-testid="button-retry-outstanding">Retry report</button>
    </section>}
    {busy && <p role="status" className="dash-scope">{data ? 'Refreshing. Previous snapshot remains below; export is unavailable.' : 'Loading the protected outstanding report…'}</p>}
    {exportError && <p role="alert">{exportError}</p>}
    {selectionError && <p role="alert">{selectionError} CSV export is unavailable. Refresh to retry.</p>}
    {data && <>
      <section className="admin-panel dash-outstanding-summary" aria-label="Applied outstanding report scope">
        <dl className="dash-outstanding-scope" data-testid="text-outstanding-scope">{outstandingScope(data, labels || {}).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <p className="dash-scope" data-testid="text-outstanding-aggregate">Aggregate scoped Dashboard Due: <strong>{money(due.aggregate)}</strong>. Independent of MR name search.</p>
        <p className="dash-scope">Configured Kits + SPT only; Immunotherapy / Lupin contributions are unconfigured, not zero. Zone uses saved order owners’ current saved assignments, not order-time geography.</p>
      </section>
      {data.warnings.map((warning) => <p className="dash-scope" role="note" key={warning}>{warning}</p>)}
    </>}
    <section className="admin-panel dash-panel" aria-label="Full MR outstanding list">
      <div className="dash-panel__search admin-search"><Search size={15} aria-hidden="true" />
        <input type="search" maxLength={100} aria-label="Search saved MR name" placeholder="Search saved MR name" value={report.query}
          onChange={(event) => report.setQuery(event.target.value)} data-testid="input-outstanding-search" /></div>
      {data && (!due.complete ? <p className="dash-panel__empty" role="status">MR Due ordering/list is unavailable. Narrow the filters on Dashboard or retry. The protected 20,000-owner/evidence limit is retained; no partial ranking or export is available.</p> : <>
        <p className="dash-panel__foot" role="status" data-testid="text-outstanding-count">{formatCount(due.total)} matching MRs · {due.search ? `Saved search “${due.search}”` : 'All saved MR names'}{!report.current ? ' · Previous snapshot; updating or unavailable' : ''}. Search never changes the aggregate Due.</p>
        {due.items.length ? <div className="admin-table-scroll" role="region" tabIndex={0} aria-label="MR outstanding rows">
          <table className="dash-table" data-testid="table-outstanding"><thead><tr><th scope="col">#</th><th scope="col">MR name</th><th scope="col">Dashboard Due</th></tr></thead>
            <tbody>{due.items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((row, index) => <tr key={row.id}><td>{page * PAGE_SIZE + index + 1}</td><th scope="row">{row.name}</th><td>{money(row.due)}</td></tr>)}</tbody>
          </table>
        </div> : <p className="dash-panel__empty" role="status">{due.search ? 'No outstanding MRs match this search.' : 'No outstanding Dashboard Due in this configured scope.'}</p>}
        <nav className="dash-pagination" aria-label="MR outstanding pages">
          <p>Page {formatCount(page + 1)} of {formatCount(pages)} · {PAGE_SIZE} rows per page</p>
          <div className="dash-header-actions">
            <button className="admin-button admin-button--secondary" type="button" disabled={page === 0} onClick={() => setPage(page - 1)} data-testid="button-outstanding-previous">Previous</button>
            <button className="admin-button admin-button--secondary" type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} data-testid="button-outstanding-next">Next</button>
          </div>
        </nav>
      </>)}
    </section>
  </div>;
}

export default function MROutstanding() {
  const session = useAdminSession();
  const queryString = useSearch();
  if (session.status !== 'authenticated' || !isSuperAdminIdentity(session.user)) {
    return <AdminLayout title="MR outstanding"><section className="admin-panel dash-report-message" role="alert">MR outstanding is restricted to the active Super Admin.</section></AdminLayout>;
  }
  return <AdminLayout title="MR outstanding"><OutstandingContent key={`${session.user.id}/${sessionEpoch()}/${queryString}`} inputs={outstandingInputs(queryString)} /></AdminLayout>;
}
