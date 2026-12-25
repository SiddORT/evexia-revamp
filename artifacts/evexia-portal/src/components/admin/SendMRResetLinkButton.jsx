import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Send } from 'lucide-react';
import Dialog from './Dialog.jsx';
import { sendMRResetPasswordLink } from '../../services/serverMRs.js';
import { reportingIdentityGuard } from '../../auth/adminSession.js';
import { inlineRowAction } from './RowActions.jsx';

export default function SendMRResetLinkButton({ record, disabled = false, className = 'admin-icon-button', compact = false, renderAction }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null), [error, setError] = useState('');
  const gate = useRef(false), alive = useRef(true);
  const triggerRef = useRef(null);
  const savedBinding = `mr:${record.id}:${record.version}:${record.email}:${record.status}`;
  const latestBinding = useRef(savedBinding);
  latestBinding.current = savedBinding;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    setOpen(false); setResult(null); setError('');
  }, [record.id, record.version, record.email, record.status]);
  const reason = record.status !== 'active'
    ? 'Activate this saved MR account before sending a reset password link.'
    : !record.email ? 'Save a recipient email address first.' : '';
  async function send() {
    if (gate.current || reason || result || error) return;
    const guard = reportingIdentityGuard();
    const requestedBinding = savedBinding;
    gate.current = true; setBusy(true);
    try {
      const response = await sendMRResetPasswordLink(record);
      guard();
      if (alive.current && latestBinding.current === requestedBinding) {
        setResult(response);
      }
    } catch (cause) {
      try { guard(); } catch { return; }
      if (alive.current && latestBinding.current === requestedBinding) {
        setError((cause.message || 'Reset password link request failed.') + ' Check Communication Logs before opening a new reset password link request.');
      }
    } finally { gate.current = false; if (alive.current) setBusy(false); }
  }
  const action = {
    key: 'reset-link', ref: triggerRef, className, disabled: disabled || busy, icon: Send,
    label: `Send reset password link to ${record.name}`,
    menuLabel: 'Send reset link',
    title: 'Send reset password link',
    inlineText: compact && 'Send reset link',
    testId: `button-send-reset-link-mr-${record.id}`,
    onSelect: (event) => {
      triggerRef.current = event.currentTarget;
      setOpen(true); setResult(null); setError('');
    },
  };
  return <>
    {renderAction ? renderAction(action) : inlineRowAction(action)}
    {open && createPortal(<Dialog className="admin-invitation-dialog" title="Send reset password link?" eyebrow="MR Master"
      description={`Send a single-use, 15-minute reset password link to ${record.name} (${record.email || 'no saved email address'}) for the MR portal? Existing sessions remain active until the MR completes the password reset.`}
      returnFocusRef={triggerRef} onClose={() => { if (!gate.current) setOpen(false); }}
      footer={<><button type="button" className="admin-button admin-button--secondary" disabled={busy}
        onClick={() => setOpen(false)}>{result || error || reason ? 'Close' : 'Cancel'}</button>
        {!result && !error && <button type="button" className="admin-button"
          disabled={busy || Boolean(reason)}
          onClick={send} data-testid="button-confirm-mr-reset-link">
          {busy ? 'Sending…' : 'Send reset password link'}</button>}</>}>
      {reason && <p role="alert" data-testid="status-mr-reset-link-reason">{reason}</p>}
      {error && <p role="alert" data-testid="status-mr-reset-link-error">{error}</p>}
      {result && <p role={result.status === 'failed' ? 'alert' : 'status'} data-testid="status-mr-reset-link-result">{result.message}</p>}
    </Dialog>, triggerRef.current?.closest('.admin-shell') || document.body)}
  </>;
}
