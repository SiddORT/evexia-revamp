import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mail } from 'lucide-react';
import Dialog from './Dialog.jsx';
import { inviteAccount } from '../../services/emailDelivery.js';
import { reportingIdentityGuard } from '../../auth/adminSession.js';

export default function InviteAccountButton({ kind, record, disabled = false, className = 'admin-icon-button' }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null), [error, setError] = useState('');
  const gate = useRef(false), alive = useRef(true);
  const triggerRef = useRef(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const reason = record.status !== 'active' ? 'Activate this saved account before inviting.'
    : !record.email ? 'Save a recipient email address first.'
    : kind === 'staff' && (!record.workspace_login_enabled || !record.custom_role_id)
      ? 'Use Access to choose a custom role and enable workspace login first. An invitation cannot grant access.' : '';
  async function send() {
    if (gate.current || reason || result || error) return;
    const guard = reportingIdentityGuard();
    gate.current = true; setBusy(true);
    try {
      const response = await inviteAccount(kind, record);
      guard();
      if (alive.current) setResult(response);
    } catch (cause) {
      try { guard(); } catch { return; }
      if (alive.current) setError(cause.message + ' Check Email Logs before opening a new invitation request.');
    } finally { gate.current = false; if (alive.current) setBusy(false); }
  }
  return <>
    <button type="button" ref={triggerRef} className={className} disabled={disabled}
      aria-label={`Invite ${record.name} to ${kind === 'doctor' ? 'Doctor portal' : 'portal'} by email`} title="Invite to portal"
      data-testid={`button-invite-${kind}-${record.id}`}
      onClick={() => { setOpen(true); setResult(null); setError(''); }}><Mail size={16} aria-hidden="true" /></button>
    {/* Stay inside the themed shell, but outside table/fieldset layout and inheritance. */}
    {open && createPortal(<Dialog className="admin-invitation-dialog" title="Send email invitation?" eyebrow={kind === 'doctor' ? 'Doctor Master' : kind === 'mr' ? 'MR Master' : 'Staff Management'}
      description={`Send a one-use, 15-minute set-password link to ${record.name} (${record.email || 'no saved email address'}) for the ${kind === 'doctor' ? 'Doctor' : kind === 'mr' ? 'MR' : 'Admin'} portal? No password is emailed. ${kind === 'doctor' ? 'This explicitly creates a Doctor-only login if needed. Verification, assignments, directory status and business permissions are unchanged. Live clinical, ordering and financial services remain unavailable.' : 'Existing credentials keep working until the link is accepted; roles and access are unchanged.'}`}
      onClose={() => { if (!gate.current) setOpen(false); }}
      footer={<><button type="button" className="admin-button admin-button--secondary" disabled={busy}
        onClick={() => setOpen(false)}>{result || error || reason ? 'Close' : 'Cancel'}</button>
        {!result && !error && <button type="button" className="admin-button" disabled={busy || Boolean(reason)}
          onClick={send} data-testid="button-confirm-invitation">{busy ? 'Sending…' : 'Send invitation'}</button>}</>}>
      {reason && <p role="alert">{reason}</p>}
      {error && <p role="alert">{error}</p>}
      {result && <p role={result.status === 'failed' ? 'alert' : 'status'}>{result.message}</p>}
      <p>Sending again is explicit, not automatic. A failed email does not undo a saved directory record. No inbox-delivery confirmation is available.</p>
    </Dialog>, triggerRef.current.closest('.admin-shell') || document.body)}
  </>;
}
