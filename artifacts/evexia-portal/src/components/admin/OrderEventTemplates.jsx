import { useEffect, useMemo, useRef, useState } from 'react';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import MessageTemplateDrawer from './MessageTemplateDrawer.jsx';
import EmailTemplateTestDialog from './EmailTemplateTestDialog.jsx';
import { TemplateCard, TemplateToolbar, matchesTemplate, eventName } from './MessageTemplateCards.jsx';
import { orderNotificationRequest, getSession } from '../../auth/adminSession.js';
import { buildEmailPreview } from '../../services/messageTemplatePreview.js';
import { orderEmailContent } from '../../services/emailPresentation.js';
import './orderEventTemplates.css';
import { businessTextError } from '../../services/masterValidation.js';

const CH = [['email', 'Email'], ['sms', 'SMS'], ['waba', 'WhatsApp (WABA)']];
const CH_LABEL = Object.fromEntries(CH);
const PLACEMENT = 'mr_immunotherapy_placed';
const PLACEMENT_VARIABLES = ['mr_name', 'patient_name', 'placement_date'];
const SAMPLE = { order_number: 'IMM-2025-00417', order_type: 'Immunotherapy', event_name: 'Order shipped', status: 'Shipped', mr_name: 'Fictional MR Kavya Rao', timestamp: '14 Mar 2025, 4:12 PM', transaction_amount: 'INR 18,450.00', company_name: 'EVEXIA Life Sciences', patient_name: 'Fictional Patient', placement_date: '03/11/2026',
  recipient_name: 'Fictional Recipient', courier_name: 'Fictional Courier', tracking_number: 'TRK-000417', rejection_reason: 'Fictional reason',
  credit_note_number: 'CN-SAMPLE-012', doctor_name: 'Fictional Dr Meera Shah', appointment_date: '18/03/2025', appointment_time: '11:30 IST',
  venue: 'Fictional Clinic', due_date: '25/03/2025', outstanding_amount: '4,200.00', new_mr_name: 'Fictional MR Arjun Nair',
  previous_mr_name: 'Fictional MR Kavya Rao', po_number: 'PO-SAMPLE-0042', po_date: '14/03/2025', expected_date: '21/03/2025' };
const PLACEHOLDERS = Object.keys(SAMPLE);
const EMAIL_SAMPLE = { ...SAMPLE, order_number: 'KIT-SAMPLE-00417', order_type: 'Kits & Consumables',
  timestamp: '14 Mar 2025, 04:12 PM IST (Asia/Kolkata, UTC+05:30)', transaction_amount: '18,450.00' };
const READINESS = {
  template_only: 'Template only — no SMS/WABA delivery for this trigger',
  ready: 'Ready to send', not_assigned: 'Not assigned to an event', template_required: 'No template for this event', template_disabled: 'Template disabled',
  dlt_template_required: 'DLT template ID required', template_approval_metadata_required: 'Approved provider template name and language required',
  configuration_required: 'Channel provider not configured', configuration_invalid: 'Channel configuration invalid', configuration_unreadable: 'Channel configuration unreadable',
  unsupported_provider: 'Provider not supported for this channel', sms_provider_required: 'No SMS provider connected', provider_metadata_required: 'Provider metadata required',
  saved_smtp_missing: 'Saved Email SMTP missing', saved_smtp_unsupported: 'Saved Email SMTP unsupported', saved_smtp_insecure: 'Saved Email SMTP insecure',
  saved_smtp_unavailable: 'Saved Email SMTP unavailable', saved_smtp_invalid: 'Saved Email SMTP invalid',
};
const readiness = (r) => READINESS[r] || (r ? `Unrecognised status (${r})` : 'Readiness unknown');
const why = (t) => (t.blockers?.length ? t.blockers.map(readiness).join('; ') : readiness(t.readiness));
const CATEGORY = { ...READINESS, missing_recipient: 'No contact saved for the recipient', invalid_recipient: 'Saved contact is not usable',
  recipient_unavailable: 'Recipient account is unavailable', recipient_unreadable: 'Recipient contact could not be read',
  duplicate_destination: 'Same address already used for this event', configuration_or_template_changed: 'Sender or template changed before sending',
  order_cancelled: 'Order was cancelled', balance_settled: 'Balance was already settled', booster_stopped: 'Next dose no longer due',
  appointment_changed: 'Appointment changed', transport_interrupted: 'Sending was interrupted' };
