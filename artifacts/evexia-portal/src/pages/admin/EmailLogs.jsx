import { useEffect, useState } from 'react';
import { Filter, Mail, RefreshCw, ShieldAlert } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { canReadCommunicationLogs, canReadResource, hasCapability } from '../../auth/capabilities.js';
import { getSession, reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import { formatAdminTimestamp, useAdminPreferences } from '../../components/admin/adminPreferences.js';
import ChannelSummary, { CHANNELS, OUTCOMES } from '../../components/admin/ChannelSummary.jsx';
import { loadCommunicationLogs } from '../../services/emailDelivery.js';
import { CATEGORY } from '../../services/messageStatusLabels.js';
import '../../activityLogs.css';
import '../../auditLogTable.css';
import '../../emailLogs.css';

const PAGE = 25;
const MAX_OFFSET = 10000;
const DAY = 86400000;
const EMPTY = { channel: '', outcome: '', start: '', end: '', purpose: '', portal: '', recipient: '' };
const CHANNEL = Object.fromEntries(CHANNELS);
const PURPOSE = { password_recovery: 'Password recovery', account_invitation: 'Account invitation', template_test: 'Template test email', allergy_schedule: 'Allergy test appointment', testimonial_marketing_consent: 'Testimonial marketing consent' };
const STATUS = { pending: 'Pending', preparing: 'Pending', sending: 'Sending', smtp_accepted: 'SMTP accepted', accepted: 'Provider accepted', failed: 'Failed', unknown: 'Unknown / interrupted', blocked: 'Blocked (not sent)', empty: 'Nothing to send', duplicate: 'Duplicate address (not sent)' };
const PORTAL = { doctor: 'Doctor portal', mr: 'MR portal', admin: 'Admin portal' };
const statusText = (r) => (r.outcome === 'not_sent' && r.category === 'template_disabled' ? 'Not sent (switched off)' : STATUS[r.status] || dash(r.status));
const SYSTEM_CATEGORY = { ...CATEGORY, preparation_interrupted: 'Preparation was interrupted', preparation_failed: 'Message could not be prepared',
  provider_rejected: 'Rejected by the provider', transport_uncertain: 'Outcome could not be confirmed', dispatch_window_expired: 'Sending window passed' };
// Fixed, public guidance only; never render SMTP exceptions or saved field values.
const SMTP_GUIDANCE = {
  template_disabled: 'This email template is switched off in Settings → Email & SMS Templates. No email was sent.',
  recovery_url_invalid: 'The trusted password-reset URL is missing or invalid. Ask the operator to configure an approved HTTPS PASSWORD_RECOVERY_URL ending in /reset-password, without credentials, query or fragment. Communication settings cannot supply this URL. No email was sent.',
  saved_smtp_missing: 'No default Email configuration is available. Save an SMTP configuration and make it the Email default in Settings → Communication.',
  saved_smtp_unsupported: 'The default Email configuration is not SMTP. Select an SMTP default in Settings → Communication; API and Platform email sends are not supported.',
  saved_smtp_insecure: 'The default SMTP configuration has security set to none. Select STARTTLS or TLS in Settings → Communication before sending email.',
  saved_smtp_unavailable: 'The saved default Email configuration or its credential cannot be read. Review Settings → Communication and ask the operator to restore encrypted storage access. No email was sent.',
  saved_smtp_invalid: 'The default SMTP configuration or credential is invalid. Review its host, port, TLS mode, username, app password and sender fields in Settings → Communication. If the failure persists, ask the operator to verify that exactly one default Email configuration exists; duplicate defaults also block sending.',
};
const dash = (v) => (v === null || v === undefined || v === '' ? '—' : String(v));
const sessionKey = (s) => (s.status === 'authenticated' && s.user?.id ? s.user.id : '');

function CompactValue({ value, label, limit = 28, mono = false }) {
  const text = dash(value);
  const content = mono ? <code>{text}</code> : text;
  if (text.length <= limit) return <span className="elog-value">{content}</span>;
  return (
    <details className="elog-disclosure">
      <summary aria-label={`Show full ${label}`}>
        <span className={mono ? 'elog-preview elog-preview--mono' : 'elog-preview'} aria-hidden="true">{text.slice(0, limit)}…</span>
        <span className="elog-disclosure__hint" aria-hidden="true">Full value</span>
      </summary>
      <div className="elog-disclosure__body">{content}</div>
    </details>
  );
}

function useSessionKey() {
  const [key, setKey] = useState(() => sessionKey(getSession()));
  useEffect(() => {
    const sync = () => setKey(sessionKey(getSession()));
    sync();
    return subscribeSession(sync);
  }, []);
  return key;
}

function validDate(v) {
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`))
    && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v && v >= '1970-01-01' && v <= '2099-12-31';
}
function buildFilters(f) {
  if ((f.start && !validDate(f.start)) || (f.end && !validDate(f.end))) return { error: 'Dates must be valid dates between 1970 and 2099.' };
  if (f.start && f.end && f.end < f.start) return { error: 'End date cannot be before start date.' };
  const r = f.recipient.trim();
  if (r && (r.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(r))) return { error: 'Recipient must be one exact email address.' };
  const p = {};
  if (f.start) p.start = `${f.start}T00:00:00Z`;
  if (f.end) p.end = new Date(Date.parse(`${f.end}T00:00:00Z`) + DAY).toISOString().replace('.000Z', 'Z');
  if (f.purpose) p.purpose = f.purpose;
  if (f.portal) p.portal = f.portal;
  if (f.channel) p.channel = f.channel;
  if (f.outcome) p.outcome = f.outcome;
  if (r) p.recipient = r;
  return { filters: p };
}

function Report({ sessionId, account }) {
  const prefs = useAdminPreferences();
  const [draft, setDraft] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const [formError, setFormError] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE);
  const [tick, setTick] = useState(0);
  const [s, setS] = useState({ loading: true, data: null, error: null });

  useEffect(() => {
    setDraft(EMPTY); setApplied(EMPTY); setFormError(''); setOffset(0); setS({ loading: true, data: null, error: null });
  }, [sessionId]);

  const checked = buildFilters(applied);
  const fkey = JSON.stringify(checked.filters || {});
  useEffect(() => {
    if (checked.error) { setS({ loading: false, data: null, error: null }); return undefined; }
    const ctl = new AbortController();
    let guard;
    try { guard = reportingIdentityGuard(); } catch { return undefined; }
    setS((p) => ({ loading: true, data: null, error: null, prev: p.data }));
    loadCommunicationLogs({ ...checked.filters, limit: pageSize, offset }, { signal: ctl.signal })
      .then((data) => {
        if (ctl.signal.aborted) return;
        try { guard(); } catch { return; }
        if (!data || !Array.isArray(data.items) || !data.channels) throw new Error('shape');
        if (offset > 0 && !data.items.length) { setOffset(Math.max(0, offset - pageSize)); return; }
        setS({ loading: false, data, error: null });
      })
      .catch((e) => {
        if (ctl.signal.aborted || e?.name === 'AbortError') return;
        try { guard(); } catch { return; }
        const denied = [401, 403].includes(e?.status);
        setS({ loading: false, data: null, error: { denied, message: denied ? 'Access to communication logs was denied for this session.' : e?.status === 400 || e?.status === 422 ? 'The filters were rejected by the server. Adjust them and retry.' : 'Communication logs could not be loaded. Check your connection and retry.' } });
      });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fkey, offset, pageSize, tick, sessionId]);

  const apply = (e) => {
    e.preventDefault();
    const r = buildFilters(draft);
    if (r.error) { setFormError(r.error); return; }
    setFormError(''); setOffset(0); setApplied({ ...draft, recipient: draft.recipient.trim() });
  };
  const reset = () => { setDraft(EMPTY); setApplied(EMPTY); setOffset(0); setFormError(''); };
  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  const { loading, data, error } = s;
  const total = data?.total ?? 0;
  const pageCount = Math.max(1, Math.min(Math.ceil(total / pageSize), Math.floor(MAX_OFFSET / pageSize) + 1));
  const page = Math.floor(offset / pageSize) + 1;
  const when = (v) => formatAdminTimestamp(v, prefs, true);
  const activeFilterCount = Object.values(applied).filter(Boolean).length;

  const columns = [
    { key: 'serial', label: 'Sr No', render: (_, index) => <span className="admin-table__serial">{index + 1}</span> },
    { key: 'time', label: 'Time', render: (r) => <><span className="audit-timestamp">{when(r.created_at)}</span>{r.updated_at && <small className="audit-timestamp audit-secondary">Updated: {when(r.updated_at)}</small>}</> },
    { key: 'channel', label: 'Channel', render: (r) => CHANNEL[r.channel] || dash(r.channel) },
    { key: 'message', label: 'Message', render: (r) => (r.source === 'account'
      ? <><span className="admin-table__name">{r.portal === 'doctor' && r.purpose === 'account_invitation' ? 'Doctor invitation' : PURPOSE[r.purpose] || dash(r.purpose)}</span><br /><small>{PORTAL[r.portal] || dash(r.portal)}</small></>
      : <><span className="admin-table__name">{dash(r.event_label)}</span>{r.number && <small className="audit-secondary">{r.number}</small>}</>) },
    { key: 'recipient', label: 'Recipient', render: (r) => <CompactValue value={r.recipient} label="recipient" /> },
    { key: 'template', label: 'Template / origin', render: (r) => (r.source === 'account'
      ? <><CompactValue value={r.template_id} label="template identifier" limit={22} /><small className="audit-secondary">{r.template_version == null ? '—' : `Version ${r.template_version}`}</small>
        <div className="audit-secondary">{r.origin}{r.origin !== 'Self-service' && <CompactValue value={r.actor_id} label="actor identifier" limit={24} />}</div></>
      : '—') },
    { key: 'status', label: 'Status', render: (r) => <span className="admin-badge">{statusText(r)}</span> },
    { key: 'category', label: 'Reason', render: (r) => <><CompactValue value={r.source === 'account' ? r.category : SYSTEM_CATEGORY[r.category] || r.category} label="reason" limit={r.source === 'account' ? 24 : 70} />{r.source === 'account' && r.status === 'failed' && Object.hasOwn(SMTP_GUIDANCE, r.category) && <details className="elog-disclosure elog-guidance"><summary>SMTP guidance</summary><p className="elog-disclosure__body">{SMTP_GUIDANCE[r.category]}</p></details>}</> },
    { key: 'id', label: 'Correlation ID', render: (r) => (r.source === 'account' || r.source === 'order'
      ? <CompactValue value={r.id} label="correlation identifier" limit={24} mono /> : '—') },
  ];
  const emptyView = error ? (
    <div className="admin-empty" role="alert"><div className="admin-empty__icon"><ShieldAlert size={20} /></div><strong>{error.denied ? 'Access denied' : 'Could not load'}</strong><p>{error.message}</p>
      {!error.denied && <button type="button" className="admin-button admin-button--secondary alog-retry" onClick={() => setTick((t) => t + 1)}>Retry</button>}</div>
  ) : checked.error ? (
    <div className="admin-empty" role="alert"><div className="admin-empty__icon"><ShieldAlert size={20} /></div><strong>Check filters</strong><p>{checked.error}</p></div>
  ) : (
    <div className="admin-empty" data-testid="status-email-empty"><div className="admin-empty__icon"><Mail size={20} /></div><strong>No messages found</strong><p>Adjust the filters or date range.</p></div>
  );

  return (
    <AdminLayout title="Communication Logs">
      <div className="admin-page-head">
        <div>
          <p className="admin-page-head__eyebrow">Read-only audit</p>
          <h1>Communication Logs</h1>
        </div>
        <div className="alog-head-actions">
          <button type="button" className="admin-button admin-button--secondary" aria-expanded={filterOpen} aria-controls="elog-filter-controls" onClick={() => setFilterOpen((open) => !open)} data-testid="button-email-filters">
            <Filter size={14} aria-hidden="true" /> Filters{activeFilterCount > 0 && <span className="elog-filter-count">({activeFilterCount} active)</span>}
          </button>
          <button type="button" className="admin-button admin-button--secondary" onClick={() => setTick((t) => t + 1)} data-testid="button-email-refresh"><RefreshCw size={14} aria-hidden="true" /> Refresh report</button>
        </div>
      </div>

      <div id="elog-filter-controls" className="admin-panel alog-filter-panel" hidden={!filterOpen} data-testid="section-email-filters">
        <form className="alog-filters" onSubmit={apply} noValidate data-testid="form-email-filters">
          <div className="admin-filter"><label htmlFor="elog-channel">Channel</label><SearchableSelect id="elog-channel" label="Channel" value={draft.channel} options={[{ value: '', label: 'All channels' }, ...CHANNELS.map(([value, label]) => ({ value, label }))]} onChange={(value) => setDraft((d) => ({ ...d, channel: value }))} placeholder="All channels" viewportMenu /></div>
          <div className="admin-filter"><label htmlFor="elog-status">Status</label><SearchableSelect id="elog-status" label="Status" value={draft.outcome} options={[{ value: '', label: 'All statuses' }, ...OUTCOMES.map(([value, label]) => ({ value, label }))]} onChange={(value) => setDraft((d) => ({ ...d, outcome: value }))} placeholder="All statuses" viewportMenu /></div>
          <div className="admin-filter"><label htmlFor="elog-start">Start date (UTC)</label><input id="elog-start" type="date" className="admin-select" value={draft.start} onChange={set('start')} /></div>
          <div className="admin-filter"><label htmlFor="elog-end">End date (UTC, inclusive)</label><input id="elog-end" type="date" className="admin-select" value={draft.end} onChange={set('end')} /></div>
          {account && <>
          <div className="admin-filter"><label htmlFor="elog-portal">Portal (account emails)</label>
            <SearchableSelect id="elog-portal" label="Portal" value={draft.portal}
              options={[{ value: '', label: 'All portals' }, { value: 'doctor', label: 'Doctor portal' }, { value: 'mr', label: 'MR portal' }, { value: 'admin', label: 'Admin workspace' }]}
              onChange={(value) => setDraft((d) => ({ ...d, portal: value }))} placeholder="All portals" viewportMenu />
          </div>
          <div className="admin-filter"><label htmlFor="elog-purpose">Purpose (account emails)</label><SearchableSelect id="elog-purpose" label="Purpose" value={draft.purpose} options={[{ value: '', label: 'All purposes' }, ...Object.entries(PURPOSE).map(([k, v]) => ({ value: k, label: v }))]} onChange={(value) => setDraft((d) => ({ ...d, purpose: value }))} placeholder="All purposes" viewportMenu /></div>
          <div className="admin-filter"><label htmlFor="elog-recipient">Recipient (exact account email)</label><input id="elog-recipient" type="email" className="admin-select" maxLength={254} autoComplete="off" value={draft.recipient} onChange={set('recipient')} /></div>
          </>}
          <div className="alog-filters__actions">
            <button type="submit" className="admin-button" data-testid="button-email-apply">Apply</button>
            <button type="button" className="admin-button admin-button--secondary" onClick={reset} data-testid="button-email-reset">Reset</button>
          </div>
          {formError && <p className="admin-feedback admin-feedback--error alog-filters__error" role="alert">{formError}</p>}
        </form>
      </div>

      <p className="alog-muted">“Successful” means the email server or provider accepted the message. It does not confirm delivery to the recipient.
        {' '}Order and event messages are kept for {data?.retention_days ?? 180} days.</p>
      {data && !data.scope.orders && <p className="alog-muted">Your access shows account and system emails only, not order and event messages.</p>}
      {data && !data.scope.account && <p className="alog-muted">Your access shows order and event messages only, not account and system emails.</p>}

      <ChannelSummary channels={data?.channels} loading={loading} />
      <p className="alog-muted" role="status" data-testid="summary-email-counts">
        {data ? `${total} matching in the list. Channel counts follow the dates${account ? ' and account-email filters' : ''}, not the Channel or Status filter.` : loading ? 'Loading summary…' : 'Summary unavailable'}
      </p>

      <section className="admin-panel audit-history elog-history" aria-label="Message history" data-testid="panel-email-logs">
        <DataTable columns={columns} rows={data?.items || []} rowKey={(r) => r.id} rowOffset={offset} label="Message history" testIdPrefix="email" loading={loading} loadingLabel="Loading communication logs…" skeletonRows={8} empty={emptyView} />
        <TablePagination page={page} pageCount={pageCount} pageSize={pageSize} filtered={total} total={total} label="messages" testId="text-email-pagination"
          onPageChange={(p) => { if (!loading && p >= 1 && p <= pageCount) setOffset((p - 1) * pageSize); }}
          onPageSizeChange={(size) => { setPageSize(size); setOffset(0); }} />
      </section>
    </AdminLayout>
  );
}

export default function EmailLogs() {
  const boundary = useAdminSession();
  const sessionId = useSessionKey();
  if (boundary.status !== 'authenticated' || !sessionId) return null;
  if (!canReadCommunicationLogs(boundary.user)) {
    return (
      <AdminLayout title="Communication Logs">
        <section className="admin-panel"><div className="admin-empty" role="alert"><div className="admin-empty__icon"><ShieldAlert size={20} /></div><strong>Access denied</strong><p>Communication Logs permission is not granted.</p></div></section>
      </AdminLayout>
    );
  }
  const account = canReadResource(boundary.user, 'email_log');
  const orders = hasCapability(boundary.user, 'setting_templates', 'history');
  return <Report key={`${sessionId}:${account}:${orders}`} sessionId={sessionId} account={account} />;
}
