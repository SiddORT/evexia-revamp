import { STORY_TEMPLATES } from '../storyCatalogue.js';
import { StoryTemplate } from '../StoryTemplates.jsx';
import StoryMiniature from '../StoryMiniature.jsx';

/** Radio gallery of the actual Settings templates, with mini live thumbnails. */
export default function TemplatePicker({ value, onChange, data, dataForTemplate, disabled = false, allowNone = false, name = 'spot-template' }) {
  return <div className="spt-pick" role="radiogroup" aria-label="Settings template">
    {allowNone && <label className={`spt-opt spt-opt--none${!value ? ' is-on' : ''}`}>
      <input type="radio" name={name} checked={!value} disabled={disabled} onChange={() => onChange(null)} data-testid="radio-template-none" />
      <span className="spt-opt__none">Choose later</span>
      <span className="spt-opt__name">No template yet</span>
    </label>}
    {STORY_TEMPLATES.map((t) => {
      const content = dataForTemplate ? dataForTemplate(t.id) : data;
      return <label key={t.id} className={`spt-opt${value === t.id ? ' is-on' : ''}`}>
      <input type="radio" name={name} value={t.id} checked={value === t.id} disabled={disabled} onChange={() => onChange(t.id)} data-testid={`radio-template-${t.id}`} />
      <div className="spt-opt__thumb" aria-hidden="true" inert><StoryMiniature>
        <StoryTemplate id={t.id} data={content ? { ...content, photos: t.photos ? content.photos : [] } : null} />
      </StoryMiniature></div>
      <span className="spt-opt__name">{t.name}{!t.photos && <small>Text only</small>}</span>
    </label>; })}
  </div>;
}
