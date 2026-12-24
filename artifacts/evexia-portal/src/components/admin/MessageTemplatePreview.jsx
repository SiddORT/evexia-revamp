import { useMemo, useState } from 'react';
import { SUPPORTED_TOKENS, SAMPLE_VALUES, inspectTokens, substituteTokens, buildEmailPreview } from '../../services/messageTemplatePreview.js';
import './messageTemplates.css';
import { emailVariables } from '../../services/emailTemplates.js';

const tok = (t) => `{{${t}}}`;
export default function MessageTemplatePreview({ channel, content, eventKey = null, idPrefix = 'mtp', reader = false }) {
  const [mode, setMode] = useState('tokens');
  const [view, setView] = useState('email');
  const [values, setValues] = useState({ ...SAMPLE_VALUES,
    portal_name: eventKey === 'doctor_invitation' ? 'Doctor portal (fictional)' : eventKey === 'mr_invitation' ? 'MR portal (fictional)' : 'Admin workspace (fictional)',
    login_id: eventKey === 'doctor_invitation' ? 'doctor@example.invalid' : eventKey === 'mr_invitation' ? 'mr.fictional' : 'staff.fictional',
    recipient_name: eventKey === 'doctor_invitation' ? 'Fictional Doctor' : eventKey === 'mr_invitation' ? 'Fictional MR Member' : 'Fictional Staff Member' });
  const email = channel === 'email';
  const variables = emailVariables(eventKey);
  const c = content || {};
  const fields = email ? [['subject', c.subject], ['html', c.html], ['text', c.text]] : [['body', c.body]];
  const report = useMemo(() => {
    const all = { tokens: new Set(), unknown: new Set(), malformed: 0 };
    fields.forEach(([, v]) => {
      const r = inspectTokens(v || '', email ? variables : SUPPORTED_TOKENS);
      (r.tokens || []).forEach((t) => all.tokens.add(t));
      (r.unknown || []).forEach((t) => all.unknown.add(t));
      all.malformed += Array.isArray(r.malformed) ? r.malformed.length : (r.malformed ? Number(r.malformed) || 1 : 0);
    });
    return all;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.subject, c.html, c.text, c.body, email, eventKey]);
  const vals = mode === 'sample' ? values : null;
  const sub = (v) => (vals ? substituteTokens(v || '', vals, false, email ? variables : SUPPORTED_TOKENS) : (v || ''));
  const srcDoc = useMemo(() => (email ? buildEmailPreview(c.html || '', vals, eventKey) : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [email, c.html, mode, values, eventKey]);
  const smsText = !email ? sub(c.body) : '';
  const blocked = email && /<(script|iframe|object|embed|link|form)\b|\son\w+\s*=|<img[^>]+src\s*=\s*["']?(https?:)?\/\//i.test(c.html || '');
  const warnings = <>
      {report.unknown.size > 0 && <p className="mt-warn" data-testid={`${idPrefix}-warn-unknown`}>Unknown tokens: {[...report.unknown].map(tok).join(', ')}. They are not replaced.</p>}
      {email && [...report.tokens].some((t) => !variables.includes(t)) && <p className="mt-warn">Unavailable for email delivery: {[...report.tokens].filter((t) => !variables.includes(t)).map(tok).join(', ')}. Remove these variables before saving.</p>}
      {report.malformed > 0 && <p className="mt-warn" data-testid={`${idPrefix}-warn-malformed`}>Malformed token syntax found ({report.malformed}). Use the form {tok('name')}.</p>}
      {blocked && <p className="mt-warn" data-testid={`${idPrefix}-warn-blocked`}>Safety: scripts, frames, forms, event handlers and external resources are blocked. Only the bundled offline EVEXIA logo is allowed; links are inert.</p>}
  </>;
  const modeSwitch = (
      <div className={reader ? 'mt-reader__data' : 'admin-tabs'} role="group" aria-label="Preview mode">
        <button type="button" aria-pressed={mode === 'tokens'} className={mode === 'tokens' ? 'is-on' : ''} onClick={() => setMode('tokens')} data-testid={`${idPrefix}-mode-tokens`}>Tokens</button>
        <button type="button" aria-pressed={mode === 'sample'} className={mode === 'sample' ? 'is-on' : ''} onClick={() => setMode('sample')} data-testid={`${idPrefix}-mode-sample`}>Sample data</button>
      </div>
  );
  const sampleValues = mode === 'sample' && <fieldset className="mt-prev__vals"><legend>Sample values (fictional)</legend>
      {(email ? variables : SUPPORTED_TOKENS).map((t) => <label key={t} className="mt-field"><span>{tok(t)}</span>
        <input value={values[t] ?? ''} maxLength={200} onChange={(e) => setValues((v) => ({ ...v, [t]: e.target.value }))} data-testid={`${idPrefix}-sample-${t}`} /></label>)}
    </fieldset>;
  const frame = c.html ? <iframe title="Rendered HTML email preview" sandbox="" referrerPolicy="no-referrer" srcDoc={srcDoc} className="mt-prev__frame" data-testid={`${idPrefix}-frame`} /> : <p><em>No HTML</em></p>;
  if (reader) {
    const source = view === 'html';
    return <section className="mt-reader" aria-label="Preview" data-testid={`${idPrefix}-preview`}>
      <div className="mt-reader__bar">
        <div className="mt-reader__views" role="group" aria-label="View">
          {[['email', 'Email'], ['text', 'Plain text'], ['html', 'HTML']].map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} data-testid={`${idPrefix}-view-${id}`}>{label}</button>)}
        </div>
        {!source && modeSwitch}
      </div>
      {!source && sampleValues}
      <div aria-live="polite" className="mt-prev__warns">
        {warnings}
        {report.tokens.size > 0 && <p className="mt-reader__tokens">Tokens used: {[...report.tokens].map((t) => <code key={t}>{tok(t)}</code>)}</p>}
      </div>
      <div className="mt-reader__surface">
        {!source && <p className="mt-reader__subject"><span>Subject</span><strong data-testid={`${idPrefix}-subject`}>{sub(c.subject) || <em>Empty</em>}</strong></p>}
        {view === 'email' && <div className="mt-reader__stage">{frame}</div>}
        {view === 'text' && <pre className="mt-reader__text" tabIndex={0} aria-label="Plain text" data-testid={`${idPrefix}-text`}>{sub(c.text) || '(empty)'}</pre>}
        {source && <textarea className="mt-reader__source" aria-label="HTML source (read-only)" readOnly spellCheck={false} value={c.html || ''} data-testid="text-template-source" />}
      </div>
      <p className="mt-reader__disclaimer">Approximate preview: inboxes may differ. External resources are blocked, links are inert and nothing is sent.</p>
    </section>;
  }
  return <section className="mt-prev" aria-label="Preview" data-testid={`${idPrefix}-preview`}>
    <div className="mt-prev__bar">
      {modeSwitch}
    </div>
    {sampleValues}
    <div aria-live="polite" className="mt-prev__warns">
      {warnings}
      {report.tokens.size > 0 && <p className="mt-note">Tokens used: {[...report.tokens].map(tok).join(', ')}</p>}
    </div>
    {email ? <>
      <div className="mt-prev__box"><h4>Subject</h4><p data-testid={`${idPrefix}-subject`}>{sub(c.subject) || <em>Empty</em>}</p></div>
      <div className="mt-prev__box"><h4>Rendered HTML</h4>
        {frame}</div>
      <div className="mt-prev__box"><h4>Plain text</h4><pre data-testid={`${idPrefix}-text`}>{sub(c.text) || '(empty)'}</pre></div>
    </> : <div className="mt-prev__box"><h4>SMS</h4>
      <pre className="mt-prev__sms" data-testid={`${idPrefix}-sms`}>{smsText || '(empty)'}</pre>
      <p className="mt-note" data-testid={`${idPrefix}-provider`}>Provider/DLT template ID: {c.providerTemplateId ? c.providerTemplateId : 'Unassigned / unregistered'}</p>
      <p className="mt-note" data-testid={`${idPrefix}-length`}>{smsText.length} characters{mode === 'tokens' ? ' (with tokens)' : ''}. Segment count depends on carrier and encoding.</p></div>}
    <p className="mt-note">Preview is approximate. There is no guarantee of email-client compatibility; real inboxes and handsets render differently. Only the bundled offline EVEXIA logo is allowed; other images, styles, fonts and resources are blocked and links are inert. Nothing is sent from this browser.</p>
  </section>;
}
