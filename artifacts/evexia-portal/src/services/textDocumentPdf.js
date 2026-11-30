// Reusable, searchable A4 PDF for authored ASCII reference documents.
// Courier's standard 600-unit advance makes wrapping deterministic without
// loading fonts, fetching records, canvas measurement or invoice metadata.
const WIDTH = 595.28;
const HEIGHT = 841.89;
const MARGIN = 48;
const BOTTOM = 66;
const encoder = new TextEncoder();
const escape = (text) => text.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');

function wrap(text, size, bold) {
  if (typeof text !== 'string' || /[^\x20-\x7e\n]/.test(text)) {
    throw new Error('The reference contains unsupported PDF text. No file was released.');
  }
  // Body uses exact Courier widths. Headings use a conservative Helvetica-Bold
  // maximum advance, including wide ASCII characters, so no line can clip.
  const advance = size * (bold ? 1.05 : 0.6);
  const capacity = Math.floor((WIDTH - 2 * MARGIN) / advance);
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (let word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line && line.length + 1 + word.length > capacity) {
        lines.push(line);
        line = '';
      }
      // Split long tokens as well as ordinary words.
      while (word.length > capacity) {
        lines.push(word.slice(0, capacity));
        word = word.slice(capacity);
      }
      if (word) line += `${line ? ' ' : ''}${word}`;
    }
    lines.push(line);
  }
  return lines;
}

/** blocks: [{ text, heading?: boolean, size?: number }] in reading order. */
export function buildTextDocumentPdf({ title, revision, blocks }) {
  const pages = [];
  let commands = [];
  let y = HEIGHT - 76;
  const newPage = () => {
    pages.push(commands);
    commands = [];
    y = HEIGHT - 76;
  };
  for (const block of blocks) {
    const bold = Boolean(block.heading);
    const size = block.size ?? (bold ? 13 : 11);
    if (!Number.isFinite(size) || size < 8 || size > 24) throw new Error('Invalid reference font size.');
    const leading = size + 5;
    const lines = wrap(block.text, size, bold);
    // Keep a heading and at least two following lines on the same page.
    if (y - leading * (bold ? lines.length + 2 : Math.min(lines.length, 2)) < BOTTOM) newPage();
    for (const line of lines) {
      if (y < BOTTOM + leading) newPage();
      commands.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${MARGIN} ${y.toFixed(2)} Tm (${escape(line)}) Tj ET`);
      y -= leading;
    }
    y -= bold ? 6 : 10;
  }
  if (commands.length) pages.push(commands);
  if (!pages.length) throw new Error('The reference has no PDF pages.');
  const header = `${title} | Revised ${revision}`;
  // Header/footer use the same fixed-width body font.
  const headerLines = wrap(header, 8, false);
  if (headerLines.length > 2) throw new Error('The reference header is too long.');
  const objects = new Map();
  objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objects.set(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>');
  objects.set(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const ids = pages.map((_, index) => 5 + index * 2);
  objects.set(2, `<< /Type /Pages /Kids [${ids.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  pages.forEach((page, index) => {
    const id = ids[index];
    const headerCommands = headerLines.map((line, i) =>
      `BT /F1 8 Tf 1 0 0 1 ${MARGIN} ${HEIGHT - 30 - i * 11} Tm (${escape(line)}) Tj ET`);
    const stream = [
      '0.12 0.18 0.24 rg', ...headerCommands, ...page,
      `BT /F1 8 Tf 1 0 0 1 ${MARGIN} 32 Tm (EVEXIA reference only | Page ${index + 1} of ${pages.length}) Tj ET`,
    ].join('\n');
    objects.set(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${id + 1} 0 R >>`);
    objects.set(id + 1, `<< /Length ${encoder.encode(stream).length} >>\nstream\n${stream}\nendstream`);
  });
  let output = '%PDF-1.4\n';
  const offsets = [0];
  const count = 4 + pages.length * 2;
  // Every string is ASCII, so JS string length is also the encoded byte offset.
  for (let id = 1; id <= count; id += 1) {
    offsets[id] = output.length;
    output += `${id} 0 obj\n${objects.get(id)}\nendobj\n`;
  }
  const xref = output.length;
  output += `xref\n0 ${count + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= count; id += 1) output += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  output += `trailer\n<< /Size ${count + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return encoder.encode(output);
}
