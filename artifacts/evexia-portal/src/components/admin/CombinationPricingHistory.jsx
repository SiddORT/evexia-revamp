import { useEffect, useState } from 'react';
import Dialog from './Dialog.jsx';
import DataTable from './DataTable.jsx';
import { combinationHistory, combinationStatusHistory, formatRuleLabel } from '../../services/serverCombinationPricing.js';
import { formatAdminDate, formatAdminTimestamp, useAdminPreferences } from './adminPreferences.js';

export default function CombinationPricingHistory({ categoryId, dosage, memberKey = '', ruleId, onClose, returnFocusRef }) {
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const prefs = useAdminPreferences();
  useEffect(() => {
    const ctl = new AbortController();
    setBusy(true); setPage(null); setError('');
    combinationHistory(categoryId, dosage, memberKey, offset, ctl.signal)
      .then((value) => { if (!ctl.signal.aborted) setPage(value); })
      .catch((cause) => { if (!ctl.signal.aborted) setError(cause.message); })
      .finally(() => { if (!ctl.signal.aborted) setBusy(false); });
    return () => ctl.abort();
  }, [categoryId, dosage, memberKey, offset, retry]);
  const context = !busy && !error ? page?.items[0] : null;
  const columns = [
    { key: 'revision', label: 'Revision', render: (r) => <><strong>v{r.version}</strong>
      {(!memberKey || !sameSnapshot(r, context)) && <div className="pricing-history-snapshot">
        <strong>{r.categoryName} · {r.dosage}</strong><SavedMembers revision={r} />
      </div>}</> },
    { key: 'rate', label: 'MRP (₹)', render: (r) => <strong className="pricing-history-amount">₹{r.totalMrp}</strong> },
    { key: 'date', label: 'Effective From', render: (r) => <time dateTime={r.effectiveFrom}>{formatAdminDate(r.effectiveFrom, prefs) || r.effectiveFrom}</time> },
    { key: 'audit', label: 'Recorded', render: (r) => <>
      <RecordedTime value={r.recordedAt} prefs={prefs} />
      <details className="pricing-history-details">
        <summary>Details<span className="pricing-history-sr-only"> for version {r.version}</span></summary>
        <dl><dt>Revision ID</dt><dd>{r.id}</dd><dt>Actor ID</dt><dd>{r.actorId}</dd>
          <dt>Recorded</dt><dd>{r.recordedAt}</dd>
          <dt>Category</dt><dd>{r.categoryName}</dd><dt>Dosage</dt><dd>{r.dosage}</dd>
          <dt>Rule</dt><dd><SavedMembers revision={r} evidence /></dd></dl>
      </details></> },
  ];
  return <Dialog title="Pricing Rules History" eyebrow="Pricing Rules"
    className="pricing-history-dialog" onClose={onClose} returnFocusRef={returnFocusRef}>
    <div className="pricing-combination-history">
      <div className="pricing-history-context" aria-label="Rule context">
        {context ? <><p><strong>{context.categoryName}</strong> · Dosage {dosage}</p>
          {memberKey && <SavedMembers revision={context} />}</>
          : <p><strong>Dosage {dosage}</strong>{busy ? ' · Loading…' : ''}</p>}
      </div>
      <section className="pricing-history-section" aria-label="Price history">
        <h3>Price history</h3>
        {error ? <div className="pricing-history-message" role="alert"><p>{error}</p><button type="button" className="admin-button"
          onClick={() => setRetry((n) => n + 1)}>Retry</button></div>
          : <DataTable columns={columns} rows={page?.items || []} rowKey={(r) => r.id} loading={busy} skeletonRows={3}
            label="Saved pricing revisions" testIdPrefix="combination-history"
            empty={<p>No saved revisions.</p>} />}
        <HistoryPagination label="Price history" offset={offset} page={page} busy={busy} error={error} onChange={setOffset} />
      </section>
      {ruleId && <StatusHistory key={ruleId} ruleId={ruleId} prefs={prefs} />}
    </div>
  </Dialog>;
}

