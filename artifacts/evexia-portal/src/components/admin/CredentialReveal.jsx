import { useEffect, useId, useRef, useState } from 'react';
import { Copy, Eye, EyeOff } from 'lucide-react';
import Dialog from './Dialog.jsx';
import { getSession, subscribeSession } from '../../auth/adminSession.js';
import '../../mr.css';

function CredentialRow({ credential }) {
  const { userId, password } = credential;
  const passwordId = useId();
  const [hidden, setHidden] = useState(true);
  const [feedback, setFeedback] = useState('');
  const copySequence = useRef(0);
  useEffect(() => () => { copySequence.current++; }, []);

  async function copyPassword() {
    const sequence = ++copySequence.current;
    setFeedback('');
    try {
      await navigator.clipboard.writeText(password);
      if (sequence === copySequence.current) setFeedback('Password copied to clipboard.');
    } catch {
      if (sequence === copySequence.current) setFeedback('Copy was blocked. Reveal the password, select its text and copy manually.');
    }
  }

  const revealLabel = `${hidden ? 'Reveal' : 'Hide'} password for ${userId}`;
  const copyLabel = `Copy password for ${userId}`;
  return <li>
    <strong>{userId}</strong>
    <div className="mr-credentials__password">
      <code id={passwordId} data-testid={`text-credential-${userId}`}>{hidden ? '••••••••••••' : password}</code>
      <button type="button" className="mr-credentials__icon" onClick={() => setHidden((value) => !value)}
        aria-label={revealLabel} title={revealLabel} aria-pressed={!hidden} aria-controls={passwordId}
        data-testid={`button-toggle-credential-${userId}`}>
        {hidden ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
      </button>
      <button type="button" className="mr-credentials__icon" onClick={copyPassword}
        aria-label={copyLabel} title={copyLabel} data-testid={`button-copy-credential-${userId}`}>
        <Copy size={16} aria-hidden="true" />
      </button>
    </div>
    <span className="mr-credentials__feedback" role="status" aria-atomic="true">{feedback}</span>
  </li>;
}

// One-time secrets live only in props/state of this mounted dialog. They are
// dropped on close, unmount, logout or identity change. Never stored or downloaded.
export default function CredentialReveal({ credentials, title = 'Copy these credentials now', onClose }) {
  const [acknowledged, setAcknowledged] = useState(false);
  useEffect(() => {
    const owner = getSession().user?.id;
    return subscribeSession(() => { const s = getSession(); if (s.user?.id !== owner || s.status === 'anonymous') onClose(); });
  }, [onClose]);
  return <Dialog title={title} eyebrow="Shown once" description="These passwords are not stored in a retrievable form and cannot be shown again. If one is lost, use Reset password on that MR." onClose={() => { if (acknowledged) onClose(); }}
    footer={<>
      <label className="remember"><input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} data-testid="checkbox-credentials-saved" /> I have copied these credentials</label>
      <button type="button" className="admin-button" disabled={!acknowledged} onClick={onClose} data-testid="button-close-credentials">Close and discard</button>
    </>}>
    <div className="mr-credentials" data-testid="panel-mr-credentials">
      <ul className="mr-credentials__list">
        {credentials.map((credential) => <CredentialRow key={credential.userId} credential={credential} />)}
      </ul>
    </div>
  </Dialog>;
}
