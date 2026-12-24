import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ImageIcon, Maximize2, X } from 'lucide-react';
import { enterModal, isTopModal } from '../components/modalLayers.js';
import { STORY_TEMPLATES, STORY_TAGLINE } from './storyCatalogue.js';
import StoryMiniature from './StoryMiniature.jsx';
import './storyTemplates.css';

const LOGO = `${import.meta.env.BASE_URL}images/evexia-logo.png`;
const PH = {
  doctor: '[Doctor name]',
  email: '[Doctor email]',
  phone: '[Doctor contact number]',
  website: '[Doctor website]',
  patient: '[Patient name]',
  feedback: '[Patient feedback text \u2014 added by the Doctor with the patient\u2019s consent]',
};

export { STORY_TEMPLATES };

function Frame({ label }) {
  return <div className="sty-frame" role="img" aria-label={`${label} image placeholder`}>
    <ImageIcon size={22} aria-hidden="true" /><span>{label}</span><small>Image placeholder</small>
  </div>;
}
function Photo({ photo }) {
  const label = photo.slot === 'before' ? 'Before' : 'After';
  return <figure className="sty-photo">
    {photo.url ? <img src={photo.url} alt={`${label} photo included in this testimonial`} />
      : <div className="sty-photo__wait" role="status" aria-label={`Loading ${label.toLowerCase()} photo`} />}
    <figcaption>{label}</figcaption>
  </figure>;
}
// Placeholder mode shows both frames; populated mode shows only disclosed photos
// and omits the pair entirely when there are none.
function Pair({ data }) {
  if (!data) return <div className="sty-pair"><Frame label="Before" /><Frame label="After" /></div>;
  const photos = ['before', 'after'].flatMap((slot) => (data.photos || []).filter((p) => p.slot === slot));
  if (!photos.length) return null;
  return <div className={`sty-pair${photos.length === 1 ? ' sty-pair--one' : ''}`}>{photos.map((p) => <Photo key={p.id || p.slot} photo={p} />)}</div>;
}
function Logo() { return <img className="sty-logo" src={LOGO} alt="EVEXIA Life Sciences logo" width="631" height="328" />; }
function Contact({ data }) {
  // Preserve the exact old contact block for historical approved output and
  // summary illustrations. Only new disclosures carry all four fields.
  if (!data || data.layoutVersion === 'spotlight-layout-v2') return <dl className="sty-contact sty-contact--complete">
    {[['Doctor', 'doctorName', PH.doctor], ['Email', 'doctorEmail', PH.email],
      ['Contact', 'doctorPhone', PH.phone], ['Website', 'doctorWebsite', PH.website]].map(([label, key, sample]) =>
      <div key={key}><dt>{label}</dt><dd>{data ? data[key] || 'Not provided' : sample}</dd></div>)}
  </dl>;
  if (!data.doctorName) return null;
  return <dl className="sty-contact"><div><dt>Doctor</dt><dd>{data.doctorName}</dd></div></dl>;
}
function Watermark() {
  return <div className="sty-watermark" aria-hidden="true"><span>Private preview</span><span>Not approved for marketing</span></div>;
}