function sameSnapshot(a, b) {
  return Boolean(b) && a.categoryName === b.categoryName && a.dosage === b.dosage
    && a.memberKey === b.memberKey
    && a.members.length === b.members.length
    && a.members.every((m, i) => m.id === b.members[i].id && m.name === b.members[i].name && m.mix === b.members[i].mix);
}

function SavedMembers({ revision, evidence = false }) {
  if (!revision.members.length) {
    return <span className="pricing-category-rule-badge">{formatRuleLabel(revision)}</span>;
  }
  return <ul className="pricing-history-members">{revision.members.map((m) => <li key={m.id}>
    <span>{m.name} <span className="pricing-history-mix">{m.mix ? 'Mix' : 'No Mix'}</span></span>
    {evidence && <><small>ID: {m.id}</small><small>v{m.version}</small></>}
  </li>)}</ul>;
}

function RecordedTime({ value, prefs }) {
  return <time dateTime={value}>{formatAdminTimestamp(value, prefs, true)}</time>;
}

function HistoryPagination({ label, offset, page, busy, error, onChange }) {
  return <nav className="pricing-history-pagination" aria-label={`${label} pagination`}>
    <span aria-live="polite">{label} · Page {Math.floor(offset / 25) + 1}{busy ? ' · Loading…' : error ? ' · Unavailable' : ''}</span>
    <div><button type="button" className="admin-button admin-button--secondary" disabled={busy || !offset}
      aria-label={`Previous ${label.toLowerCase()} page`} onClick={() => onChange(Math.max(0, offset - 25))}>Previous</button>
      <button type="button" className="admin-button admin-button--secondary" disabled={busy || Boolean(error) || page?.nextOffset == null}
        aria-label={`Next ${label.toLowerCase()} page`} onClick={() => onChange(page.nextOffset)}>Next</button></div>
  </nav>;
}

function StatusHistory({ ruleId, prefs }) {
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const ctl = new AbortController(); setBusy(true); setError(''); setPage(null);
    combinationStatusHistory(ruleId, offset, ctl.signal)
      .then((value) => { if (!ctl.signal.aborted) setPage(value); })
      .catch((cause) => { if (!ctl.signal.aborted) setError(cause.message); })
      .finally(() => { if (!ctl.signal.aborted) setBusy(false); });
    return () => ctl.abort();
  }, [ruleId, offset, retry]);
  return <section className="pricing-history-section pricing-history-status" aria-label="Status history">
    <h3>Status history</h3>
    {busy ? <p role="status">Loading…</p> : error ? <div className="pricing-history-message" role="alert"><p>{error}</p>
      <button type="button" className="admin-button" onClick={() => setRetry((n) => n + 1)}>Retry</button></div>
      : page?.items.length ? <ol className="pricing-history-events">{page.items.map((e) => <li key={e.id}>
        <div className="pricing-history-event-heading"><strong>{e.status === 'active' ? 'Active' : 'Inactive'}</strong>
          <span>v{e.version}</span>{e.version === 1 && <span>Initial</span>}</div>
        <div className="pricing-history-event-time"><RecordedTime value={e.recordedAt} prefs={prefs} /></div>
        <details className="pricing-history-details"><summary>Details<span className="pricing-history-sr-only"> for status version {e.version}</span></summary>
          <dl><dt>Event ID</dt><dd>{e.id}</dd><dt>Actor ID</dt><dd>{e.actorId}</dd>
            <dt>Revision ID</dt><dd>{e.revisionId}</dd><dt>Recorded</dt><dd>{e.recordedAt}</dd></dl>
        </details>
      </li>)}</ol>
        : <p>No status events.</p>}
    <HistoryPagination label="Status history" offset={offset} page={page} busy={busy} error={error} onChange={setOffset} />
  </section>;
}
