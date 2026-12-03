import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mail } from 'lucide-react';
import Dialog from './Dialog.jsx';
import { inviteAccount } from '../../services/emailDelivery.js';
import { reportingIdentityGuard } from '../../auth/adminSession.js';
import { inlineRowAction } from './RowActions.jsx';
import { businessTextError } from '../../services/masterValidation.js';

export default function InviteAccountButton({ kind, record, disabled = false, className = 'admin-icon-button', renderAction }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null), [error, setError] = useState('');
  const [review, setReview] = useState(null), [releaseReason, setReleaseReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const gate = useRef(false), alive = useRef(true);
  const triggerRef = useRef(null);
  const savedBinding = `${kind}:${record.id}:${record.version}:${record.email}`;
  const latestBinding = useRef(savedBinding);
  latestBinding.current = savedBinding;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // Never carry consent across a changed saved Doctor or recipient.
  useEffect(() => {
    setOpen(false); setReview(null); setConfirmed(false); setReleaseReason('');
  }, [record.id, record.version, record.email, kind]);
  const reason = record.status !== 'active' ? 'Activate this saved account before inviting.'
    : !record.email ? 'Save a recipient email address first.'
    : kind === 'staff' && (!record.workspace_login_enabled || !record.custom_role_id)
      ? 'Use Access to choose a custom role and enable workspace login first. An invitation cannot grant access.' : '';
  async function send(releasing = false) {
    if (gate.current || reason || result || error) return;
    if (review && (!releasing || !confirmed || releaseReason.trim().length < 10)) return;
    if (releasing && businessTextError(releaseReason)) { document.getElementById('invite-release-reason')?.focus(); return; }
    const guard = reportingIdentityGuard();
    const requestedBinding = savedBinding;
    gate.current = true; setBusy(true);
    try {
      const response = await inviteAccount(kind, record, releasing
        ? { token: review.confirmation_token, reason: releaseReason.trim() } : undefined);
      guard();
      if (alive.current && latestBinding.current === requestedBinding) {
        if (response.status === 'release_required') {
          setReview(response); setConfirmed(false); setReleaseReason('');
        } else { setResult(response); setReview(null); }
      }
    } catch (cause) {
      try { guard(); } catch { return; }
      if (alive.current && latestBinding.current === requestedBinding) {
        setReview(null);
        setError(cause.message + ' Check Email Logs before opening a new invitation request.');
      }
    } finally { gate.current = false; if (alive.current) setBusy(false); }
  }
  const action = {
    key: 'invite', ref: triggerRef, className, disabled: disabled || busy, icon: Mail,
    label: `Invite ${record.name} to ${kind === 'doctor' ? 'Doctor portal' : 'portal'} by email`,
    title: 'Invite to portal', testId: `button-invite-${kind}-${record.id}`,
    onSelect: (event) => {
      triggerRef.current = event.currentTarget;
      setOpen(true); setResult(null); setError(''); setReview(null); setConfirmed(false); setReleaseReason('');
    },
  };
  return <>
    {renderAction ? renderAction(action) : inlineRowAction(action)}
    {/* Stay inside the themed shell, but outside table/fieldset layout and inheritance. */}
    {open && createPortal(<Dialog className="admin-invitation-dialog" title={review ? 'Release deleted Staff email and invite?' : 'Send email invitation?'} eyebrow={kind === 'doctor' ? 'Doctor Master' : kind === 'mr' ? 'MR Master' : 'Staff Management'}
      description={`Send a one-use, 15-minute set-password link to ${record.name} (${record.email || 'no saved email address'}) for the ${kind === 'doctor' ? 'Doctor' : kind === 'mr' ? 'MR' : 'Admin'} portal? No password is emailed. ${kind === 'doctor' ? 'This explicitly creates a Doctor-only login if needed. Verification, assignments, directory status and business permissions are unchanged. Live clinical, ordering and financial services remain unavailable.' : 'Existing credentials keep working until the link is accepted; roles and access are unchanged.'}`}
      returnFocusRef={triggerRef} onClose={() => { if (!gate.current) { setOpen(false); setReview(null); } }}
      footer={<><button type="button" className="admin-button admin-button--secondary" disabled={busy}
        onClick={() => { setOpen(false); setReview(null); }}>{result || error || reason ? 'Close' : 'Cancel'}</button>
        {!result && !error && <button type="button" className="admin-button"
          disabled={busy || Boolean(reason) || (Boolean(review) && (!confirmed || releaseReason.trim().length < 10))}
          onClick={() => send(Boolean(review))} data-testid="button-confirm-invitation">
          {busy ? 'Sending…' : review ? 'Release email and send invitation' : 'Send invitation'}</button>}</>}>
      {reason && <p role="alert">{reason}</p>}
      {error && <p role="alert">{error}</p>}
      {result && <p role={result.status === 'failed' ? 'alert' : 'status'}>{result.message}</p>}
      {review && !error && <div>
        <p role="status">{review.message}</p>
        <p>Former Staff employee code: <strong>{review.former_staff_code}</strong>. This releases only
          <strong> {record.email}</strong> for saved Doctor <strong>{record.name}</strong>.
          The deleted Staff account stays disabled. Its account ID, employee code, contact history,
          assignments and activity are retained. A separate Doctor-only account will be created;
          no Staff identity or permissions will be reused. Email failure will not undo a committed release.</p>
        <label>Reason for releasing this email
          <textarea id="invite-release-reason" aria-invalid={Boolean(businessTextError(releaseReason))} aria-describedby={businessTextError(releaseReason) ? 'invite-release-reason-error' : undefined} value={releaseReason} disabled={busy} minLength={10} maxLength={500}
            onChange={(event) => setReleaseReason(event.target.value)} /></label>
        {businessTextError(releaseReason) && <p id="invite-release-reason-error" role="alert">{businessTextError(releaseReason)}</p>}
        <label><input type="checkbox" checked={confirmed} disabled={busy}
          onChange={(event) => setConfirmed(event.target.checked)} />
          I confirm this exact deleted Staff email may be released for this saved Doctor and an invitation sent.</label>
        <p>This review expires after five minutes. Closing or reopening does not confirm release.</p>
      </div>}
      <p>Sending again is explicit, not automatic. A failed email does not undo a saved directory record. No inbox-delivery confirmation is available.</p>
    </Dialog>, triggerRef.current.closest('.admin-shell') || document.body)}
  </>;
}
