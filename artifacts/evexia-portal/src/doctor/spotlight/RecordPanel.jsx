import { useEffect, useMemo, useRef, useState } from 'react';
import { FileDown, History, LayoutTemplate, RotateCcw, Save } from 'lucide-react';
import useDoctorContacts from './useDoctorContacts.js';
import DoctorContactsStatus from './DoctorContactsStatus.jsx';
import { useAdminPreferences } from '../../components/admin/adminPreferences.js';
import { StoryTemplate } from '../StoryTemplates.jsx';
import { storyTemplate } from '../storyCatalogue.js';
import SpotDialog from './SpotDialog.jsx';
import TemplatePicker from './TemplatePicker.jsx';
import SavedImage from './SavedImage.jsx';
import { ConsentBadge, DELIVERY_TEXT, KIND_TEXT, consentLabel, when, zoneLabel } from './consentUi.jsx';
import { downloadStoryPdf } from './storyPdf.js';
import { choosePresentation, consentHistory, errorText, getPresentation, getTestimonial, savedImage } from './spotlightApi.js';

/** Authorized photo object URLs for a preview; revoked on change/unmount. */
export function usePhotoUrls(testimonialId, photos, retryKey = 0) {
  const key = (photos || []).map((p) => `${p.slot}:${p.id}`).join('|');
  const [urls, setUrls] = useState({});
  useEffect(() => {
    if (!key) { setUrls({}); return undefined; }
    const ctrl = new AbortController();
    const made = [];
    setUrls({});
    (photos || []).forEach((p) => {
      savedImage(testimonialId, p.id, ctrl.signal).then(async (blob) => {
        if (ctrl.signal.aborted) return;
        const url = URL.createObjectURL(blob); made.push(url);
        const image = new Image();
        try { image.src = url; await image.decode(); }
        finally { image.src = ''; }
        if (!ctrl.signal.aborted) setUrls((u) => ({ ...u, [p.id]: url }));
      }).catch(() => {});
    });
    return () => { ctrl.abort(); made.forEach((u) => URL.revokeObjectURL(u)); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testimonialId, key, retryKey]);
  return useMemo(() => (photos || []).map((p) => ({ ...p, url: urls[p.id] || '' })), [photos, urls]);
}

export function PdfButton({ id, label = 'Download PDF', className = 'admin-button admin-button--secondary', onDone, available = true, iconOnly = false }) {
  const [state, setState] = useState({ busy: false, msg: '', error: false });
  const ctrl = useRef(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  async function run() {
    if (!available) return;
    ctrl.current?.abort(); ctrl.current = new AbortController();
    setState({ busy: true, msg: 'Preparing PDF from the saved disclosure…', error: false });
    try {
      const r = await downloadStoryPdf(id, ctrl.current.signal);
      setState({ busy: false, error: false, msg: r.approved ? `Patient-approved PDF handed to browser (${r.pages} page${r.pages === 1 ? '' : 's'}). Initiation recorded, file save not confirmed.`
        : `Private preview PDF handed to browser (${r.pages} page${r.pages === 1 ? '' : 's'}). Not approved for marketing. Initiation recorded, file save not confirmed.` });
      onDone?.();
    } catch (e) {
      if (ctrl.current?.signal.aborted) return;
      setState({ busy: false, error: true, msg: errorText(e, 'The PDF could not be generated. Nothing was downloaded.') });
    }
  }
  const btnClass = iconOnly ? `${className} spot-icon-btn` : className;
  return <span className="spc-pdf">
    <button
      type="button"
      className={btnClass}
      onClick={run}
      disabled={!available || state.busy}
      title={iconOnly ? (state.busy ? 'Preparing…' : label) : undefined}
      aria-label={iconOnly ? (state.busy ? 'Preparing PDF…' : label) : undefined}
      data-testid={`button-pdf-${id}`}
    >
      <FileDown size={16} aria-hidden="true" />
      {!iconOnly && (state.busy ? 'Preparing…' : label)}
    </button>
    {!available && !iconOnly && <small className="spot-help">PDF download recording is not active; no download count has been assumed.</small>}
    {state.msg && <small role={state.error ? 'alert' : 'status'} className={state.error ? 'spot-err' : 'spot-help'}>{state.msg}</small>}
  </span>;
}

function HistoryList({ id }) {
  const prefs = useAdminPreferences();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setData(null); setError('');
    consentHistory(id, ctrl.signal).then((d) => { if (!ctrl.signal.aborted) setData(d.items); })
      .catch((e) => { if (!ctrl.signal.aborted) setError(errorText(e, 'Consent history could not be loaded.')); });
    return () => ctrl.abort();
  }, [id, attempt]);
  if (error) return <div className="spot-empty is-error" role="alert"><p>{error}</p>
    <button type="button" className="admin-button admin-button--secondary" onClick={() => setAttempt((n) => n + 1)}><RotateCcw size={15} aria-hidden="true" /> Retry</button></div>;
  if (!data) return <div className="spc-hist"><div className="spc-skel spot-shimmer" /><div className="spc-skel spot-shimmer" /></div>;
  if (!data.length) return <p className="spot-help" data-testid="empty-history">No presentation or consent events yet.</p>;
  return <>
    <p className="spot-help">Times shown in {zoneLabel(prefs)}. Email statuses describe SMTP handoff, never confirmed inbox delivery. Decisions are responses through the emailed link; respondent legal identity is not verified.</p>
    <ol className="spc-hist" data-testid="list-history">{data.map((h, i) => <li key={`${h.at}-${i}`} className={`spc-hist__item spc-hist__item--${h.kind}`}>
      <span className="spc-hist__dot" aria-hidden="true" />
      <div><strong>{KIND_TEXT[h.kind] || h.kind}{h.deliveryStatus ? `: ${DELIVERY_TEXT[h.deliveryStatus] || h.deliveryStatus}` : ''}</strong>
        <time dateTime={h.at}>{when(h.at, prefs)}</time>
        <p>{h.detail}</p>
        {h.requestId && <small className="spot-code">Request {h.requestId.slice(0, 8)}</small>}</div>
    </li>)}</ol>
  </>;
}

