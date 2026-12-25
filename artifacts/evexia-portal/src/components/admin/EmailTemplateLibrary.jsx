import { useEffect, useRef, useState } from 'react';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import MessageTemplateEditor from './MessageTemplateEditor.jsx';
import MessageTemplateDrawer from './MessageTemplateDrawer.jsx';
import MessageTemplatePreview from './MessageTemplatePreview.jsx';
import EmailTemplateTestDialog from './EmailTemplateTestDialog.jsx';
import { useOrderEventTemplates } from './OrderEventTemplates.jsx';
import { TemplateCard, TemplateToolbar, matchesTemplate, eventName } from './MessageTemplateCards.jsx';
import { usePlatformConfirm } from '../PlatformConfirmation.jsx';
import { EMAIL_EVENT_LABELS, loadEmailTemplates, getEmailTemplate, setEmailTemplateState } from '../../services/emailTemplates.js';

// Switching these off stops users getting into their accounts, so confirm first.
const ACCOUNT_ACCESS = {
  password_recovery: 'Staff, MR and Doctor users',
  account_invitation: 'Invited staff',
  mr_invitation: 'Invited MRs',
  doctor_invitation: 'Invited Doctors',
};

export default function EmailTemplateLibrary({ guard, onDirtyChange, onBusyChange }) {
  const can = useResourceActions('setting_templates');
  const mayToggle = useAdminSession().user?.identity_kind === 'super_admin';
  const mayTest = can.test_send;
  const confirm = usePlatformConfirm();
  const [snap, setSnap] = useState(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [editor, setEditor] = useState(null), [view, setView] = useState(null);
  const [busy, setBusy] = useState(false), [status, setStatus] = useState('');
  const [test, setTest] = useState(null);
  const [q, setQ] = useState(''), [audience, setAudience] = useState('all');
  const [digestOpen, setDigestOpen] = useState(false);
  const events = useOrderEventTemplates({ channel: 'email', guard, onDirtyChange, onBusyChange });
  const alive = useRef(true), request = useRef(0), selection = useRef(0), locked = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; request.current += 1; selection.current += 1; }; }, []);
  const load = async () => {
    const n = ++request.current; setLoading(true); setError('');
    try { const latest = await loadEmailTemplates(); if (alive.current && n === request.current) { setSnap(latest); return latest; } }
    catch (e) { if (alive.current && n === request.current) setError(e.message); }
    finally { if (alive.current && n === request.current) setLoading(false); }
    return null;
  };
  useEffect(() => { void load(); }, []);
  const refresh = async () => {
    if (locked.current) return;
    setStatus('');
    await Promise.all([load(), events.load()]);
  };
  const select = async (row, editing, discardConfirmed = false) => {
    if (locked.current || (!discardConfirmed && !await guard()) || !alive.current || locked.current) return;
    const n = ++selection.current; setError('');
    locked.current = true; setBusy(true); onBusyChange(true);
    // Keep the existing editor mounted until a complete detail read succeeds.
    try {
      const fresh = await getEmailTemplate(row.id);
      if (!alive.current || n !== selection.current) return;
      onDirtyChange(false);
      if (editing) { setView(null); setEditor({ key: crypto.randomUUID(), draft: fresh }); }
      else { setEditor(null); setView(fresh); }
    } catch (e) { if (alive.current && n === selection.current) setError(e.message); }
    finally { if (alive.current && n === selection.current) { locked.current = false; setBusy(false); onBusyChange(false); } }
  };
  const setActive = async (row, enabled) => {
    if (locked.current) return;
    const who = !enabled && ACCOUNT_ACCESS[row.eventKey];
    if (who && !await confirm(`Switch off “${row.name}”? ${who} will not receive this email.`,
      { title: 'Switch off this email?', actionLabel: 'Switch off' })) return;
    if (locked.current || !alive.current) return;
    locked.current = true; setBusy(true); onBusyChange(true); setStatus(''); setError('');
    try {
      const latest = await setEmailTemplateState(row, enabled);
      if (!alive.current) return;
      request.current += 1; setLoading(false); setSnap(latest);
      setStatus(`${row.name} switched ${enabled ? 'on' : 'off'}.`);
    } catch (e) {
      // Reload the saved state after a stale or uncertain change.
      if (alive.current) { await load(); if (alive.current) setError(e.message); }
    } finally {
      if (alive.current) { locked.current = false; setBusy(false); onBusyChange(false); }
    }
  };
  const close = async () => { if (locked.current || !await guard() || !alive.current || locked.current) return; selection.current += 1; onDirtyChange(false); setEditor(null); setView(null); };
  const saved = (latest) => { request.current += 1; setLoading(false); onDirtyChange(false); setSnap(latest); setEditor(null); setView(null); setStatus('Email template saved to the shared database.'); };
  const all = snap?.record.templates || [];
  const items = all.filter((t) => matchesTemplate(t.name, t.audiences, q, audience));
  const digest = snap?.record.digest;
  const showDigest = digest && matchesTemplate(digest.name, digest.audiences, q, audience);
  const eventItems = events.items.filter((t) => matchesTemplate(t.name, t.audiences, q, audience));
  const blocked = busy || events.busy || !!test;
  return <>
    <TemplateToolbar q={q} setQ={setQ} audience={audience} setAudience={setAudience} onRefresh={refresh} disabled={loading || events.loading || blocked} />
    {(loading || events.loading) && !snap && <p role="status">Loading email templates…</p>}
    {error && <div role="alert" className="admin-feedback admin-feedback--error">{error}<button type="button" onClick={refresh} disabled={loading}>Retry loading</button></div>}
    {events.error && <div role="alert" className="admin-feedback admin-feedback--error">{events.error}<button type="button" onClick={events.load} disabled={events.loading}>Retry loading</button></div>}
    {status && <p role="status" data-testid="text-template-status">{status}</p>}
    {events.status && <p role="status" data-testid="text-oet-status">{events.status}</p>}
    {(snap || events.snap) && <>
      {!items.length && !showDigest && !eventItems.length && <p className="admin-empty">No templates match.</p>}
      <ul className="mt-list">{items.map((t) => <TemplateCard key={t.id} testId={`card-template-${t.id}`} name={t.name} audiences={t.audiences}
          event={t.eventKey ? eventName(EMAIL_EVENT_LABELS[t.eventKey]) : 'Unassigned'} active={t.enabled}
          toggleDisabled={!t.eventKey || !mayToggle || loading || blocked} onToggle={(value) => setActive(t, value)}>
          <button type="button" disabled={blocked || loading} onClick={() => select(t, false)} data-testid={`button-preview-template-${t.id}`}>Preview</button>
          <button type="button" disabled={!can.edit || blocked || loading} onClick={() => select(t, true)} data-testid={`button-edit-template-${t.id}`}>Edit</button>
          <button type="button" disabled={!mayTest || blocked || loading || !!editor} onClick={() => setTest(t)}>Send test email</button>
        </TemplateCard>)}
        {showDigest && <TemplateCard testId="card-template-expiry-digest" name={digest.name} audiences={digest.audiences} event="Daily allergen expiry"
          active={digest.enabled} toggleDisabled={!mayToggle || loading || blocked} onToggle={(value) => setActive(digest, value)}>
          <button type="button" disabled={blocked || loading} onClick={() => setDigestOpen(true)} data-testid="button-preview-expiry-digest">Preview</button>
          <button type="button" disabled={!mayTest || blocked || loading} onClick={() => setTest(digest)}>Send test email</button>
        </TemplateCard>}
        {eventItems.map((t) => events.card(t, { disabled: busy || !!test, onTest: setTest }))}
      </ul></>}
    {events.drawer}
    {digestOpen && digest && <MessageTemplateDrawer onRequestClose={() => setDigestOpen(false)} title={digest.name} subtitle="Saved wording. The current expiry list is added when the email is sent.">
      <p><strong>Subject:</strong> {digest.subject}</p><p>{digest.introduction}</p>
    </MessageTemplateDrawer>}
    {(editor || view) && <MessageTemplateDrawer onRequestClose={close} title={editor ? 'Edit email template' : view.name}
      subtitle={editor ? 'Changes are saved to the shared database. No email is sent by this editor.' : `Saved version ${view.version} · Event: ${EMAIL_EVENT_LABELS[view.eventKey] || 'Unassigned — not triggered'}`}
      reader={!editor} actions={editor ? null : <><button type="button" className="admin-button" disabled={!can.edit || busy} onClick={() => select(view, true)} data-testid="button-drawer-edit-template">Edit</button>
        <button type="button" className="admin-button admin-button--secondary" disabled={busy || !!test} onClick={() => setTest(view)}>Send test email</button></>}>
      {error && <div role="alert" className="admin-feedback admin-feedback--error">{error} Your open draft or preview is unchanged.</div>}
      {editor ? <MessageTemplateEditor key={editor.key} draft={editor.draft} externalBusy={busy} events={snap?.record.events || []} onClose={close} onSaved={saved}
        onDirtyChange={onDirtyChange} onBusyChange={(b) => { locked.current = b; onBusyChange(b); }}
        onReopenLatest={(id) => select({ id }, true, true)} />
        : <MessageTemplatePreview key={view.id} reader channel="email" content={view.content} eventKey={view.eventKey} idPrefix="mtv" />}
    </MessageTemplateDrawer>}
    {test && <EmailTemplateTestDialog template={test} onClose={() => setTest(null)}
      onBusyChange={(value) => { locked.current = value; setBusy(value); onBusyChange(value); }} />}
  </>;
}