const DRAFT_PREFIX = 'evexia.orderEventTemplate.draft.';
const draftKey = (id) => `${DRAFT_PREFIX}${getSession().user?.id || 'anon'}.${id || 'new'}`;
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const sub = (t, html = false) => String(t || '').replace(/\{\{([a-z_]+)\}\}/g, (m, k) => (PLACEHOLDERS.includes(k) ? (html ? esc(SAMPLE[k]) : SAMPLE[k]) : m));
const unknownTokens = (texts, allowed) => [...new Set(texts.join('\n').match(/\{\{[^}]*\}\}/g) || [])].filter((t) => !allowed.includes(t.slice(2, -2)));
const allowedVariables = (eventKey, events, variables) => (eventKey === PLACEMENT ? PLACEMENT_VARIABLES
  : events.find((e) => e.key === eventKey)?.variables || (variables?.length ? variables : PLACEHOLDERS));
const blank = (channel) => ({ id: null, channel, eventKey: null, name: '', enabled: false, subject: '', html: '', text: '', dltId: '', providerTemplate: '', language: '', parameters: [] });
const bodyOf = (d) => ({ channel: d.channel, eventKey: d.eventKey || null, name: d.name.trim(), enabled: !!d.enabled, subject: d.channel === 'email' ? d.subject || '' : '', html: d.channel === 'email' ? d.html || '' : '', text: d.text || '', dltId: d.dltId || '', providerTemplate: d.providerTemplate || '', language: d.language || '', parameters: (d.parameters || []).filter(Boolean) });
const readDraft = (id) => { try { const v = JSON.parse(sessionStorage.getItem(draftKey(id)) || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; } };
const writeDraft = (id, d) => { try { sessionStorage.setItem(draftKey(id), JSON.stringify(d)); } catch { /* storage unavailable */ } };
const dropDraft = (id) => { try { sessionStorage.removeItem(draftKey(id)); } catch { /* storage unavailable */ } };

function missing(t) {
  const m = [];
  if (!t.name?.trim()) m.push('name');
  if (t.eventKey === PLACEMENT) {
    if (!t.text?.trim()) m.push('message text');
    return m;
  }
  if (t.channel === 'email' && !t.subject?.trim()) m.push('subject');
  if (t.channel === 'email' && !t.html?.trim() && !t.text?.trim()) m.push('HTML or text body');
  if (t.channel === 'sms' && !t.text?.trim()) m.push('message text');
  if (t.channel === 'sms' && !t.dltId?.trim()) m.push('DLT template ID');
  if (t.channel === 'waba' && !t.providerTemplate?.trim()) m.push('approved provider template name');
  if (t.channel === 'waba' && !t.language?.trim()) m.push('language');
  return m;
}

/** One saved order-event list with its editor, preview and on/off switch. */
export function useOrderEventTemplates({ channel, guard, onDirtyChange, onBusyChange }) {
  const can = useResourceActions('setting_templates');
  const mayActivate = useAdminSession().user?.identity_kind === 'super_admin';
  const [snap, setSnap] = useState(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [editor, setEditor] = useState(null), [view, setView] = useState(null);
  const [status, setStatus] = useState(''), [busy, setBusy] = useState(false);
  const alive = useRef(true), req = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; req.current += 1; }; }, []);
  const load = async () => {
    const n = ++req.current; setLoading(true); setError('');
    try {
      const d = await orderNotificationRequest('/admin/order-event-templates');
      if (!alive.current || n !== req.current) return null;
      if (!Array.isArray(d?.items) || !Array.isArray(d?.events)) throw new Error('Templates returned an invalid response.');
      setSnap(d); return d;
    } catch (e) { if (alive.current && n === req.current) setError(e.message); }
    finally { if (alive.current && n === req.current) setLoading(false); }
    return null;
  };
  useEffect(() => { void load(); }, []);
  const events = snap?.events || [];
  const evLabel = (k) => events.find((e) => e.key === k)?.label || (k ? k : 'Unassigned (not triggered)');

  const startEdit = async (t) => {
    if (busy || !await guard()) return;
    const recovered = readDraft(t.id);
    const base = { ...blank(t.channel), ...t, parameters: [...(t.parameters || [])] };
    onDirtyChange(!!recovered); setView(null); setStatus('');
    setEditor({ key: Date.now(), base, draft: recovered ? { ...base, ...recovered.draft, id: base.id, channel: base.channel } : base, recovered: !!recovered, recoveredVersion: recovered?.version ?? null, error: '', conflict: false });
  };
  const close = async () => { if (busy || !await guard()) return; onDirtyChange(false); setEditor(null); setView(null); };
  const edit = (patch) => setEditor((e) => {
    const draft = { ...e.draft, ...patch };
    writeDraft(e.base.id, { draft, version: e.base.version ?? null });
    onDirtyChange(true);
    return { ...e, draft };
  });
  const discardDraft = () => { dropDraft(editor.base.id); onDirtyChange(false); setEditor((e) => ({ ...e, draft: e.base, recovered: false, recoveredVersion: null, error: '', conflict: false })); };
  const save = async () => {
    if (busy) return;
    const d = editor.draft;
    if (!d.name.trim()) { setEditor((e) => ({ ...e, error: 'Enter a template name.' })); return; }
    if (businessTextError(d.name)) {
      setEditor((e) => ({ ...e, error: businessTextError(d.name) }));
      document.getElementById('order-event-template-name')?.focus();
      return;
    }
    const bad = unknownTokens(d.channel === 'email' ? [d.subject, d.html, d.text] : [d.text], allowedVariables(d.eventKey, events, snap?.variables));
    if (bad.length) { setEditor((e) => ({ ...e, error: `Remove unsupported placeholders: ${bad.join(', ')}.` })); return; }
    setBusy(true); onBusyChange(true);
    try {
      await orderNotificationRequest(`/admin/order-event-templates/${d.id}/edit`, { ...bodyOf(d), version: editor.base.version });
      if (!alive.current) return;
      dropDraft(d.id); onDirtyChange(false); setEditor(null);
      setStatus('Template saved to the shared database. Nothing was sent.');
      await load();
    } catch (e) {
      if (alive.current) setEditor((x) => ({ ...x, error: `${e.message}${e.ambiguous ? '' : ' Your draft is kept in this tab.'}`, conflict: e.status === 409 || !!e.ambiguous }));
    } finally { if (alive.current) { setBusy(false); onBusyChange(false); } }
  };
  const reloadBase = async () => {
    const d = await load(); if (!d || !alive.current) return;
    const fresh = d.items.find((t) => t.id === editor.base.id);
    setEditor((e) => ({ ...e, base: fresh ? { ...blank(fresh.channel), ...fresh } : e.base, error: fresh ? 'Latest saved list loaded. Your draft is unchanged; review the event assignment and save again.' : 'This template no longer exists. Your draft is kept; copy what you need.', conflict: false }));
  };
  const setActive = async (t, enabled) => {
    if (busy) return;
    setBusy(true); onBusyChange(true); setStatus(''); setError('');
    let failure = '';
    try { await orderNotificationRequest(`/admin/order-event-templates/${t.id}/state`, { version: t.version, enabled }); }
    catch (e) { failure = e.message; }
    // The saved list is authoritative, including after an uncertain or stale change.
    if (alive.current) await load();
    if (!alive.current) return;
    if (failure) setError(failure);
    else setStatus(`${t.name} switched ${enabled ? 'on' : 'off'}.`);
    setBusy(false); onBusyChange(false);
  };

  const card = (t, { disabled = false, onTest = null } = {}) => {
    const neverSends = t.eventKey === PLACEMENT && t.channel !== 'email';
    return <TemplateCard key={t.id} testId={`card-oet-${t.id}`} name={t.name} audiences={t.audiences}
      event={t.eventKey ? eventName(evLabel(t.eventKey)) : 'Unassigned'} active={!neverSends && !!t.enabled}
      toggleDisabled={neverSends || !mayActivate || busy || loading || disabled} onToggle={(value) => setActive(t, value)}>
      <button type="button" disabled={busy || disabled} onClick={async () => { if (await guard()) { onDirtyChange(false); setEditor(null); setView(t); } }} data-testid={`button-oet-preview-${t.id}`}>Preview</button>
      <button type="button" disabled={!can.edit || busy || disabled} onClick={() => startEdit(t)} data-testid={`button-oet-edit-${t.id}`}>Edit</button>
      {onTest && <button type="button" disabled={!mayActivate || busy || loading || disabled} onClick={() => onTest(t)} data-testid={`button-oet-test-${t.id}`}>Send test email</button>}
    </TemplateCard>;
  };

  const drawer = (editor || view) && <MessageTemplateDrawer onRequestClose={close} title={editor ? `Edit ${CH_LABEL[editor.draft.channel]} template` : view.name}
    subtitle={editor ? 'Saves to the shared database. Saving does not send any message.' : `Shared · Version ${view.version} · ${evLabel(view.eventKey)}`}>
    <CannotSend t={editor ? editor.base : view} />
    {editor ? <Editor ed={editor} events={events} busy={busy} edit={edit} save={save} discard={discardDraft} reload={reloadBase} close={close} variables={snap?.variables} />
      : <Preview t={view} events={events} />}
  </MessageTemplateDrawer>;

  return { snap, events, loading, error, status, busy, load, card, drawer,
    items: (snap?.items || []).filter((t) => t.channel === channel) };
}