/** Saved testimonial: choose presentation, preview, PDF and consent history. */
export default function RecordPanel({ record, initialTab = 'design', onClose, onChanged }) {
  // Do not mount consent effects when that persistence is explicitly unavailable
  // (or when an older caller has not supplied a confirmed capability).
  if (record.consentAvailable !== true) return <SpotDialog wide title={record.patient?.name || 'Testimonial'} onClose={onClose}
    testId="dialog-record" description="Saved testimonial, private to you.">
    <p className="spot-notice" role="status">{record.consentInfo || 'Consent availability has not been confirmed. Designs, PDFs, requests and history are unavailable.'}</p>
    <blockquote className="spot-quote">{record.text}</blockquote>
    <p className="spot-help">{record.patient?.code} · {record.category?.name} · {record.dosage} · {record.date} · {record.outcome} · Rating {record.rating}/5</p>
    {record.comments && <p className="spot-comments">{record.comments}</p>}
    <div className="spot-pair"><SavedImage testimonialId={record.id} imageId={record.beforeImageId} label="Before" />
      <SavedImage testimonialId={record.id} imageId={record.afterImageId} label="After" /></div>
  </SpotDialog>;
  return <AvailableRecordPanel record={record} initialTab={initialTab} onClose={onClose} onChanged={onChanged} />;
}

