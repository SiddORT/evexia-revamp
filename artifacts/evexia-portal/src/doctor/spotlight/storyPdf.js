// Private, explicit, browser-generated testimonial PDF.
// Renders the exact server disclosure (names, text, disclosed photos, design)
// onto A4 canvases with bundled, glyph-validated local fonts, then writes
// image pages. Nothing is cached, stored, emailed or published.
import { withStellergoFonts } from '../../services/stellergoFonts.js';
import { buildInvoicePdf } from '../../services/poInvoicePdf.js';
import { releaseDoctorDownload } from '../../services/doctorDownloads.js';
import { reportingIdentityGuard } from '../../auth/adminSession.js';
import { STORY_PDF_STYLE, STORY_TAGLINE, storyTemplate } from '../storyCatalogue.js';
import { getPresentation, savedImage } from './spotlightApi.js';

const W = 794, H = 1123, M = 64, SCALE = 2;
const LOGO = `${import.meta.env.BASE_URL}images/evexia-logo.png`;
const rtl = /[\u0590-\u08ff]/;
const fault = (message) => Object.assign(new Error(message), { renderFault: true });
const graphemes = (value) => Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value), (v) => v.segment);

function decode(blob, signal) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob), image = new Image();
    const cleanup = () => { image.onload = null; image.onerror = null; URL.revokeObjectURL(url); signal?.removeEventListener('abort', abort); };
    const abort = () => { image.src = ''; cleanup(); reject(new Error('PDF preparation was cancelled.')); };
    image.onload = () => { cleanup(); resolve(image); };
    image.onerror = () => { cleanup(); image.src = ''; reject(new Error('A saved image could not be decoded. No PDF was generated.')); };
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    image.src = url;
  });
}

function wrap(ctx, text, width) {
  const out = [];
  for (const paragraph of String(text).split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/u).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width <= width) { line = candidate; continue; }
      if (line) { out.push(line); line = ''; }
      for (const cluster of graphemes(word)) {
        if (ctx.measureText(line + cluster).width > width) {
          if (!line) throw fault('A character in this testimonial cannot fit on the page.');
          out.push(line); line = '';
        }
        line += cluster;
      }
    }
    out.push(line);
  }
  return out;
}

function fitLine(ctx, value, width) {
  if (ctx.measureText(value).width <= width) return value;
  let out = '';
  for (const g of graphemes(value)) { if (ctx.measureText(`${out}${g}\u2026`).width > width) break; out += g; }
  return `${out}\u2026`;
}