/** Why a saved message cannot send; shown when it is opened, not in the listing. */
function CannotSend({ t }) {
  if (!t.readiness || t.readiness === 'ready') return null;
  const gaps = missing(t);
  return <p className="mt-note" data-testid="text-oet-cannot-send">Cannot send yet: {why(t)}{gaps.length ? ` · Missing: ${gaps.join(', ')}` : ''}</p>;
}

export default function OrderEventTemplates({ guard, onDirtyChange, onBusyChange, fixedChannel = null }) {
  const can = useResourceActions('setting_templates');
  const [selectedChannel, setChannel] = useState('email');
  const [q, setQ] = useState(''), [audience, setAudience] = useState('all');
  const [test, setTest] = useState(null), [testing, setTesting] = useState(false);
  const channel = fixedChannel || selectedChannel;
  const { snap, events, loading, error, status, busy, load, card, drawer, items } =
    useOrderEventTemplates({ channel, guard, onDirtyChange, onBusyChange });
  const matrix = useMemo(() => events.map((e) => ({ ...e, byCh: Object.fromEntries(CH.map(([c]) => [c, (snap?.items || []).find((t) => t.channel === c && t.eventKey === e.key)])) })), [snap]);
  const shown = items.filter((t) => matchesTemplate(t.name, t.audiences, q, audience));

  return <div className="oet">
    <TemplateToolbar q={q} setQ={setQ} audience={audience} setAudience={setAudience} onRefresh={load} disabled={loading || busy} />
    {loading && !snap && <div className="oet-skel" aria-busy="true" aria-label="Loading templates"><span /><span /><span /></div>}
    {error && <div role="alert" className="admin-feedback admin-feedback--error">{error} <button type="button" onClick={load} disabled={loading}>Retry loading</button></div>}
    {status && <p role="status" data-testid="text-oet-status">{status}</p>}
    {snap && <>
      {!fixedChannel && <div className="oet-matrix-wrap"><table className="oet-matrix oet-matrix--events" data-testid="table-oet-readiness"><caption>Event coverage and readiness</caption>
        <thead><tr><th scope="col">Event and recipient</th>{CH.map(([c, l]) => <th key={c} scope="col">{l}</th>)}</tr></thead>
        <tbody>{matrix.map((e) => <tr key={e.key}><th scope="row">{e.label}</th>{CH.map(([c]) => { const t = e.byCh[c]; return <td key={c}>{t ? <span className={`oet-pill${t.enabled ? ' oet-pill--on' : ''}`}>{t.enabled ? 'Enabled' : 'Disabled'} · {why(t)}</span> : <span className="oet-pill oet-pill--none">{e.channels?.includes(c) === false ? 'Uses Email Templates' : 'No template'}</span>}</td>; })}</tr>)}</tbody></table></div>}
      {!fixedChannel && <div className="admin-tabs" role="group" aria-label="Event channel">{CH.map(([c, l]) => <button key={c} type="button" aria-pressed={channel === c} className={channel === c ? 'is-on' : ''} onClick={() => setChannel(c)} data-testid={`button-oet-channel-${c}`}>{l}</button>)}</div>}
      {!shown.length && <p className="admin-empty">No templates match.</p>}
      <ul className="mt-list">{shown.map((t) => card(t, { disabled: testing, onTest: t.channel === 'email' ? setTest : null }))}</ul>
    </>}
    {drawer}
    {test && <EmailTemplateTestDialog template={test} onClose={() => setTest(null)} onBusyChange={(value) => { setTesting(value); onBusyChange(value); }} />}
    {!fixedChannel && can.history && <DeliveryAttempts />}
  </div>;
}

