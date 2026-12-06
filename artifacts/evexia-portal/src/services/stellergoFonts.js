// App-owned local SIL OFL fonts. Never fetch a font from an external origin.
const FONT_NAMES = ['NotoSans', 'NotoSansDevanagari', 'NotoSansBengali', 'NotoSansGujarati',
  'NotoSansGurmukhi', 'NotoSansTamil', 'NotoSansTelugu', 'NotoSansKannada',
  'NotoSansMalayalam', 'NotoSansOriya', 'NotoSansArabic'];
const BLOCKS = [[0, 0x052f], [0x0900, 0x097f], [0x0980, 0x09ff], [0x0a80, 0x0aff],
  [0x0a00, 0x0a7f], [0x0b80, 0x0bff], [0x0c00, 0x0c7f], [0x0c80, 0x0cff],
  [0x0d00, 0x0d7f], [0x0b00, 0x0b7f], [0x0600, 0x08ff]];
const ignored = (code) => [9, 10, 13, 0x200c, 0x200d, 0x200e, 0x200f, 0xfeff].includes(code)
  || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);

// Validate the actual shipped TTF cmap, not the font name or browser fallback.
// Unknown glyphs stop preparation rather than exporting replacement squares.
function glyphChecker(buffer) {
  const data = new DataView(buffer);
  let cmap;
  for (let n = 0; n < data.getUint16(4); n++) {
    const at = 12 + n * 16;
    if (data.getUint32(at) === 0x636d6170) cmap = data.getUint32(at + 8);
  }
  if (cmap === undefined) throw Object.assign(new Error('A bundled report font has no Unicode character map.'), { renderFault: true });
  const subtables = [];
  for (let n = 0; n < data.getUint16(cmap + 2); n++) {
    const at = cmap + 4 + n * 8;
    const platform = data.getUint16(at), encoding = data.getUint16(at + 2);
    if (platform !== 0 && !(platform === 3 && [1, 10].includes(encoding))) continue;
    const offset = cmap + data.getUint32(at + 4), format = data.getUint16(offset);
    if ([4, 12].includes(format)) subtables.push({ offset, format });
  }
  return (code) => subtables.some(({ offset: p, format }) => {
    if (format === 12) {
      const count = data.getUint32(p + 12);
      for (let n = 0; n < count; n++) {
        const at = p + 16 + n * 12, start = data.getUint32(at), end = data.getUint32(at + 4);
        if (code >= start && code <= end) return data.getUint32(at + 8) + code - start !== 0;
        if (start > code) break;
      }
    } else if (code <= 0xffff) {
      const count = data.getUint16(p + 6) / 2;
      const ends = p + 14, starts = ends + count * 2 + 2;
      const deltas = starts + count * 2, ranges = deltas + count * 2;
      for (let n = 0; n < count; n++) {
        if (code > data.getUint16(ends + n * 2)) continue;
        if (code < data.getUint16(starts + n * 2)) return false;
        const delta = data.getInt16(deltas + n * 2), range = data.getUint16(ranges + n * 2);
        if (!range) return ((code + delta) & 0xffff) !== 0;
        const glyph = data.getUint16(ranges + n * 2 + range + 2 * (code - data.getUint16(starts + n * 2)));
        return glyph !== 0 && ((glyph + delta) & 0xffff) !== 0;
      }
    }
    return false;
  });
}

export async function withStellergoFonts(text, signal, render) {
  const codes = [...new Set(Array.from(text, (v) => v.codePointAt(0)))].filter((code) => !ignored(code));
  const selected = FONT_NAMES.filter((_, index) => index === 0 || codes.some((code) => code >= BLOCKS[index][0] && code <= BLOCKS[index][1]));
  const loaded = [];
  try {
    // Wait for every independent load to settle before cleanup, including when
    // one fails. Otherwise a late sibling could register a leaked FontFace.
    const outcomes = await Promise.allSettled(selected.map(async (name) => {
      signal?.throwIfAborted();
      let buffer, face;
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}fonts/stellergo/${name}.ttf`, { signal, credentials: 'same-origin' });
        if (!response.ok) throw new Error();
        buffer = await response.arrayBuffer();
        face = await new FontFace(`Stellergo${name}`, buffer).load();
      } catch {
        throw new Error(`The bundled ${name} report font could not be loaded. Retry; no system-font substitute was used.`);
      }
      signal?.throwIfAborted();
      const has = glyphChecker(buffer);
      document.fonts.add(face);
      loaded.push({ face, has });
    }));
    const failed = outcomes.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
    signal?.throwIfAborted();
    const missing = codes.filter((code) => !loaded.some(({ has }) => has(code)));
    if (missing.length) throw Object.assign(new Error(`Report fonts do not cover ${missing.slice(0, 8).map((code) => `U+${code.toString(16).toUpperCase()}`).join(', ')}. Ask for local font support for this script; no PDF was generated.`), { renderFault: true });
    const family = selected.map((name) => `"Stellergo${name}"`).join(', ');
    return await render(family);
  } finally {
    loaded.forEach(({ face }) => document.fonts.delete(face));
  }
}
