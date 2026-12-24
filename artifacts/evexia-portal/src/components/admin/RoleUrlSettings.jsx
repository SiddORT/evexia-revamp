import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LifeBuoy, Link2, Plus, RefreshCw, Search, SearchX } from 'lucide-react';
import '../../roleUrlSettings.css';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { roleUrlRequest } from '../../auth/adminSession.js';
import PrimaryDomainPanel from './PrimaryDomainPanel.jsx';

const TABS = [
  { id: 'mappings', label: 'Role mappings' },
  { id: 'primary', label: 'Primary domain' },
  { id: 'dns', label: 'DNS ownership' },
  { id: 'recovery', label: 'Recovery and deployment' },
];
const EMPTY = { hostname: '', role: 'admin', enabled: true };
const same = (a, b) => a.hostname === b.hostname && a.role === b.role && a.enabled === b.enabled;

export default function RoleUrlSettings({ onGuardChange }) {
  const confirm = usePlatformConfirm();
  const session = useAdminSession();
  const can = useResourceActions('setting_role_url');
  const allowed = can.mountedRead;
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState('loading');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null); // {id|null, version, base}
  const [draft, setDraft] = useState(EMPTY);
  const [roleBusy, setBusy] = useState(false);
  const [error, setError] = useState('');
   const [recoveryBlocked, setBlocked] = useState(false); // conflict / uncertain: reload required
   const blocked = recoveryBlocked || session?.user?.identity_kind !== 'super_admin';
  const [notice, setNotice] = useState('');
  const headRef = useRef(null);
  const [tab, setTab] = useState(TABS[0].id);
  const [primaryAttention, setPrimaryAttention] = useState(false);
  const [dnsAttention, setDnsAttention] = useState(false);
  const onAttentionChange = useCallback((primary, dns) => { setPrimaryAttention(primary); setDnsAttention(dns); }, []);
  const loadedOnce = useRef(false);
  const dirty = Boolean(editing) && !same(draft, editing.base);
  const [domains, setDomains] = useState([]);
  const [bootstrapHosts, setBootstrapHosts] = useState([]);
  const [primaryDirty, setPrimaryDirty] = useState(false);
  const [domainBusy, setDomainBusy] = useState(false);
  const busy = roleBusy || domainBusy;
  const dirtyRef = useRef(false);
  dirtyRef.current = { dirty: dirty || primaryDirty, busy };
  const patchDomain = useCallback((d) => setDomains((list) => [...list.filter((x) => x.hostname !== d.hostname && !(d.kind === 'primary' && x.kind === 'primary')), d]), []);

  const load = useCallback(async () => {
    setStatus('loading');
    try {
      const res = await roleUrlRequest();
      setItems(Array.isArray(res?.items) ? res.items : []);
      setDomains(Array.isArray(res?.domains) ? res.domains : []);
      setBootstrapHosts(Array.isArray(res?.bootstrap_hosts) ? res.bootstrap_hosts : []);
      loadedOnce.current = true; setStatus('ready');
      return true;
    } catch (e) { setStatus('error'); setError(e?.message || 'Role URLs could not be loaded.'); return false; }
  }, []);
  useEffect(() => { if (allowed) load(); }, [allowed, load]);
  useEffect(() => {
    onGuardChange?.(async () => {
      if (dirtyRef.current.busy) return false;
      const accepted = !dirtyRef.current.dirty || await confirm('Discard unsaved Role URL changes?');
      return accepted && !dirtyRef.current.busy;
    });
    return () => onGuardChange?.(null);
  }, [onGuardChange, confirm]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? items.filter((i) => `${i.hostname} ${i.role} ${i.enabled ? 'enabled' : 'disabled'}`.toLowerCase().includes(t)) : items;
  }, [items, q]);

  if (!allowed) return <section className="admin-panel admin-settings__section"><h2>Role URLs</h2><p role="alert">Only Super Admins can view or change Role URLs.</p></section>;

  const tabKey = (event, index) => {
    const last = TABS.length - 1;
    const target = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    setTab(TABS[target].id);
    document.getElementById(`role-urls-tab-${TABS[target].id}`)?.focus();
  };
  const panel = (id) => ({ role: 'tabpanel', id: `role-urls-panel-${id}`, 'aria-labelledby': `role-urls-tab-${id}`, hidden: tab !== id });

  const open = async (item) => {
    if (blocked || busy || (dirty && !await confirm('Discard unsaved Role URL changes?')) || dirtyRef.current.busy) return;
    const base = item ? { hostname: item.hostname, role: item.role, enabled: item.enabled } : EMPTY;
    setEditing({ id: item?.id || null, version: item?.version, base }); setDraft(base); setError(''); setBlocked(false); setNotice('');
  };
  const cancel = async () => { if (busy || (dirty && !await confirm('Discard unsaved Role URL changes?')) || dirtyRef.current.busy) return; setEditing(null); setError(''); setBlocked(false); };
  const fail = (e) => {
    if (e?.status === 409) { setBlocked(true); setError('Another change was saved first. Your draft is kept. Reload and review the current list before saving again.'); }
    else if (e?.ambiguous) { setBlocked(true); setError('The result of this save is uncertain. It will not be retried automatically. Reload to check whether it was saved.'); }
    else setError(e?.message || 'Save failed. Your draft is kept.');
  };
  const save = async (e) => {
    e.preventDefault();
    if (busy || blocked) return;
    const body = { hostname: draft.hostname.trim().toLowerCase(), role: draft.role.trim(), enabled: draft.enabled };
    if (!body.hostname || !body.role) { setError('Hostname and role are required.'); return; }
    setBusy(true); setError('');
    try {
      await roleUrlRequest(editing.id ? `/${editing.id}/edit` : '', editing.id ? { ...body, version: editing.version } : body);
      setEditing(null); setNotice('Role URL saved.');
      await load();
    } catch (err) { fail(err); } finally { setBusy(false); }
  };
  const reload = async () => {
    if (await load()) {
      setError('');
      if (editing) {
        setEditing((c) => ({ ...c, stale: true }));
        setBlocked(true);
      } else setBlocked(false);
    }
  };
  const current = editing?.id ? items.find((item) => item.id === editing.id) : null;
  const review = () => {
    if (editing.id && !current) return;
    setEditing({ ...editing, version: current?.version, base: current ? { hostname: current.hostname, role: current.role, enabled: current.enabled } : EMPTY, stale: false });
    setBlocked(false);
    setNotice('Current mapping reviewed. Your draft is kept; saving will use the reviewed version.');
  };
  const toggle = async (item) => {
    setBusy(true); setNotice(''); setError('');
    try { await roleUrlRequest(`/${item.id}/edit`, { hostname: item.hostname, role: item.role, enabled: !item.enabled, version: item.version }); setNotice(`${item.hostname} ${item.enabled ? 'disabled' : 'enabled'}.`); await load(); }
    catch (err) { fail(err); } finally { setBusy(false); }
  };

  const panelLoaded = status === 'ready' || loadedOnce.current;
  const marks = {
    mappings: { unsaved: dirty, attention: recoveryBlocked || Boolean(error) || Boolean(editing?.stale) },
    primary: { unsaved: primaryDirty, attention: primaryAttention },
    dns: { attention: dnsAttention },
    recovery: {},
  };
  // Explains locks whose cause lives on a tab other than the selected one.
  const domainTab = tab === 'primary' || tab === 'dns';
  const lock = tab !== 'recovery' && session?.user?.identity_kind !== 'super_admin' ? 'Only a Super Admin can make changes here.'
    : tab === 'mappings' && domainBusy ? 'A domain change is in progress. Role mapping changes are locked until it finishes.'
    : !domainTab ? ''
    : recoveryBlocked ? 'Domain changes are locked until the role mapping change is reloaded and reviewed.'
    : roleBusy ? 'Saving a role mapping. Domain changes are locked until it finishes.'
    : editing ? 'Domain changes are locked while a Role URL draft is open. Save or cancel it first.' : '';

  return <section className="admin-panel role-urls" aria-labelledby="role-urls-heading" aria-busy={status === 'loading'}>
    <header className="role-urls__intro">
      <h2 id="role-urls-heading" ref={headRef}>Role URLs <span className="role-urls__tag">Shared setting</span></h2>
      <p className="role-urls__boundary">Shared by every user · Super Admin only. Mapping a hostname does not register a domain, configure DNS or HTTPS, or confirm deployment readiness. Doctor is a mock preview.</p>
    </header>
    <div className="role-urls__tabs" role="tablist" aria-label="Role URLs sections">{TABS.map((item, index) => {
      const { unsaved, attention } = marks[item.id];
      return <button key={item.id} type="button" role="tab" id={`role-urls-tab-${item.id}`} aria-controls={`role-urls-panel-${item.id}`}
        aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1} data-attention={attention || undefined} data-testid={`tab-role-url-${item.id}`}
        onClick={() => setTab(item.id)} onKeyDown={(event) => tabKey(event, index)}>
        {item.label}
        {(unsaved || attention) && <><span className="role-urls__tab-mark" aria-hidden="true">{attention ? '!' : '•'}</span>
          <span className="sr-only">{[unsaved && ' (unsaved changes)', attention && ' (needs attention)'].filter(Boolean).join('')}</span></>}
      </button>;
    })}</div>
    {status === 'loading' && <p role="status" className="role-urls__skeleton" data-testid="status-role-urls-loading">Loading Role URLs...</p>}
    {status === 'error' && <p role="alert" className="role-urls__error">{error} <button type="button" onClick={reload} disabled={busy} data-testid="button-role-url-retry">Retry</button></p>}
    {lock && <div role="status" className="role-urls__lock" data-testid="status-role-url-lock"><p>{lock}</p>
      {domainTab && (recoveryBlocked || editing) && <button type="button" onClick={() => setTab('mappings')}>Open Role mappings</button>}</div>}
    <div {...panel('mappings')}>
    <p className="role-urls__description">Each exact hostname opens one role. Enabled mappings still require ownership verification and admission.</p>
    <div className="role-urls__bar">
      <label className="role-urls__search"><span className="role-urls__label">Search role URLs</span><span className="role-urls__field"><Search size={15} aria-hidden="true" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search hostname or role" data-testid="input-role-url-search" /></span></label>
      <button type="button" onClick={() => open(null)} disabled={busy || blocked || status !== 'ready'} data-testid="button-role-url-add" className="role-urls__primary-btn"><Plus size={16} aria-hidden="true" />Add Role URL</button>
      <button type="button" onClick={reload} disabled={busy || status === 'loading'} data-testid="button-role-url-reload" className="role-urls__secondary-btn"><RefreshCw size={15} aria-hidden="true" />Reload</button>
    </div>
    <div role="status" className="role-urls__notice">{notice}</div>
    {error && !editing && status !== 'error' && <p role="alert" className="role-urls__error">{error}</p>}
    {editing && <form className="role-urls__form" onSubmit={save} aria-label={editing.id ? 'Edit Role URL' : 'Add Role URL'} data-testid="form-role-url">
      <div className="role-urls__form-head"><h4>{editing.id ? 'Edit Role URL' : 'Add Role URL'}</h4></div>
      <label>Hostname<input value={draft.hostname} onChange={(e) => setDraft({ ...draft, hostname: e.target.value })} required maxLength={270} autoComplete="off" placeholder="mr.allergyevexia.com" data-testid="input-role-url-hostname" /></label>
      <label>Role<select value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} required data-testid="input-role-url-role">
        <option value="admin">Admin</option><option value="mr">MR</option><option value="doctor">Doctor (mock preview)</option>
      </select></label>
      <label className="role-urls__check"><input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} data-testid="checkbox-role-url-enabled" />Enabled</label>
      {error && status !== 'error' && <p role="alert" className="role-urls__error">{error}</p>}
      {editing.stale && <div role="status" className="role-urls__review">
        <p>{editing.id ? current ? `Current server mapping: ${current.hostname}, ${current.role}, ${current.enabled ? 'enabled' : 'disabled'} (version ${current.version}). Compare with your draft before continuing.` : 'This mapping was removed. Cancel this draft and add a new mapping if needed.' : 'Compare your draft with the reloaded list. If this hostname was already saved, cancel and edit that mapping instead.'}</p>
        {(!editing.id || current) && <button type="button" onClick={review}>I reviewed the current mappings; keep my draft</button>}
      </div>}
      <div className="role-urls__actions">
        <button type="submit" className="role-urls__primary-btn" disabled={busy || blocked || status !== 'ready' || (editing.id && !dirty)} data-testid="button-role-url-save">{busy ? 'Saving...' : 'Save'}</button>
        {blocked && <button type="button" onClick={reload} disabled={busy} data-testid="button-role-url-review">Reload to review</button>}
        <button type="button" onClick={cancel} disabled={busy} data-testid="button-role-url-cancel">Cancel</button>
      </div>
    </form>}
    {status !== 'ready' ? null
      : shown.length === 0 ? <div className={`role-urls__empty ${items.length ? 'role-urls__empty--nomatch' : 'role-urls__empty--directory'}`}>{items.length ? <SearchX size={24} aria-hidden="true" /> : <Link2 size={24} aria-hidden="true" />}<div><strong>{items.length ? 'No matching mappings' : 'Your role directory is not configured'}</strong><p>{items.length ? 'No Role URLs match your search. Try another hostname or role, or clear the search field.' : 'No Role URLs yet. Add one to map a hostname to a role.'}</p></div></div>
      : <ul className="role-urls__list">{shown.map((i) => <li key={i.id} data-testid={`row-role-url-${i.id}`}>
        <div><strong>{i.hostname}</strong><small>Role: {i.role} · <span className={`role-urls__badge ${i.enabled ? 'role-urls__on' : 'role-urls__off'}`}>{i.enabled ? 'Enabled' : 'Disabled'}</span></small></div>
        <div className="role-urls__actions">
          <button type="button" onClick={() => open(i)} disabled={busy || blocked} aria-label={`Edit ${i.hostname}`}>Edit</button>
          <button type="button" onClick={() => toggle(i)} disabled={busy || blocked || Boolean(editing)} aria-label={`${i.enabled ? 'Disable' : 'Enable'} ${i.hostname}`}>{i.enabled ? 'Disable' : 'Enable'}</button>
        </div></li>)}</ul>}
    </div>
    {panelLoaded ? <PrimaryDomainPanel tab={tab} onSelectTab={setTab} onAttentionChange={onAttentionChange} items={items} domains={domains} listReady={status === 'ready'} parentBusy={blocked || roleBusy || status !== 'ready' || Boolean(editing)} onReload={load} onSaved={load} onDomainUpdate={patchDomain} onDirtyChange={setPrimaryDirty} onBusyChange={setDomainBusy} />
      : <><div {...panel('primary')} /><div {...panel('dns')} /></>}
    <div {...panel('recovery')}>
    {panelLoaded && <section className="role-urls__section" aria-labelledby="recovery-allowlist-heading">
      <h3 className="role-urls__h" id="recovery-allowlist-heading"><LifeBuoy size={16} aria-hidden="true" />Recovery access</h3>
      <p className="role-urls__description">These hosts stay reachable so you can recover if a domain is misconfigured. Being listed grants no role and no ownership.</p>
      {bootstrapHosts.length ? <ul className="role-urls__hosts" data-testid="list-bootstrap-hosts">{bootstrapHosts.map((h) => <li key={h}><code>{h}</code></li>)}</ul> : <p className="role-urls__empty">No recovery hosts were reported by the server.</p>}
    </section>}
    <aside className="role-urls__deployment" aria-labelledby="role-urls-deployment-heading">
      <h3 className="role-urls__h" id="role-urls-deployment-heading">Connect each hostname separately</h3>
      <p>Saving or activating a hostname here does not configure its infrastructure. Keep an unchanged, unmapped main-domain Admin URL available for recovery. There is no cross-domain sign-in.</p>
      <details className="role-urls__details"><summary>Deployment operator checklist</summary>
        <ul><li>Bind each domain to the deployment and configure DNS.</li><li>Enable HTTPS for every hostname.</li><li>Serve portal deep links with an SPA fallback.</li><li>Reverse-proxy <code>/api</code> on the same origin.</li></ul>
      </details>
    </aside>
    </div>
  </section>;
}