function Editor({ ed, events, busy, edit, save, discard, reload, close, variables }) {
  const can = useResourceActions('setting_templates');
  const maySave = ed.base.id ? can.edit : can.add;
  const mayActivate = useAdminSession().user?.identity_kind === 'super_admin';
  const d = ed.draft, c = d.channel;
  const vars = allowedVariables(d.eventKey, events, variables);
  const params = d.parameters || [];
  return <form className="oet-form" onSubmit={(e) => { e.preventDefault(); void save(); }}><fieldset className="oet-edit-fields" disabled={busy}>
    {ed.recovered ? <div className="admin-feedback" role="status">Recovered an unsaved draft from this tab{ed.recoveredVersion != null && ed.base.version != null && ed.recoveredVersion !== ed.base.version ? ` (based on version ${ed.recoveredVersion}; latest is ${ed.base.version} — review before saving)` : ''}. <button type="button" onClick={discard}>Discard draft</button></div> : null}
    {ed.error && <div role="alert" className="admin-feedback admin-feedback--error">{ed.error}{ed.conflict && <> <button type="button" disabled={busy} onClick={reload} data-testid="button-oet-load-latest">Load latest (keep draft)</button></>}</div>}
    <div className="oet-grid">
      <label className="mt-field"><span>Template name</span><input id="order-event-template-name" aria-invalid={Boolean(businessTextError(d.name))} aria-describedby={businessTextError(d.name) ? 'order-event-name-error' : undefined} value={d.name} maxLength={100} required onChange={(e) => edit({ name: e.target.value })} data-testid="input-oet-name" />
        {businessTextError(d.name) && <span id="order-event-name-error" role="alert">{businessTextError(d.name)}</span>}</label>
      <label className="mt-field"><span>Assigned event</span><select disabled={!mayActivate && Boolean(ed.base.enabled)} value={d.eventKey || ''} onChange={(e) => edit({ eventKey: e.target.value || null })} data-testid="select-oet-event"><option value="">Unassigned (not triggered)</option>{events.filter((ev) => !ev.channels || ev.channels.includes(c)).map((ev) => <option key={ev.key} value={ev.key}>{ev.label}</option>)}</select></label>
      {d.eventKey === PLACEMENT ? <p className="mt-note">Template only. Saving requires no approval metadata and cannot activate SMS/WABA delivery.</p> : <label className="oet-check"><input type="checkbox" disabled={!mayActivate} checked={!!d.enabled} onChange={(e) => edit({ enabled: e.target.checked })} data-testid="checkbox-oet-enabled" /> Enabled (delivery state changes remain protected)</label>}
    </div>
    <p className="mt-note">Allowed placeholders: {vars.map((v) => <code key={v}>{`{{${v}}}`}</code>).reduce((a, x, i) => (i ? [...a, ' ', x] : [x]), [])}. Each event has one template per channel; assigning an event already in use returns a conflict and keeps your draft.</p>
    {c === 'email' && <>
      <label className="mt-field"><span>Subject</span><input value={d.subject} maxLength={200} onChange={(e) => edit({ subject: e.target.value })} data-testid="input-oet-subject" /></label>
      <label className="mt-field"><span>HTML body</span><textarea rows={10} value={d.html} onChange={(e) => edit({ html: e.target.value })} data-testid="input-oet-html" /></label>
      <label className="mt-field"><span>Plain text body</span><textarea rows={5} value={d.text} onChange={(e) => edit({ text: e.target.value })} data-testid="input-oet-text" /></label></>}
    {c === 'sms' && <>
      <label className="mt-field"><span>DLT template ID (required to send; from your DLT registration, not generated here)</span><input value={d.dltId} maxLength={64} onChange={(e) => edit({ dltId: e.target.value })} data-testid="input-oet-dlt" /></label>
      <label className="mt-field"><span>Message text (must match the registered DLT text)</span><textarea rows={5} value={d.text} onChange={(e) => edit({ text: e.target.value })} data-testid="input-oet-sms-text" /></label>
      <p className="mt-note">{d.text.length} characters</p></>}
    {c === 'waba' && <>
      <label className="mt-field"><span>Approved provider template name (exact, from your WhatsApp Business Manager)</span><input value={d.providerTemplate} maxLength={512} onChange={(e) => edit({ providerTemplate: e.target.value })} data-testid="input-oet-provider-template" /></label>
      <label className="mt-field"><span>Language code (as approved, e.g. en_US)</span><input value={d.language} maxLength={15} onChange={(e) => edit({ language: e.target.value })} data-testid="input-oet-language" /></label>
      <fieldset className="oet-params"><legend>BODY parameter mapping (in order {'{{1}}'}, {'{{2}}'} ...)</legend>
        {params.map((p, i) => <div key={i} className="mt-row"><span className="oet-pnum">{`{{${i + 1}}}`}</span>
          <select aria-label={`Parameter ${i + 1}`} value={p} onChange={(e) => edit({ parameters: params.map((x, j) => (j === i ? e.target.value : x)) })} data-testid={`select-oet-param-${i}`}><option value="">Choose variable</option>{vars.map((v) => <option key={v} value={v}>{v}</option>)}</select>
          <button type="button" aria-label={`Move parameter ${i + 1} up`} disabled={!i} onClick={() => { const n = [...params]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; edit({ parameters: n }); }}>Up</button>
          <button type="button" aria-label={`Remove parameter ${i + 1}`} onClick={() => edit({ parameters: params.filter((_, j) => j !== i) })}>Remove</button></div>)}
        <button type="button" disabled={params.length >= 20} onClick={() => edit({ parameters: [...params, ''] })} data-testid="button-oet-add-param">Add parameter</button></fieldset>
      <label className="mt-field"><span>Reference body text (for preview only; the approved provider template is what is sent)</span><textarea rows={4} value={d.text} onChange={(e) => edit({ text: e.target.value })} data-testid="input-oet-waba-text" /></label></>}
    {missing(d).length > 0 && <p className="mt-note" data-testid="text-oet-missing">Not send-ready yet: {missing(d).join(', ')}. You can still save.</p>}
    <div className="mt-row"><button type="submit" className="admin-button" disabled={!maySave || busy} data-testid="button-oet-save">{busy ? 'Saving...' : 'Save template'}</button><button type="button" className="admin-button admin-button--secondary" disabled={busy} onClick={close}>Close</button></div>
    <Preview t={d} events={events} />
  </fieldset></form>;
}

