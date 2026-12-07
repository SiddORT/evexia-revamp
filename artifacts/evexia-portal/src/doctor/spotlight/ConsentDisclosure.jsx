import { useEffect, useMemo, useState } from 'react';
import { StoryTemplate } from '../StoryTemplates.jsx';
import { storyTemplate } from '../storyCatalogue.js';
import TemplatePicker from './TemplatePicker.jsx';
import { getSession } from '../../auth/adminSession.js';
import { ConsentBadge } from './consentUi.jsx';
import { usePhotoUrls } from './RecordPanel.jsx';
import { choosePresentation, errorText, getPresentation, getTestimonial } from './spotlightApi.js';

/** Review the actual immutable presentation, never a guessed legacy design. */
export default function ConsentDisclosure({ id, locked, refresh, onReady, onSaved, onBusy }) {
  const [record, setRecord] = useState(null);
  const [presentation, setPresentation] = useState(null);
  const [choice, setChoice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [reviewed, setReviewed] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true); setError(''); setReviewed(false); setPresentation(null);
    (async () => {
      try {
        const current = await getTestimonial(id, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setRecord(current); setChoice(null);
        if (current.consentAvailable !== true) throw new Error('Consent is not active. Nothing was sent.');
        if (current.templateId) {
          const saved = await getPresentation(id, ctrl.signal);
          if (ctrl.signal.aborted) return;
          setPresentation(saved); setChoice(saved.templateId);
        }
      } catch (e) {
        if (!ctrl.signal.aborted) setError(errorText(e, 'The saved disclosure could not be loaded. Nothing was sent.'));
      } finally { if (!ctrl.signal.aborted) setLoading(false); }
    })();
    return () => ctrl.abort();
  }, [id, attempt, refresh]);

  const template = storyTemplate(choice);
  const imageRefs = useMemo(() => presentation?.photos || (!template?.photos ? [] :
    [['before', record?.beforeImageId], ['after', record?.afterImageId]]
      .filter(([, imageId]) => imageId).map(([slot, imageId]) => ({ slot, id: imageId }))),
  [presentation, template, record]);
  const photos = usePhotoUrls(id, imageRefs, attempt);
  const photosReady = photos.every((p) => p.url);
  const readyHash = !loading && !saving && !error && photosReady && reviewed ? presentation?.disclosureHash || null : null;
  useEffect(() => { onReady(id, readyHash); }, [id, readyHash, onReady]);

  async function save() {
    if (saving || locked || !choice || !photosReady || !reviewed) return;
    setSaving(true); onBusy(id, true); setError('');
    try {
      const saved = await choosePresentation(id, choice, record.version, record.disclosureHash);
      setPresentation(saved); setReviewed(false); onSaved();
    } catch (e) {
      setError(errorText(e, 'Saving the design was not confirmed. Reload the saved design before continuing; do not assume it was saved.'));
    } finally { setSaving(false); onBusy(id, false); }
  }

  if (loading) return <p className="spot-help" role="status">Loading the saved testimonial and disclosure…</p>;
  return <div className="spc-disclosure">
    {error && <p className="spot-notice is-warn" role="alert">{error}</p>}
    {!error && record && <>
      <ConsentBadge id={`review-${id}`} status={record.consentStatus} info={record.consentInfo} />
      {!presentation && <>
        <p className="spot-help">This legacy entry has no saved design. Choose and review a template explicitly, then save it here. No PDF is needed and nothing is emailed by saving.</p>
        <TemplatePicker value={choice} onChange={(value) => { setChoice(value); setReviewed(false); }}
          disabled={locked || saving} name={`consent-template-${id}`}
          data={{ patientName: record.patient?.name, text: record.text, photos: [] }} />
      </>}
      {template && <>
        <p className="spot-help"><strong>{template.name}</strong> · {photos.length} photo{photos.length === 1 ? '' : 's'} included.
          {!template.photos && (record.beforeImageId || record.afterImageId) ? ' This text-only design excludes the saved photos; review that exclusion before saving or sending.' : ''}</p>
        <div className="spc-stage"><StoryTemplate id={choice} data={{
          doctorName: presentation?.doctorName || getSession().user?.display_name || '', patientName: presentation?.patientName || record.patient?.name || '',
          text: presentation?.text ?? record.text, photos, approved: presentation?.approved === true,
        }} watermark={!presentation?.approved} /></div>
        {presentation && <p className="spot-help">{presentation.wording}</p>}
        {!photosReady && <p className="spot-notice is-warn" role="status">Every included photo must load before review can be confirmed. If a photo stays unavailable, reload the saved design.</p>}
        <label className="spc-review-check"><input type="checkbox" checked={reviewed} disabled={locked || saving || !photosReady}
          onChange={(e) => setReviewed(e.target.checked)} /> I reviewed this content, design and included or excluded photos. This is not patient approval.</label>
        {!presentation && <button type="button" className="admin-button admin-button--secondary" onClick={save}
          disabled={locked || saving || !reviewed || !photosReady}>{saving ? 'Saving design…' : 'Save reviewed design'}</button>}
      </>}
    </>}
    <button type="button" className="admin-button admin-button--secondary" disabled={locked || saving}
      onClick={() => { setReviewed(false); setAttempt((n) => n + 1); }}>Reload saved design</button>
  </div>;
}
