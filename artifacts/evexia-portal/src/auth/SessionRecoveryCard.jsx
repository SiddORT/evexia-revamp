import { useEffect, useId, useRef } from 'react';
import BrandMark from '../components/BrandMark.jsx';
import './sessionRecovery.css';

export default function SessionRecoveryCard({ title, message, children }) {
  const titleId = useId();
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return (
    <section className="session-recovery-card" aria-labelledby={titleId}>
      <BrandMark />
      <p className="session-recovery-card__eyebrow">Workspace access</p>
      <h1 id={titleId} ref={heading} tabIndex={-1}>{title}</h1>
      {message && <p className="session-recovery-card__intro">{message}</p>}
      {children}
    </section>
  );
}