function Preview({ t, events }) {
  const [sample, setSample] = useState(true);
  const eventName = events.find((e) => e.key === t.eventKey)?.label.split(' · ')[0] || EMAIL_SAMPLE.event_name;
  const previewValues = { ...EMAIL_SAMPLE, event_name: eventName };
  const s = (v) => {
    if (!sample) return v || '';
    if (t.channel !== 'email') return sub(v);
    return (v || '').replace(/\{\{([a-z][a-z0-9_]*)\}\}/g,
      (match, key) => Object.hasOwn(previewValues, key) ? previewValues[key] : match);
  };
  const content = t.channel === 'email' ? orderEmailContent(t.html, t.text, t.eventKey) : t;
  const doc = useMemo(() => (t.channel === 'email' ? buildEmailPreview(content.html,
    sample ? previewValues : null, t.eventKey) : ''),
  [t.channel, content.html, t.eventKey, eventName, sample]);
  return <section className="mt-prev" aria-label="Offline preview">
    <div className="mt-prev__bar"><div className="admin-tabs" role="group" aria-label="Preview mode"><button type="button" aria-pressed={!sample} className={!sample ? 'is-on' : ''} onClick={() => setSample(false)}>Tokens</button><button type="button" aria-pressed={sample} className={sample ? 'is-on' : ''} onClick={() => setSample(true)}>Fictional sample</button></div></div>
    <p className="mt-note">Offline, inert preview. Links and remote content are disabled; sample values are fictional. Email delivery adds a shared EVEXIA frame to body fragments and labels untouched default order facts; saved source is not rewritten.</p>
    {t.channel === 'email' && <><p><strong>Subject:</strong> {s(t.subject)}</p>{t.html ? <iframe title="Email HTML preview" className="oet-frame" sandbox="" srcDoc={doc} /> : null}{t.text && <pre className="oet-pre">{s(content.text)}</pre>}</>}
    {t.channel === 'sms' && <><p className="mt-note">DLT ID: {t.dltId || 'not set'}</p><pre className="oet-pre">{s(t.text)}</pre></>}
    {t.channel === 'waba' && <><p className="mt-note">Template {t.providerTemplate || 'not set'} · {t.language || 'no language'}</p>
      <ol className="oet-plist">{(t.parameters || []).map((p, i) => <li key={i}>{`{{${i + 1}}}`} = {p ? (sample ? SAMPLE[p] ?? p : `{{${p}}}`) : 'unmapped'}</li>)}</ol>
      {t.text && <pre className="oet-pre">{s(t.text)}</pre>}</>}
  </section>;
}

