import { useEffect, useState } from 'react';
import { MessagesSquare, RefreshCw, ShieldAlert } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import AccessDenied from '../../components/admin/AccessDenied.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { talkToDataRequest } from '../../auth/adminSession.js';
import { hasCapability } from '../../auth/capabilities.js';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { lookupFilters, lookupPeriod } from '../../components/talk/talkFormat.js';
import './talkToDataLog.css';

const EMPTY = { user_id: '', date_from: '', date_to: '', outcome: '', deleted: '' };
const OUTCOMES = { answered: 'Answered', failed: 'Failed', pending: 'In progress' };
const LOOKUP_STATES = { ok: 'Used', denied: 'Refused', failed: 'Failed' };

function Entry({ item, date, timestamp }) {
  return (
    <li className="admin-panel tdlog-entry" data-testid="row-talk-log">
      <div className="tdlog-entry__head">
        <div><strong>{item.user.name}</strong><span>{item.user.account}</span></div>
        <time dateTime={item.askedAt}>{timestamp(item.askedAt)}</time>
        <span className="admin-badge">{OUTCOMES[item.status]}</span>
        {item.chatDeletedAt && <span className="admin-badge tdlog-deleted">Deleted by user {timestamp(item.chatDeletedAt)}</span>}
      </div>
      <p className="tdlog-question">{item.question}</p>
      <details>
        <summary>Answer, data lookups and failures</summary>
        <h3>Answer</h3>
        <p className="tdlog-answer">{item.answer || 'No answer was saved.'}</p>
        {item.failure && <><h3>Failure</h3><p>{item.failure}</p></>}
        <h3>Data lookups</h3>
        {item.lookups.length ? (
          <ul>
            {item.lookups.map((lookup, index) => (
              <li key={index}>
                <strong>{lookup.label}</strong> — {LOOKUP_STATES[lookup.status]}
                {lookup.status === 'ok' ? `: ${lookupPeriod(lookup.period, date)} · ${lookupFilters(lookup.filters)}` : `: ${lookup.message}`}
                {Object.keys(lookup.args || {}).length > 0 && <small>Requested: {Object.entries(lookup.args).map(([key, value]) => `${key}=${value}`).join(', ')}</small>}
              </li>
            ))}
          </ul>
        ) : <p>None.</p>}
        <p className="tdlog-model">AI service: {item.provider} · {item.model}</p>
      </details>
    </li>
  );
}

function Log() {
  const { date, timestamp } = useAdminDateFormatters();
  const [filters, setFilters] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [tick, setTick] = useState(0);
  const [users, setUsers] = useState([]);
  const [state, setState] = useState({ loading: true, data: null, error: '' });

  useEffect(() => {
    const controller = new AbortController();
    talkToDataRequest('/log/users', { signal: controller.signal })
      .then((data) => setUsers(data.items))
      .catch(() => { /* The log request below reports failures. */ });
    return () => controller.abort();
  }, [tick]);

  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true, data: null, error: '' });
    talkToDataRequest('/log', { params: { ...filters, offset: (page - 1) * pageSize, limit: pageSize }, signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setState({ loading: false, data, error: '' }); })
      .catch((error) => { if (!controller.signal.aborted) setState({ loading: false, data: null, error: error.message }); });
    return () => controller.abort();
  }, [filters, page, pageSize, tick]);

  const set = (key) => (event) => { setFilters((current) => ({ ...current, [key]: event.target.value })); setPage(1); };
  const total = state.data?.total ?? 0;

  return (
    <AdminLayout title="Talk to Data Log">
      <div className="admin-page-head">
        <div>
          <p className="admin-page-head__eyebrow">Read-only audit</p>
          <h1>Talk to Data Log</h1>
        </div>
        <button type="button" className="admin-button admin-button--secondary" onClick={() => setTick((value) => value + 1)}><RefreshCw size={14} aria-hidden="true" /> Refresh</button>
      </div>
      <div className="admin-panel tdlog-filters">
        <label>User<select className="admin-select" value={filters.user_id} onChange={set('user_id')} data-testid="select-talk-log-user">
          <option value="">All users</option>
          {users.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.account})</option>)}
        </select></label>
        <label>From<input type="date" className="admin-select" value={filters.date_from} onChange={set('date_from')} /></label>
        <label>To<input type="date" className="admin-select" value={filters.date_to} onChange={set('date_to')} /></label>
        <label>Outcome<select className="admin-select" value={filters.outcome} onChange={set('outcome')}>
          <option value="">All outcomes</option><option value="answered">Answered</option><option value="failed">Failed</option>
        </select></label>
        <label>Chat<select className="admin-select" value={filters.deleted} onChange={set('deleted')}>
          <option value="">All chats</option><option value="true">Deleted by user</option><option value="false">Not deleted</option>
        </select></label>
        <button type="button" className="admin-button admin-button--secondary" onClick={() => { setFilters(EMPTY); setPage(1); }}>Reset</button>
      </div>
      {state.loading && <p role="status">Loading usage log…</p>}
      {state.error && <div className="admin-empty" role="alert"><div className="admin-empty__icon"><ShieldAlert size={20} /></div><strong>Could not load</strong><p>{state.error}</p></div>}
      {state.data && !state.data.items.length && <div className="admin-empty"><div className="admin-empty__icon"><MessagesSquare size={20} /></div><strong>No usage found</strong><p>Questions asked in Talk to Data appear here.</p></div>}
      {state.data && total > 0 && (
        <>
          <ul className="tdlog-list">{state.data.items.map((item) => <Entry key={item.id} item={item} date={date} timestamp={timestamp} />)}</ul>
          <div className="admin-panel">
            <TablePagination page={page} pageCount={Math.max(1, Math.ceil(total / pageSize))} pageSize={pageSize} filtered={total} total={total} label="questions" onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} testId="status-talk-log-count" />
          </div>
        </>
      )}
    </AdminLayout>
  );
}

export default function TalkToDataLog() {
  const { user } = useAdminSession();
  if (!hasCapability(user, 'talk_to_data_log', 'view')) return <AccessDenied title="Talk to Data Log" message="Talk to Data Log permission is required." />;
  return <Log key={user.id} />;
}
