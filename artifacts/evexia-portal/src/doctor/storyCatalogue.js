// One shared catalogue for Settings previews, live testimonial previews and the
// browser PDF. IDs are the server contract (templateId); never rename them.
export const STORY_TAGLINE = 'Every journey deserves to be heard.';

export const STORY_TEMPLATES = Object.freeze([
  { id: 'clinical', name: 'Clinical split', note: 'Side-by-side frames with a structured detail column.', photos: true },
  { id: 'editorial', name: 'Soft editorial', note: 'Quote-led testimonial with gentle, airy framing.', photos: true },
  { id: 'feature', name: 'Bold branded feature', note: 'High-contrast EVEXIA banner for a headline story.', photos: true },
  { id: 'letter', name: 'Letterhead note', note: 'Set as quiet correspondence on an EVEXIA letterhead. Text only.', photos: false },
  { id: 'quote', name: 'Pull quote', note: 'One oversized quotation with a single accent rule. Text only.', photos: false },
  { id: 'minimal', name: 'Hairline minimal', note: 'Generous margins, hairline rules and nothing extra. Text only.', photos: false },
].map(Object.freeze));

export const storyTemplate = (id) => STORY_TEMPLATES.find((t) => t.id === id) || null;

/** PDF palette per design. Mirrors storyTemplates.css; the PDF never reads the DOM. */
export const STORY_PDF_STYLE = Object.freeze({
  clinical: { page: '#ffffff', ink: '#1f2a37', soft: '#5b6676', accent: '#1d6f8a', band: null, rule: '#dfe4ea', quote: 17, align: 'left' },
  editorial: { page: '#fbf4ef', ink: '#1f2a37', soft: '#6b3f55', accent: '#b48599', band: null, rule: '#e6d6de', quote: 18, align: 'center', italic: true },
  feature: { page: '#ffffff', ink: '#1f2a37', soft: '#5b6676', accent: '#14506a', band: '#14506a', rule: '#e0a43a', quote: 17, align: 'left' },
  letter: { page: '#fdfbf6', ink: '#2b2a26', soft: '#7a6f5c', accent: '#8a5a2b', band: null, rule: '#d9cdb8', quote: 16, align: 'left' },
  quote: { page: '#f4f1ea', ink: '#18222c', soft: '#56606b', accent: '#c2502e', band: null, rule: '#c2502e', quote: 24, align: 'left' },
  minimal: { page: '#f7f8f6', ink: '#20262b', soft: '#6a7279', accent: '#3d6b5a', band: null, rule: '#c9cfcc', quote: 16, align: 'left' },
});