function DeliveryAttempts() {
  const [page, setPage] = useState({ offset: 0, items: null, hasMore: false }), [loading, setLoading] = useState(false), [error, setError] = useState('');
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = async (offset) => {
    setLoading(true); setError('');
    try {
      const d = await orderNotificationRequest(`/admin/order-notification-deliveries?offset=${offset}&limit=25`);
      if (!Array.isArray(d?.items)) throw new Error('Delivery attempts returned an invalid response.');
      if (alive.current) setPage({ offset, items: d.items.slice(0, 25), hasMore: d.hasMore === true });
    } catch (e) { if (alive.current) setError(e.message); }
    finally { if (alive.current) setLoading(false); }
  };
  useEffect(() => { void load(0); }, []);
  const word = (s) => ({ pending: 'Pending', leased: 'Pending', sending: 'Pending handoff', accepted: 'Provider accepted (delivery not confirmed)', failed: 'Failed', blocked: 'Blocked (not sent)', unknown: 'Outcome unknown' })[s] || 'Outcome unknown';
  const when = (v) => { const x = new Date(v); return Number.isNaN(x.getTime()) ? '' : x.toLocaleString(); };
  return <section className="oet-deliv" aria-labelledby="oet-deliv-h">
    <div className="mt-head"><h3 id="oet-deliv-h">Channel attempts</h3><button type="button" className="admin-button admin-button--secondary" disabled={loading} onClick={() => load(page.offset)} data-testid="button-oet-deliveries-reload">Refresh</button></div>
    <p className="mt-note">"Provider accepted" means the provider took the request; it does not confirm the recipient received it. Recipient details and message bodies are not shown.</p>
    {error && <div role="alert" className="admin-feedback admin-feedback--error">{error} <button type="button" onClick={() => load(page.offset)}>Retry</button></div>}
    {loading && !page.items && <div className="oet-skel" aria-busy="true"><span /><span /></div>}
    {page.items && !page.items.length && <p className="admin-empty">No channel attempts recorded yet.</p>}
    {page.items?.length > 0 && <div className="oet-matrix-wrap"><table className="oet-matrix" data-testid="table-oet-deliveries"><thead><tr><th scope="col">Reference</th><th scope="col">Event</th><th scope="col">Recipient</th><th scope="col">Channel</th><th scope="col">Status</th><th scope="col">Category</th><th scope="col">Created</th><th scope="col">Updated</th></tr></thead>
      <tbody>{page.items.map((r) => <tr key={r.id}><td>{r.number}</td><td>{r.eventLabel}</td><td>{r.recipient}</td><td>{CH_LABEL[r.channel] || r.channel}</td><td>{word(r.status)}</td><td>{r.category ? CATEGORY[r.category] || r.category : '-'}</td><td>{when(r.createdAt)}</td><td>{when(r.updatedAt)}</td></tr>)}</tbody></table></div>}
    <div className="mt-row"><button type="button" disabled={loading || page.offset === 0} onClick={() => load(Math.max(0, page.offset - 25))}>Newer</button><button type="button" disabled={loading || !page.hasMore} onClick={() => load(page.offset + 25)}>Older</button></div>
  </section>;
}