function AvailableRecordPanel({ record: suppliedRecord, initialTab, onClose, onChanged }) {
  const contacts = useDoctorContacts();
  const [adoptContacts, setAdoptContacts] = useState(false);
  const [record, setRecord] = useState(suppliedRecord);
  const [tab, setTab] = useState(initialTab);
  const [pres, setPres] = useState(undefined); // undefined loading, null none chosen
  const [presError, setPresError] = useState('');
  const [choice, setChoice] = useState(record.templateId || null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    setPres(undefined); setPresError(''); setAdoptContacts(false);
    (async () => {
      try {
        const latest = await getTestimonial(suppliedRecord.id, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setRecord(latest);
        if (latest.consentAvailable !== true) { setPres(null); return; }
        try {
          const d = await getPresentation(latest.id, ctrl.signal);
          if (!ctrl.signal.aborted) { setPres(d); setChoice(d.templateId); }
        } catch (e) {
          if (ctrl.signal.aborted) return;
          if (e?.status === 409 && e?.code === 'spotlight_template' && !latest.templateId) { setPres(null); setChoice(null); }
          else throw e;
        }
      } catch (e) {
        if (!ctrl.signal.aborted) { setPres(null); setPresError(errorText(e, 'The current saved record could not be loaded.')); }
      }
    })();
    return () => ctrl.abort();
  }, [suppliedRecord.id, attempt]);

  const tpl = storyTemplate(choice);
  const savedSame = pres && pres.templateId === choice && !adoptContacts;
  // Before saving, photos come from the saved testimonial images; after saving, from the disclosure.
  const candidatePhotos = useMemo(() => {
    if (savedSame) return pres.photos;
    return [['before', record.beforeImageId], ['after', record.afterImageId]].filter(([, v]) => v).map(([slot, id]) => ({ id, slot }));
  }, [tpl, savedSame, pres, record.beforeImageId, record.afterImageId]);
  const photos = usePhotoUrls(record.id, candidatePhotos);
  const galleryPhotos = usePhotoUrls(record.id, [['before', record.beforeImageId], ['after', record.afterImageId]]
    .filter(([, id]) => id).map(([slot, id]) => ({ slot, id })));
  const preview = {
    ...(savedSame ? pres : contacts.data),
    ...(!savedSame ? { layoutVersion: 'spotlight-layout-v2' } : {}),
    patientName: savedSame ? pres.patientName : record.patient?.name || 'Patient',
    text: savedSame ? pres.text : record.text, photos: tpl?.photos ? photos : [],
    approved: Boolean(savedSame && pres.approved),
  };
  const approvedNow = savedSame && pres.approved;
  const risky = ['Approved', 'Pending'].includes(record.consentStatus) && pres && !savedSame;

  async function save() {
    if (!choice || saving || !contacts.data) return;
    setSaving(true); setNotice('');
    try {
      const d = await choosePresentation(record.id, choice, pres?.version ?? record.version, pres?.disclosureHash ?? record.disclosureHash);
      setPres(d); setAdoptContacts(false); setNotice(d.approved ? 'Presentation unchanged. Existing approval still matches.' : 'Presentation saved. This disclosure has no marketing permission until the patient approves it.');
      setRecord((r) => ({ ...r, templateId: d.templateId, disclosureHash: d.disclosureHash,
        version: d.version, consentStatus: d.approved ? 'Approved' : 'Not requested',
        consentInfo: 'Review the saved consent history before marketing use.' }));
      onChanged?.();
    } catch (e) { setNotice(errorText(e, 'The presentation could not be saved.')); }
    finally { setSaving(false); }
  }

  return <SpotDialog wide title={record.patient?.name || 'Testimonial'} busy={saving} onClose={onClose} testId="dialog-record"
    description="Private to you. Choosing a template never grants marketing permission.">
    <div className="spc-panel">
      <div className="spc-panel__top">
        <ConsentBadge id={record.id} status={record.consentStatus} info={record.consentInfo} />
        <div className="admin-tabs" role="tablist" aria-label="Record sections">
          <button type="button" role="tab" aria-selected={tab === 'design'} className={tab === 'design' ? 'is-on' : ''} onClick={() => setTab('design')} data-testid="tab-design"><LayoutTemplate size={15} aria-hidden="true" /> {record.editingAvailable ? 'Design & PDF' : 'Design'}</button>
          <button type="button" role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'is-on' : ''} onClick={() => setTab('history')} data-testid="tab-history"><History size={15} aria-hidden="true" /> Consent history</button>
        </div>
      </div>
      {record.consentAvailable !== true ? <p className="spot-notice" role="status">{record.consentInfo}</p>
        : tab === 'history' ? <HistoryList id={record.id} /> : <>
        {presError && <div className="spot-notice is-warn" role="alert">{presError} <button type="button" className="spot-inline-link spc-link" onClick={() => setAttempt((n) => n + 1)}>Retry</button></div>}
        {!record.templateId && pres === null && !presError && <p className="spot-notice" role="status">No template has been chosen for this testimonial. Choose one below; nothing is inferred for older entries.</p>}
        <DoctorContactsStatus contacts={contacts} disabled={saving} />
        {contacts.data && <TemplatePicker value={choice} onChange={setChoice} disabled={saving || pres === undefined || Boolean(presError)}
          data={preview} dataForTemplate={(id) => id === choice ? preview : {
            ...contacts.data, layoutVersion: 'spotlight-layout-v2', patientName: record.patient?.name || '',
            text: record.text, photos: galleryPhotos,
          }} name={`spt-${record.id}`} />}
        {savedSame && <button type="button" className="admin-button admin-button--secondary"
          disabled={saving || !contacts.data || Boolean(presError)} onClick={() => setAdoptContacts(true)}>Preview updated layout and current Doctor contacts</button>}
        {adoptContacts && <p className="spot-notice">This is an unsaved updated design. Saving adopts current Doctor Master contacts. Any changed disclosure needs fresh Patient consent; historical approvals are retained only for their original output.</p>}
        {risky && <p className="spot-notice is-warn" role="alert">Saving a changed design or updated Doctor contacts creates a new disclosure. The current {consentLabel(record.consentStatus).toLowerCase()} state will not carry over; a new explicit request is required.</p>}
        <div className="spc-stage" aria-live="polite">
          {presError ? <p className="spot-help">The current saved design could not be verified. Reload it before previewing or downloading.</p> : pres === undefined ? <div className="spc-stage__skel spot-shimmer" /> : !savedSame && !contacts.data
            ? <p className="spot-help">Current Doctor contacts have not been verified. Your design choice is kept; retry contacts before previewing a new design.</p> : tpl
            ? <StoryTemplate id={choice} data={preview} watermark={!approvedNow} />
            : <p className="spot-help">Choose a template to see the populated preview.</p>}
        </div>
        {notice && <p className="spot-notice" role="status" data-testid="status-presentation">{notice}</p>}
        <div className="spc-actions">
          <button type="button" className="admin-button admin-button--secondary" disabled={saving || pres === undefined} onClick={() => setAttempt((n) => n + 1)}>Reload saved design</button>
          <button type="button" className="admin-button" disabled={!choice || saving || savedSame || !contacts.data || pres === undefined || Boolean(presError)} onClick={save} data-testid="button-save-presentation">
            <Save size={15} aria-hidden="true" /> {saving ? 'Saving…' : savedSame ? 'Design saved' : 'Save design'}</button>
          {savedSame ? record.editingAvailable
            ? <PdfButton id={record.id} label={approvedNow ? 'Download approved PDF' : 'Download private preview PDF'} />
            : <small className="spot-help">PDF downloads, editing and download recording are not active. Consent review does not require a PDF.</small>
            : <small className="spot-help">Save the design first. PDFs are generated only from the saved disclosure.</small>}
        </div>
      </>}
    </div>
  </SpotDialog>;
}
