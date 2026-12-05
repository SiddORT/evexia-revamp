import { useEffect, useRef, useState } from 'react';
import { ImageIcon, Maximize2, X } from 'lucide-react';
import { enterModal, isTopModal } from '../components/modalLayers.js';
import './storyTemplates.css';

const LOGO = `${import.meta.env.BASE_URL}images/evexia-logo.png`;
const PH = {
  doctor: '[Doctor name]',
  email: '[Doctor email]',
  website: '[Doctor website]',
  patient: '[Patient name]',
  feedback: '[Patient feedback text — added by the Doctor with the patient\u2019s consent]',
  tagline: 'Every journey deserves to be heard.',
};

export const STORY_TEMPLATES = [
  { id: 'clinical', name: 'Clinical split', note: 'Side-by-side frames with a structured detail column.' },
  { id: 'editorial', name: 'Soft editorial', note: 'Quote-led testimonial with gentle, airy framing.' },
  { id: 'feature', name: 'Bold branded feature', note: 'High-contrast EVEXIA banner for a headline story.' },
];

function Frame({ label }) {
  return <div className="sty-frame" role="img" aria-label={`${label} image placeholder`}>
    <ImageIcon size={22} aria-hidden="true" /><span>{label}</span><small>Image placeholder</small>
  </div>;
}
function Logo() { return <img className="sty-logo" src={LOGO} alt="EVEXIA Life Sciences logo" width="631" height="328" />; }
function Contact() {
  return <dl className="sty-contact">
    <div><dt>Doctor</dt><dd>{PH.doctor}</dd></div>
    <div><dt>Email</dt><dd>{PH.email}</dd></div>
    <div><dt>Website</dt><dd>{PH.website}</dd></div>
  </dl>;
}

export function StoryTemplate({ id }) {
  if (id === 'clinical') return <article className="sty sty--clinical" aria-label="Clinical split template">
    <header className="sty-bar"><Logo /><span className="sty-kicker">Patient story</span></header>
    <div className="sty-clinical__body">
      <div className="sty-pair"><Frame label="Before" /><Frame label="After" /></div>
      <div className="sty-clinical__side">
        <p className="sty-patient"><span>Patient</span>{PH.patient}</p>
        <p className="sty-feedback">{PH.feedback}</p>
        <Contact />
      </div>
    </div>
    <footer className="sty-tag">{PH.tagline}</footer>
  </article>;
  if (id === 'editorial') return <article className="sty sty--editorial" aria-label="Soft editorial testimonial template">
    <Logo />
    <p className="sty-tagline">{PH.tagline}</p>
    <blockquote className="sty-quote"><p>{PH.feedback}</p><cite>{PH.patient}</cite></blockquote>
    <div className="sty-pair"><Frame label="Before" /><Frame label="After" /></div>
    <Contact />
  </article>;
  return <article className="sty sty--feature" aria-label="Bold branded feature template">
    <div className="sty-feature__band">
      <div className="sty-feature__logo"><Logo /></div>
      <p className="sty-feature__headline">{PH.tagline}</p>
      <p className="sty-patient sty-patient--light"><span>Featuring</span>{PH.patient}</p>
    </div>
    <div className="sty-feature__body">
      <div className="sty-pair"><Frame label="Before" /><Frame label="After" /></div>
      <p className="sty-feedback">{PH.feedback}</p>
      <Contact />
    </div>
  </article>;
}

function Preview({ template, onClose }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const node = ref.current;
    const leave = enterModal(node);
    node.querySelector('button')?.focus();
    const key = (e) => {
      if (!isTopModal(node)) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeRef.current(); return; }
      if (e.key !== 'Tab') return;
      const items = [...node.querySelectorAll('button:not(:disabled), [tabindex="0"]')];
      const first = items[0]; const last = items.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (!node.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); leave(); };
  }, []);
  return <div className="sty-modal" onPointerDown={(e) => { if (e.target === e.currentTarget && isTopModal(ref.current)) onClose(); }}>
    <div ref={ref} className="sty-modal__panel" role="dialog" aria-modal="true" aria-labelledby="sty-modal-title" data-testid="dialog-story-preview">
      <div className="sty-modal__head">
        <div><h2 id="sty-modal-title">{template.name}</h2><p>Template preview. Bracketed text and frames are placeholders only.</p></div>
        <button type="button" className="sty-icon-btn" onClick={onClose} aria-label="Close preview" data-testid="button-close-story-preview"><X size={18} aria-hidden="true" /></button>
      </div>
      <div className="sty-modal__body" tabIndex={0} role="region" aria-label="Enlarged template"><StoryTemplate id={template.id} /></div>
    </div>
  </div>;
}

export default function StoryTemplates({ authorized }) {
  const [open, setOpen] = useState(null);
  const returnTo = useRef(null);
  useEffect(() => { if (!authorized) setOpen(null); }, [authorized]);
  function close() {
    setOpen(null);
    const el = returnTo.current;
    requestAnimationFrame(() => el?.focus());
  }
  return <div className="sty-gallery">
    <ul className="sty-grid" aria-label="Success story templates">
      {STORY_TEMPLATES.map((t) => <li key={t.id} className="sty-card" data-testid={`card-story-${t.id}`}>
        <div className="sty-thumb" aria-hidden="true" inert><div className="sty-thumb__scale"><StoryTemplate id={t.id} /></div></div>
        <div className="sty-card__meta">
          <div><h3>{t.name}</h3><p>{t.note}</p></div>
          <button type="button" className="admin-button admin-button--secondary" onClick={(e) => { returnTo.current = e.currentTarget; setOpen(t); }}
            aria-label={`Preview ${t.name} template`} data-testid={`button-preview-story-${t.id}`}>
            <Maximize2 size={15} aria-hidden="true" /> Preview</button>
        </div>
      </li>)}
    </ul>
    {open && authorized && <Preview template={open} onClose={close} />}
  </div>;
}
