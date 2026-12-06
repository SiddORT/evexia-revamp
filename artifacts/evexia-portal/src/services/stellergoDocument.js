import { getPhoto, templateErrors } from './stellergoTemplates.js';
import { withStellergoFonts } from './stellergoFonts.js';
import { reportingIdentityGuard } from '../auth/adminSession.js';
import { buildInvoicePdf } from './poInvoicePdf.js';
import { downloadBlob, prepareDownload } from './downloads.js';

const W = 794, H = 1123, M = 42, SCALE = 2;
const WIDTHS = [32, 147, 147, 147, 95, 70, 72];
const prepared = new WeakMap();
const rtl = /[\u0600-\u08ff]/;
/** Deterministic layout/content failure of this saved version (not transient). */
const fault = (message) => Object.assign(new Error(message), { renderFault: true });
const graphemes = (value) => Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value), (v) => v.segment);
function deepFreeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); Object.freeze(value); }
  return value;
}
function surface(family) {
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE; canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot render the blank report.');
  ctx.scale(SCALE, SCALE); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#111'; ctx.strokeStyle = '#222'; ctx.lineWidth = 0.8;
  const font = (size = 14) => { ctx.font = `${size}px ${family}`; ctx.textBaseline = 'top'; };
  font();
  return { canvas, ctx, font };
}
function wrap(ctx, text, width) {
  const lines = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    const words = paragraph.split(/\s+/u).filter(Boolean);
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width <= width) { line = candidate; continue; }
      if (line) { lines.push(line); line = ''; }
      // Break unusually long tokens only at grapheme boundaries.
      for (const cluster of graphemes(word)) {
        if (ctx.measureText(line + cluster).width > width) {
          if (!line) throw fault('A translation character cannot fit in its report column.');
          lines.push(line); line = '';
        }
        line += cluster;
      }
    }
    lines.push(line);
  }
  return lines;
}
function lines(ctx, values, x, y, width, height = 23) {
  values.forEach((value, index) => {
    const right = rtl.test(value);
    ctx.direction = right ? 'rtl' : 'ltr'; ctx.textAlign = right ? 'right' : 'left';
    ctx.fillText(value, right ? x + width : x, y + index * height);
  });
  ctx.direction = 'ltr'; ctx.textAlign = 'left';
}
function frame(ctx, x, y, width, height) { ctx.strokeRect(x, y, width, height); }
function footer(s, index, count) {
  s.font(11);
  lines(s.ctx, [`EVEXIA · Blank form · Page ${index} of ${count}`], M, H - 35, W - M * 2);
}
function header(s, snapshot) {
  s.font(18);
  const title = wrap(s.ctx, snapshot.heading, W - M * 2);
  lines(s.ctx, title, M, M, W - M * 2, 28);
  s.font(11);
  const y = M + title.length * 28 + 7;
  lines(s.ctx, [`Blank skin-prick test form · Template version ${snapshot.version}`], M, y, W - M * 2);
  return y + 28;
}
function tableHead(s, snapshot, y) {
  s.font(13);
  const labels = ['Sr.', ...snapshot.languages.map((l) => l.name), 'Photograph', 'Wheal (mm)', 'Erythema'];
  const cells = labels.map((label, i) => wrap(s.ctx, label, WIDTHS[i] - 12));
  const height = Math.max(52, ...cells.map((v) => v.length * 22 + 16));
  let x = M;
  cells.forEach((v, i) => {
    frame(s.ctx, x, y, WIDTHS[i], height);
    lines(s.ctx, v, x + 6, y + 8, WIDTHS[i] - 12, 22);
    x += WIDTHS[i];
  });
  return y + height;
}
function photoImage(blob, signal) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob), image = new Image();
    const cleanup = () => { image.onload = null; image.onerror = null; URL.revokeObjectURL(url); signal?.removeEventListener('abort', abort); };
    const abort = () => { image.src = ''; cleanup(); reject(new Error('Report preparation was cancelled.')); };
    image.onload = () => { cleanup(); resolve(image); };
    image.onerror = () => { cleanup(); image.src = ''; reject(new Error('A saved photograph could not be decoded. Retry preparation; no placeholder or PDF was generated.')); };
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    image.src = url;
  });
}
function capture(s) {
  try { return s.canvas.toDataURL('image/jpeg', 0.97); }
  finally { s.canvas.width = 0; s.canvas.height = 0; }
}