function page(family, style) {
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE; canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot render the PDF page.');
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = style.page; ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'top';
  const font = (size, weight = 400, italic = false) => { ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`; };
  const text = (value, x, y, { width = W - 2 * M, color = style.ink, align = 'left' } = {}) => {
    const right = rtl.test(value);
    ctx.fillStyle = color; ctx.direction = right ? 'rtl' : 'ltr';
    const a = align === 'center' ? 'center' : (align === 'right') !== right ? 'right' : 'left';
    ctx.textAlign = a;
    ctx.fillText(value, a === 'center' ? x + width / 2 : a === 'right' ? x + width : x, y);
    ctx.direction = 'ltr'; ctx.textAlign = 'left';
  };
  return { canvas, ctx, font, text };
}

function fit(image, x, y, maxW, maxH) {
  const r = Math.min(maxW / image.naturalWidth, maxH / image.naturalHeight, 1.5);
  const w = image.naturalWidth * r, h = image.naturalHeight * r;
  return { x: x + (maxW - w) / 2, y: y + (maxH - h) / 2, w, h };
}

function watermark(s) {
  const { ctx } = s;
  ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-0.42);
  ctx.fillStyle = 'rgba(160, 40, 40, 0.16)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  s.font(54, 800); ctx.fillText('PRIVATE PREVIEW', 0, -24);
  s.font(20, 700); ctx.fillText('NOT APPROVED FOR MARKETING', 0, 30);
  ctx.restore(); ctx.textBaseline = 'top';
}

function drawLogo(s, logo, x, y, h) {
  if (!logo) return;
  const w = (logo.naturalWidth / logo.naturalHeight) * h;
  s.ctx.drawImage(logo, x, y, w, h);
}

/** Layout from the disclosure only; the PDF never reads the DOM. */
function layout(family, data, logo, photos) {
  const st = STORY_PDF_STYLE[data.templateId];
  const name = storyTemplate(data.templateId)?.name || data.templateId;
  const pages = [];
  const center = st.align === 'center';
  let s, y;
  const bodyX = M, bodyW = W - 2 * M;

  const open = (first) => {
    s = page(family, st); pages.push(s);
    const { ctx } = s;
    if (first && st.band) {
      // Full patient name wraps inside a band sized to it; never clipped.
      s.font(18, 700);
      const nameLines = wrap(ctx, data.patientName, bodyW);
      const bandH = 222 + nameLines.length * 26 + 20;
      ctx.fillStyle = st.band; ctx.fillRect(0, 0, W, bandH);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(M, 40, 190, 92);
      drawLogo(s, logo, M + 12, 48, 76);
      s.font(30, 800); s.text(STORY_TAGLINE, M, 152, { color: '#ffffff' });
      s.font(13, 700); s.text('FEATURING', M, 198, { color: st.rule });
      s.font(18, 700); nameLines.forEach((l, i) => s.text(l, M, 222 + i * 26, { color: '#ffffff' }));
      y = bandH + 40;
    } else if (first) {
      drawLogo(s, logo, center ? (W - 120) / 2 : M, 48, 62);
      s.font(11, 700);
      const kicker = { clinical: 'PATIENT STORY', letter: 'PATIENT CORRESPONDENCE', minimal: 'TESTIMONIAL', quote: '', editorial: '' }[data.templateId] || '';
      if (kicker) s.text(kicker, M, 70, { color: st.soft, align: 'right', width: bodyW });
      ctx.strokeStyle = st.rule; ctx.lineWidth = data.templateId === 'minimal' ? 0.6 : 1.2;
      ctx.beginPath(); ctx.moveTo(M, 132); ctx.lineTo(W - M, 132); ctx.stroke();
      y = 160;
      if (data.templateId === 'editorial') { s.font(16, 400, true); s.text(STORY_TAGLINE, bodyX, y, { color: st.soft, align: 'center' }); y += 44; }
    } else {
      drawLogo(s, logo, M, 36, 34);
      // Running header: honestly shortened with an ellipsis; the full name is on page 1 and in the attribution.
      s.font(11, 600);
      s.text(fitLine(ctx, data.patientName, bodyW - 140 - ctx.measureText(' (continued)').width) + ' (continued)', M + 140, 46, { color: st.soft, width: bodyW - 140 });
      ctx.strokeStyle = st.rule; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(M, 86); ctx.lineTo(W - M, 86); ctx.stroke();
      y = 110;
    }
  };
  const room = (h) => { if (y + h > H - 110) open(false); };

  open(true);
  // Patient identity block (not for feature, which shows it in the band).
  if (data.templateId === 'clinical' || data.templateId === 'minimal') {
    s.font(11, 700); s.text('PATIENT', bodyX, y, { color: st.soft }); y += 18;
    s.font(20, 700); for (const l of wrap(s.ctx, data.patientName, bodyW)) { s.text(l, bodyX, y); y += 28; }
    y += 12;
  } else if (data.templateId === 'letter') {
    s.font(15, 400, true); for (const l of wrap(s.ctx, `In ${data.patientName}\u2019s own words`, bodyW)) { s.text(l, bodyX, y, { color: st.soft }); y += 22; }
    y += 14;
  }

  // Disclosed photos, aspect-preserved, before text.
  if (photos.length) {
    const gap = 18, boxH = 300, boxW = photos.length === 1 ? bodyW : (bodyW - gap) / 2;
    room(boxH + 40);
    photos.forEach((p, i) => {
      const x = bodyX + i * (boxW + gap);
      s.ctx.fillStyle = 'rgba(30, 40, 50, 0.05)'; s.ctx.fillRect(x, y, boxW, boxH);
      const f = fit(p.image, x, y, boxW, boxH);
      s.ctx.drawImage(p.image, f.x, f.y, f.w, f.h);
      s.font(10.5, 800); s.text(p.slot === 'before' ? 'BEFORE' : 'AFTER', x, y + boxH + 8, { color: st.soft, width: boxW });
    });
    y += boxH + 44;
  }

  // Testimonial body.
  const size = st.quote, lead = Math.round(size * 1.55);
  if (data.templateId === 'quote') { s.font(96, 800); s.text('\u201C', bodyX - 6, y - 10, { color: st.accent }); y += 70; }
  s.font(size, data.templateId === 'quote' ? 600 : 400, Boolean(st.italic));
  const lines = wrap(s.ctx, data.text, bodyW);
  for (const l of lines) {
    if (y + lead > H - 110) { open(false); s.font(size, data.templateId === 'quote' ? 600 : 400, Boolean(st.italic)); }
    if (l) s.text(l, bodyX, y, { align: center ? 'center' : 'left' });
    y += lead;
  }
  y += 18;

  // Attribution and Doctor (only saved values, nothing invented).
  room(120);
  s.ctx.strokeStyle = st.accent; s.ctx.lineWidth = data.templateId === 'quote' ? 3 : 1;
  s.ctx.beginPath(); s.ctx.moveTo(center ? W / 2 - 30 : bodyX, y); s.ctx.lineTo(center ? W / 2 + 30 : bodyX + 60, y); s.ctx.stroke();
  y += 16;
  s.font(16, 700);
  for (const l of wrap(s.ctx, `\u2014 ${data.patientName}`, bodyW)) {
    room(24); s.font(16, 700);
    s.text(l, bodyX, y, { align: center ? 'center' : 'left' }); y += 24;
  }
  const contacts = data.layoutVersion === 'spotlight-layout-v2'
    ? [['Doctor', data.doctorName], ['Email', data.doctorEmail], ['Contact number', data.doctorPhone], ['Website', data.doctorWebsite]]
    : [['Doctor', data.doctorName]];
  for (const [label, value] of contacts) {
    s.font(12.5, 500);
    for (const l of wrap(s.ctx, `${label}: ${data.layoutVersion === 'spotlight-layout-v2' ? value || 'Not provided' : value}`, bodyW)) {
      room(20); s.font(12.5, 500);
      s.text(l, bodyX, y, { color: st.soft, align: center ? 'center' : 'left' }); y += 20;
    }
  }

  pages.forEach((p, i) => {
    const { ctx } = p;
    ctx.strokeStyle = st.rule; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(M, H - 70); ctx.lineTo(W - M, H - 70); ctx.stroke();
    p.font(10.5, 500);
    p.text(`${STORY_TAGLINE}  \u00B7  ${name}`, M, H - 56, { color: st.soft, width: bodyW - 90 });
    p.text(`Page ${i + 1} of ${pages.length}`, M, H - 56, { color: st.soft, align: 'right', width: bodyW });
    p.font(9.5, 600);
    p.text(data.approved ? 'Patient-approved disclosure' : 'Private preview \u00B7 not approved for marketing', M, H - 38, { color: data.approved ? st.soft : '#a02828' });
    if (!data.approved) watermark(p);
  });
  return pages.map((p) => {
    try { return p.canvas.toDataURL('image/jpeg', 0.94); }
    finally { p.canvas.width = 0; p.canvas.height = 0; }
  });
}

const inFlight = new Set();

/**
 * Explicit Doctor action. Fetches a fresh disclosure and its authorized photos,
 * renders and releases the PDF. Throws readable errors; never falls back.
 */
export async function downloadStoryPdf(testimonialId, signal) {
  if (inFlight.has(testimonialId)) throw new Error('This PDF is already being prepared.');
  inFlight.add(testimonialId);
  const guard = reportingIdentityGuard();
  const images = [];
  try {
    const data = await getPresentation(testimonialId, signal);
    guard();
    if (!['spotlight-layout-v1', 'spotlight-layout-v2'].includes(data.layoutVersion)) throw fault('This saved layout is not supported.');
    if (!STORY_PDF_STYLE[data.templateId]) throw fault('This template has no supported PDF renderer.');
    const tpl = storyTemplate(data.templateId);
    // Text-only designs (letter/quote/minimal) never draw photos.
    const disclosed = tpl?.photos ? data.photos : [];
    const photos = [];
    for (const slot of ['before', 'after']) {
      const p = disclosed.find((x) => x.slot === slot);
      if (!p) continue;
      const image = await decode(await savedImage(testimonialId, p.id, signal), signal);
      images.push(image); photos.push({ slot, image });
    }
    // The official logo is required; never export a logo-less document.
    let logo;
    try {
      const res = await fetch(LOGO, { credentials: 'same-origin', signal, referrerPolicy: 'no-referrer' });
      if (!res.ok) throw new Error();
      logo = await decode(await res.blob(), signal);
      images.push(logo);
    } catch (cause) {
      if (signal?.aborted) throw cause;
      throw new Error('The official EVEXIA logo could not be loaded. No PDF was generated; your preview is unchanged. Retry.');
    }
    guard();
    const text = ['\u2026 Page of PATIENT BEFORE AFTER TESTIMONIAL FEATURING Doctor continued In own words \u2014 \u201C \u2019 \u00B7',
      STORY_TAGLINE, 'Private preview not approved for marketing Patient-approved disclosure',
      data.layoutVersion === 'spotlight-layout-v2' ? 'Email Contact number Website Not provided' : '',
      data.patientName, data.doctorName, data.doctorEmail || '', data.doctorPhone || '', data.doctorWebsite || '', data.text].join('\n');
    const pages = await withStellergoFonts(text, signal, async (family) => layout(family, data, logo, photos));
    guard();
    const bytes = buildInvoicePdf(pages.map((uri) => ({ width: W * SCALE, height: H * SCALE,
      bytes: Uint8Array.from(atob(uri.split(',')[1]), (v) => v.charCodeAt(0)) })));
    const blob = new Blob([bytes], { type: 'application/pdf' });
    guard();
    // Fresh recheck right before handoff: a changed design or revoked approval
    // must never be released under the earlier disclosure's permission.
    const latest = await getPresentation(testimonialId, signal);
    guard();
    if (latest.version !== data.version || latest.disclosureHash !== data.disclosureHash || latest.approved !== data.approved || latest.templateId !== data.templateId) {
      throw new Error('The saved design or its consent changed while the PDF was prepared. Nothing was downloaded; try again.');
    }
    const stem = data.approved ? 'approved' : 'private-preview';
    await releaseDoctorDownload(blob, `testimonial-${data.templateId}-${stem}-${testimonialId.slice(0, 8)}.pdf`, {
      key: `testimonial/${testimonialId}`, path: `/${testimonialId}/downloads`,
      body: { expectedVersion: data.version, disclosureHash: data.disclosureHash, approved: data.approved },
    }, { guard, signal });
    return { approved: data.approved, pages: pages.length };
  } finally {
    images.forEach((i) => { i.src = ''; });
    inFlight.delete(testimonialId);
  }
}