/** data: null for placeholders, or { doctorName, patientName, text, photos:[{id,slot,url}] }. */
export function StoryTemplate({ id, data = null, watermark = false }) {
  const contacts = !data || data.layoutVersion === 'spotlight-layout-v2';
  const doctor = data ? data.doctorName : PH.doctor;
  const patient = data ? data.patientName : PH.patient;
  const feedback = data ? data.text : PH.feedback;
  const mark = watermark ? <Watermark /> : null;
  const label = (name) => `${name} template${!data ? '' : data.approved === true ? ', patient approved' : watermark ? ', private preview not approved for marketing' : ', testimonial review'}`;
  if (id === 'clinical') return <article className="sty sty--clinical" aria-label={label('Clinical split')}>
    {mark}
    <header className="sty-bar"><Logo /><span className="sty-kicker">Patient story</span></header>
    <div className={`sty-clinical__body${data && !data.photos?.length ? ' is-text' : ''}`}>
      <Pair data={data} />
      <div className="sty-clinical__side">
        <p className="sty-patient"><span>Patient</span>{patient}</p>
        <p className="sty-feedback">{feedback}</p>
        <Contact data={data} />
      </div>
    </div>
    <footer className="sty-tag">{STORY_TAGLINE}</footer>
  </article>;
  if (id === 'editorial') return <article className="sty sty--editorial" aria-label={label('Soft editorial testimonial')}>
    {mark}
    <Logo />
    <p className="sty-tagline">{STORY_TAGLINE}</p>
    <blockquote className="sty-quote"><p>{feedback}</p><cite>{patient}</cite></blockquote>
    <Pair data={data} />
    <Contact data={data} />
  </article>;
  if (id === 'feature') return <article className="sty sty--feature" aria-label={label('Bold branded feature')}>
    {mark}
    <div className="sty-feature__band">
      <div className="sty-feature__logo"><Logo /></div>
      <p className="sty-feature__headline">{STORY_TAGLINE}</p>
      <p className="sty-patient sty-patient--light"><span>Featuring</span>{patient}</p>
    </div>
    <div className="sty-feature__body">
      <Pair data={data} />
      <p className="sty-feedback">{feedback}</p>
      <Contact data={data} />
    </div>
  </article>;
  if (id === 'letter') return <article className="sty sty--letter" aria-label={label('Letterhead note')}>
    {mark}
    <header className="sty-letter__head"><Logo /><span>Patient correspondence</span></header>
    <div className="sty-letter__body">
      <p className="sty-letter__lede">In {patient}{'\u2019'}s own words</p>
      <p className="sty-letter__text">{feedback}</p>
      <p className="sty-letter__sign"><span aria-hidden="true">{'\u2014'}</span> {patient}</p>
    </div>
    {contacts && <Contact data={data} />}
    <footer className="sty-letter__foot">{doctor && <span>Shared with {doctor}</span>}<span>{STORY_TAGLINE}</span></footer>
  </article>;
  if (id === 'quote') return <article className="sty sty--pull" aria-label={label('Pull quote')}>
    {mark}
    <span className="sty-pull__mark" aria-hidden="true">{'\u201C'}</span>
    <p className="sty-pull__text">{feedback}</p>
    <div className="sty-pull__by"><span className="sty-pull__rule" aria-hidden="true" />
      <p><strong>{patient}</strong>{doctor && <small>Patient of {doctor}</small>}</p></div>
    {contacts && <Contact data={data} />}
    <Logo />
  </article>;
  return <article className="sty sty--minimal" aria-label={label('Hairline minimal')}>
    {mark}
    <header className="sty-min__head"><Logo /><span>Testimonial</span></header>
    <p className="sty-min__text">{feedback}</p>
    <dl className="sty-min__meta"><div><dt>Patient</dt><dd>{patient}</dd></div>{doctor && <div><dt>Doctor</dt><dd>{doctor}</dd></div>}</dl>
    {contacts && <Contact data={data} />}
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
  // Render at the workspace root: the settings card would otherwise confine this fixed overlay.
  return createPortal(<div className="sty-modal" onPointerDown={(e) => { if (e.target === e.currentTarget && isTopModal(ref.current)) onClose(); }}>
    <div ref={ref} className="sty-modal__panel" role="dialog" aria-modal="true" aria-labelledby="sty-modal-title" data-testid="dialog-story-preview">
      <div className="sty-modal__head">
        <div><h2 id="sty-modal-title">{template.name}</h2><p>Template preview. Bracketed text and frames are placeholders only.</p></div>
        <button type="button" className="sty-icon-btn" onClick={onClose} aria-label="Close preview" data-testid="button-close-story-preview"><X size={18} aria-hidden="true" /></button>
      </div>
      <div className="sty-modal__body" tabIndex={0} role="region" aria-label="Enlarged template"><StoryTemplate id={template.id} /></div>
    </div>
  </div>,
  document.querySelector('.drw') || document.body);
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
        <div className="sty-thumb"><StoryMiniature><StoryTemplate id={t.id} /></StoryMiniature></div>
        <div className="sty-card__meta">
          <div><h3>{t.name}</h3><p>{t.note}</p>{!t.photos && <span className="sty-badge">Text only</span>}</div>
          <button type="button" className="admin-button admin-button--secondary" onClick={(e) => { returnTo.current = e.currentTarget; setOpen(t); }}
            aria-label={`Preview ${t.name} template`} data-testid={`button-preview-story-${t.id}`}>
            <Maximize2 size={15} aria-hidden="true" /> Preview</button>
        </div>
      </li>)}
    </ul>
    {open && authorized && <Preview template={open} onClose={close} />}
  </div>;
}