/** Prepare once from a saved immutable version. The same page images own all output. */
export async function prepareStellergoDocument(savedTemplate, signal, onProgress) {
  // One operation owns all requests, decoded images and progressive callbacks.
  // Failure cancels siblings; version changes/unmount abort this same scope.
  const operation = new AbortController();
  const cancel = () => operation.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  const images = new Map();
  try {
    return await prepare(savedTemplate, operation.signal, onProgress, images, cancel);
  } finally {
    operation.abort();
    signal?.removeEventListener('abort', cancel);
    images.forEach((image) => { image.src = ''; });
    images.clear();
  }
}
async function prepare(savedTemplate, signal, onProgress, images, cancel) {
  if (!savedTemplate?.version) throw new Error('Save a complete template before previewing or downloading.');
  const errors = templateErrors(savedTemplate);
  if (errors.length) throw new Error(errors.join(' '));
  const guard = reportingIdentityGuard();
  guard(); signal?.throwIfAborted();
  const snapshot = deepFreeze(JSON.parse(JSON.stringify(savedTemplate)));
  const pages = [];
  const photoTotal = new Set(snapshot.items.map((item) => item.photo_id)).size;
  let photoDone = 0, pageTotal = 0;
  const publish = (stage) => {
    guard(); signal.throwIfAborted();
    // A progressive view deliberately is NOT registered in `prepared`.
    onProgress?.(Object.freeze({ stage, photoDone, photoTotal, pageTotal,
      pages: Object.freeze([...pages]), template: snapshot }));
  };
  publish('fonts');
  const text = ['EVEXIA Blank form Page of Blank skin-prick test form Template version Sr. Photograph Wheal (mm) Erythema',
    'Date Name Age Sex Telephone Referred By Histamine Saline Reporting Doctor Signature',
    snapshot.heading, ...snapshot.languages.map((l) => l.name),
    ...snapshot.items.flatMap((item) => snapshot.languages.map((l) => item.texts[l.id]))].join('\n');
  return withStellergoFonts(text, signal, async (family) => {
    publish('layout');
    const measure = surface(family);
    let top;
    try { top = tableHead(measure, snapshot, header(measure, snapshot)); }
    finally { measure.canvas.width = 0; measure.canvas.height = 0; }
    const measuring = surface(family);
    measuring.font(14);
    let groups = [[]], y = top;
    try {
      snapshot.items.forEach((item, index) => {
        const translations = snapshot.languages.map((l, column) => wrap(measuring.ctx, item.texts[l.id], WIDTHS[column + 1] - 16));
        const height = Math.max(80, ...translations.map((v) => v.length * 24 + 20));
        if (height > H - 65 - top) throw fault(`Row ${index + 1} is too tall for an A4 page. Shorten its translations or heading; no row was clipped.`);
        if (y + height > H - 65) { groups.push([]); y = top; }
        groups.at(-1).push({ item, index, translations, height }); y += height;
      });
    } finally { measuring.canvas.width = 0; measuring.canvas.height = 0; }
    if (groups.length > 70) throw fault('This template needs more than 70 table pages. Shorten the text or split it into named templates.');
    pageTotal = groups.length + 1;
    const cover = surface(family);
    const start = Math.max(220, header(cover, snapshot) + 50);
    const fields = ['Date', 'Name', 'Age', 'Sex', 'Telephone', 'Referred By', 'Histamine', 'Saline', 'Reporting Doctor', 'Signature'];
    if (start + fields.length * 65 > H - 70) {
      cover.canvas.width = 0; cover.canvas.height = 0;
      throw fault('The printed heading is too tall for the blank patient-details cover. Shorten the heading.');
    }
    frame(cover.ctx, M, start - 20, W - M * 2, fields.length * 65 + 30);
    cover.font(16);
    fields.forEach((label, index) => {
      const at = start + index * 65;
      lines(cover.ctx, [label], M + 18, at, 165);
      cover.ctx.beginPath(); cover.ctx.moveTo(M + 190, at + 25); cover.ctx.lineTo(W - M - 18, at + 25); cover.ctx.stroke();
    });
    footer(cover, 1, groups.length + 1); pages.push(capture(cover));
    publish('photos');
    // Yield so the cover is paintable before any photograph finishes.
    await new Promise((resolve) => setTimeout(resolve, 0));
    let totalPhotoBytes = 0;
    const remaining = new Map();
    snapshot.items.forEach(({ photo_id }) => remaining.set(photo_id, (remaining.get(photo_id) || 0) + 1));
    for (const [pageIndex, group] of groups.entries()) {
      guard(); signal?.throwIfAborted();
      const needed = [...new Map(group.map(({ item }) => [item.photo_id, item])).values()]
        .filter((item) => !images.has(item.photo_id));
      let cursor = 0;
      let photoFailure;
      // Only this page's photos are prefetched; at most four fetch/decode
      // round trips are live, never a 198-request burst. Reused photos survive
      // only until their last saved row, without a cross-operation cache.
      const workers = Array.from({ length: Math.min(4, needed.length) }, async () => {
        try {
          while (cursor < needed.length && !photoFailure) {
            guard(); signal.throwIfAborted();
            const item = needed[cursor++];
            const blob = await getPhoto(snapshot.id, item.photo_id, signal, snapshot.version);
            guard(); signal.throwIfAborted();
            totalPhotoBytes += blob.size * remaining.get(item.photo_id);
            if (totalPhotoBytes > 80 * 1024 * 1024) throw fault('Saved photographs exceed the 80 MiB report preparation limit. Use smaller images or split the template.');
            const image = await photoImage(blob, signal);
            images.set(item.photo_id, image);
            guard(); signal.throwIfAborted();
            photoDone++;
            publish('photos');
          }
        } catch (error) {
          photoFailure ||= error;
          cancel();
          throw error;
        }
      });
      // Promise.all rejects promptly; the outer scope aborts siblings, then
      // drains them before decoded-image/font cleanup can finish.
      try { await Promise.all(workers); }
      catch (error) {
        await Promise.allSettled(workers);
        throw photoFailure || error;
      }
      guard(); signal.throwIfAborted();
      const s = surface(family);
      try {
        let rowY = tableHead(s, snapshot, header(s, snapshot));
        for (const { item, index, translations, height } of group) {
          guard(); signal?.throwIfAborted();
          const image = images.get(item.photo_id);
          guard();
          s.font(14);
          let x = M;
          WIDTHS.forEach((width, column) => {
            frame(s.ctx, x, rowY, width, height);
            if (column === 0) lines(s.ctx, [String(index + 1)], x + 7, rowY + 12, width - 14);
            if (column >= 1 && column <= 3) lines(s.ctx, translations[column - 1], x + 8, rowY + 10, width - 16, 24);
            if (column === 4) {
              const factor = Math.min((width - 12) / image.naturalWidth, (Math.min(height, 105) - 12) / image.naturalHeight);
              const iw = image.naturalWidth * factor, ih = image.naturalHeight * factor;
              s.ctx.drawImage(image, x + (width - iw) / 2, rowY + (height - ih) / 2, iw, ih);
            }
            // Columns 5/6 deliberately remain empty, without any patient results.
            x += width;
          });
          remaining.set(item.photo_id, remaining.get(item.photo_id) - 1);
          if (!remaining.get(item.photo_id)) { image.src = ''; images.delete(item.photo_id); }
          rowY += height;
        }
        footer(s, pageIndex + 2, groups.length + 1); pages.push(capture(s));
        publish('pages');
      } finally { s.canvas.width = 0; s.canvas.height = 0; }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    guard(); signal.throwIfAborted();
    const result = Object.freeze({ pages: Object.freeze(pages), template: snapshot });
    prepared.set(result, guard);
    return result;
  });
}
function assertPrepared(doc) {
  const guard = prepared.get(doc);
  if (!guard) throw new Error('Prepare the saved template before printing or downloading.');
  guard(); return guard;
}
/** Build the exact A4 PDF bytes from prepared pages, without any download or logging. */
export function renderStellergoPdf(doc) {
  const guard = assertPrepared(doc);
  const images = doc.pages.map((page) => ({ width: W * SCALE, height: H * SCALE,
    bytes: Uint8Array.from(atob(page.split(',')[1]), (v) => v.charCodeAt(0)) }));
  const bytes = buildInvoicePdf(images);
  guard();
  return new Blob([bytes], { type: 'application/pdf' });
}
export async function downloadStellergoDocument(doc) {
  const guard = assertPrepared(doc);
  return prepareDownload('stellergo', async () => {
    const blob = renderStellergoPdf(doc);
    return downloadBlob(blob, `stellergo-${doc.template.id}-v${doc.template.version}.pdf`,
      { source: 'stellergo', kind: 'template', format: 'PDF' }, { guard });
  });
}
/** Download retained server bytes for a saved version; never renders. */
export async function downloadStoredStellergoPdf(template, blob) {
  const guard = reportingIdentityGuard();
  return prepareDownload('stellergo', () => downloadBlob(blob, `stellergo-${template.id}-v${template.version}.pdf`,
    { source: 'stellergo', kind: 'template', format: 'PDF' }, { guard }));
}
/** Print retained server bytes through a private frame; never renders. */
export async function printStoredStellergoPdf(blob) {
  const guard = reportingIdentityGuard();
  guard();
  const url = URL.createObjectURL(blob);
  const frame = document.createElement('iframe');
  frame.title = 'Print stored blank Stellergo PDF';
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0';
  const release = () => { frame.remove(); URL.revokeObjectURL(url); };
  try {
    await new Promise((resolve, reject) => { frame.onload = resolve; frame.onerror = () => reject(new Error('The stored PDF could not be opened for printing.')); frame.src = url; document.body.appendChild(frame); });
    guard();
    frame.contentWindow.focus(); frame.contentWindow.print();
    setTimeout(release, 120000);
  } catch (cause) { release(); throw cause; }
}
export async function printStellergoDocument(doc) {
  const guard = assertPrepared(doc);
  // A private same-origin frame owns its print CSS; lazy imports cannot affect
  // other portal pages. No authored HTML, external resources or result inputs.
  const frame = document.createElement('iframe');
  frame.title = 'Print saved blank Stellergo template';
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0';
  document.body.appendChild(frame);
  const target = frame.contentDocument;
  try {
    const style = target.createElement('style');
    style.textContent = '@page{size:A4 portrait;margin:0}html,body{margin:0;padding:0}img{display:block;width:210mm;height:297mm;break-after:page;page-break-after:always}img:last-child{break-after:auto;page-break-after:auto}';
    target.head.appendChild(style);
    for (const [index, source] of doc.pages.entries()) {
      const image = target.createElement('img');
      image.alt = `Blank report page ${index + 1}`;
      const loaded = new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error('A report page could not be prepared for printing.')); });
      image.src = source; target.body.appendChild(image); await loaded;
    }
    guard();
    frame.contentWindow.addEventListener('afterprint', () => frame.remove(), { once: true });
    frame.contentWindow.focus(); frame.contentWindow.print();
    // Browsers without afterprint still release the protected frame.
    setTimeout(() => frame.remove(), 120000);
  } catch (cause) { frame.remove(); throw cause; }
}
