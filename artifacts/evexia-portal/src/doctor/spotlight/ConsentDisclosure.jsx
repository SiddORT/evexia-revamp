import { useEffect, useMemo, useState } from 'react';
import { StoryTemplate } from '../StoryTemplates.jsx';
import { storyTemplate } from '../storyCatalogue.js';
import { ConsentBadge } from './consentUi.jsx';
import { usePhotoUrls } from './RecordPanel.jsx';
import { errorText, getPresentation, getTestimonial } from './spotlightApi.js';

/** Review the actual immutable presentation, never a guessed legacy design. */
export default function ConsentDisclosure({ id, locked, refresh, onReady }) {
  const [record, setRecord] = useState(null);
  const [presentation, setPresentation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [reviewed, setReviewed] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true); setError(''); setReviewed(false); setPresentation(null); setRecord(null);
    (async () => {
      try {
        const current = await getTestimonial(id, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setRecord(current);
        if (current.consentAvailable !== true) throw new Error('Consent is not active. Nothing was sent.');
        try {
          const saved = await getPresentation(id, ctrl.signal);
          if (ctrl.signal.aborted) return;
          if (!storyTemplate(saved.templateId)) throw new Error('The saved disclosure uses an unsupported design and cannot be reviewed. Nothing was sent.');
          setPresentation(saved);
        } catch (e) {
          if (ctrl.signal.aborted) return;
          // Only a confirmed absent presentation is a missing design. Other
          // conflicts (including unsupported disclosures) remain read failures.
          if (!(e?.status === 409 && e?.code === 'spotlight_template' && !current.templateId)) throw e;
        }
      } catch (e) {
        if (!ctrl.signal.aborted) setError(errorText(e, 'The saved disclosure could not be loaded. Nothing was sent.'));
      } finally { if (!ctrl.signal.aborted) setLoading(false); }
    })();
    return () => ctrl.abort();
  }, [id, attempt, refresh]);

  const template = storyTemplate(presentation?.templateId);
  const imageRefs = useMemo(() => presentation?.photos || [], [presentation]);
  const photos = usePhotoUrls(id, imageRefs, attempt);
  const photosReady = photos.every((p) => p.url);
  const readyHash = !loading && !error && photosReady && reviewed ? presentation?.disclosureHash || null : null;
  useEffect(() => { onReady(id, readyHash); }, [id, readyHash, onReady]);

  if (loading) return <p className="spot-help" role="status">Loading the saved testimonial and disclosure…</p>;
  return <div className="spc-disclosure">
    {error && <p className="spot-notice is-warn" role="alert">{error}</p>}
    {!error && record && <>
      <ConsentBadge id={`review-${id}`} status={record.consentStatus} info={record.consentInfo} />
      {!presentation && <p className="spot-notice is-warn" role="status">This testimonial has no saved design and cannot be sent for consent. Close this dialog, open the saved testimonial&apos;s Design action (Design &amp; PDF when available), choose and save a template there, then reopen Get consent. No design is selected or saved here.</p>}
      {presentation && template && <>
        <p className="spot-help"><strong>{template.name}</strong> · {photos.length} photo{photos.length === 1 ? '' : 's'} included.
          {!template.photos && (record.beforeImageId || record.afterImageId) ? ' This text-only design excludes the saved photos; review that exclusion before sending.' : ''}</p>
        <div className="spc-stage"><StoryTemplate id={presentation.templateId} data={{
          doctorName: presentation.doctorName, patientName: presentation.patientName,
          text: presentation.text, photos, approved: presentation.approved === true,
        }} watermark={!presentation.approved} /></div>
        <p className="spot-help">{presentation.wording}</p>
        {!photosReady && <p className="spot-notice is-warn" role="status">Every included photo must load before review can be confirmed. If a photo stays unavailable, reload the saved design.</p>}
        <label className="spc-review-check"><input type="checkbox" checked={reviewed} disabled={locked || !photosReady}
          onChange={(e) => setReviewed(e.target.checked)} /> I reviewed this content, design and included or excluded photos. This is not patient approval.</label>
      </>}
    </>}
    <button type="button" className="admin-button admin-button--secondary" disabled={locked}
      onClick={() => { setReviewed(false); setAttempt((n) => n + 1); }}>Reload saved design</button>
  </div>;
}
