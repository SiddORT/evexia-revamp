// Pure helpers for the Allergy Test Results draft. No storage, no network.
export const MAX_ROWS = 200;
export const MAX_NAME = 200;
export const MAX_UPLOAD = 10 * 1024 * 1024;
const MEASURE = /^(?:0|[1-9]\d{0,3})(\.\d{1,6})?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Blank is "missing" (null), never zero. Values are kept as exact strings.
export function normMeasure(v) {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v);
  return s === '' ? null : s;
}
export function measureError(v) {
  const s = normMeasure(v);
  if (s === null) return '';
  if (!MEASURE.test(s)) return 'Use a non-negative decimal with up to 6 decimal places.';
  if (Number(s) > 1000) return 'Must be 1000 or less.';
  return '';
}

let seq = 0;
export const rowKey = () => `r${++seq}`;
export const blankRow = () => ({ key: rowKey(), name: '', wheal: '', erythema: '', source_report_id: null, source_page: null, source_row: null });
export const emptyDraft = () => ({ histamine: { wheal: '', erythema: '' }, saline: { wheal: '', erythema: '' }, rows: [] });

export function draftFromResults(results) {
  if (!results) return emptyDraft();
  const pair = (c) => ({ wheal: c?.wheal ?? '', erythema: c?.erythema ?? '',
    source_report_id: c?.source_report_id ?? null, source_page: c?.source_page ?? null, source_row: c?.source_row ?? null });
  return {
    histamine: { ...pair(results.histamine), wheal: results.histamine?.raw_wheal ?? results.histamine?.wheal ?? '' }, saline: pair(results.saline),
    rows: (results.rows || []).map((r) => ({ key: rowKey(), name: r.name ?? '', wheal: r.wheal ?? '', erythema: r.erythema ?? '',
      source_report_id: r.source_report_id ?? null, source_page: r.source_page ?? null, source_row: r.source_row ?? null })),
  };
}

const strip = (d) => JSON.stringify({ h: [normMeasure(d.histamine.wheal), normMeasure(d.histamine.erythema), d.histamine.source_report_id ?? null, d.histamine.source_page ?? null, d.histamine.source_row ?? null], s: [normMeasure(d.saline.wheal), normMeasure(d.saline.erythema), d.saline.source_report_id ?? null, d.saline.source_page ?? null, d.saline.source_row ?? null],
  r: d.rows.map((r) => [r.name.trim(), normMeasure(r.wheal), normMeasure(r.erythema), r.source_report_id, r.source_page, r.source_row]) });
export const sameDraft = (a, b) => strip(a) === strip(b);

// Metadata responses must never silently rebase a dirty result draft.
export function resultAdoption(draft, baseline, draftRevision, nextRevision, reset = false) {
  if (reset || draftRevision === null) return 'replace';
  if (draftRevision === nextRevision) return 'unchanged';
  return sameDraft(draft, baseline) ? 'replace' : 'conflict';
}

export function validateDraft(d) {
  const errors = {};
  if (d.rows.length > MAX_ROWS) errors.rows = `At most ${MAX_ROWS} entries.`;
  for (const c of ['histamine', 'saline']) for (const f of ['wheal', 'erythema']) {
    if (c === 'histamine' && f === 'wheal') {
      if (String(d[c][f] ?? '').length > 100 || /[\u0000-\u001f]/.test(d[c][f] ?? '')) errors[`${c}.${f}`] = 'Use at most 100 characters for an unresolved control.';
      continue; // Invalid control text is saved as unresolved, never calculated.
    }
    const e = measureError(d[c][f]); if (e) errors[`${c}.${f}`] = e;
  }
  const names = new Set();
  d.rows.forEach((r) => {
    const n = r.name.trim();
    if (!n) errors[`${r.key}.name`] = 'Name is required.';
    else if (controlOf(n)) errors[`${r.key}.name`] = 'Use the separate control fields for Histamine and Saline.';
    else if (!/[\p{L}\p{N}]/u.test(n) || /[\u0000-\u001f]/.test(n)) errors[`${r.key}.name`] = 'Enter an allergen name, not symbols alone.';
    else if (n.length > MAX_NAME) errors[`${r.key}.name`] = `At most ${MAX_NAME} characters.`;
    else if (names.has(n.toLowerCase())) errors[`${r.key}.name`] = 'Duplicate name.';
    names.add(n.toLowerCase());
    for (const f of ['wheal', 'erythema']) { const e = measureError(r[f]); if (e) errors[`${r.key}.${f}`] = e; }
  });
  return errors;
}

export function buildPayload(d, { expectedRevision, requestId }) {
  const pair = (c) => ({ wheal: normMeasure(c.wheal), erythema: normMeasure(c.erythema),
    ...(c.source_report_id ? { source_report_id: c.source_report_id, source_page: c.source_page, source_row: c.source_row } : {}) });
  return {
    expected_revision: expectedRevision, request_id: requestId, reviewed: true,
    histamine: measureError(d.histamine.wheal)
      ? { ...pair(d.histamine), wheal: null, raw_wheal: normMeasure(d.histamine.wheal) }
      : { ...pair(d.histamine), raw_wheal: null }, saline: pair(d.saline),
    rows: d.rows.map((r) => ({ name: r.name.trim(), wheal: normMeasure(r.wheal), erythema: normMeasure(r.erythema),
      source_report_id: UUID.test(r.source_report_id || '') ? r.source_report_id : null,
      source_page: Number.isSafeInteger(r.source_page) ? r.source_page : null,
      source_row: Number.isSafeInteger(r.source_row) ? r.source_row : null })),
  };
}

const CONTROL = { histamine: 'histamine', saline: 'saline' };
export const controlOf = (name) => CONTROL[String(name || '').trim().toLowerCase()] || null;

// Applies explicitly selected proposals. Returns the new draft plus names that
// would replace existing values, so the caller can confirm before calling with overwrite.
export function applyProposals(d, proposals, reportId) {
  const next = { histamine: { ...d.histamine }, saline: { ...d.saline }, rows: d.rows.map((r) => ({ ...r })) };
  const replaced = [];
  for (const p of proposals) {
    const src = { source_report_id: reportId, source_page: p.source_page ?? null, source_row: p.source_row ?? null };
    const vals = { wheal: p.wheal ?? '', erythema: p.erythema ?? '' };
    const c = controlOf(p.name);
    if (c) {
      if (normMeasure(next[c].wheal) !== null || normMeasure(next[c].erythema) !== null) replaced.push(p.name);
      next[c] = { ...vals, ...src }; continue;
    }
    const i = next.rows.findIndex((r) => r.name.trim().toLowerCase() === String(p.name).trim().toLowerCase());
    if (i >= 0) { replaced.push(p.name); next.rows[i] = { ...next.rows[i], ...vals, ...src }; }
    else next.rows.push({ key: rowKey(), name: String(p.name || '').slice(0, MAX_NAME), ...vals, ...src });
  }
  return { draft: next, replaced };
}

export function uploadError(file) {
  if (!file) return 'Choose a PDF file.';
  if (file.type && file.type !== 'application/pdf') return 'Only PDF reports are accepted.';
  if (!/\.pdf$/i.test(file.name || '')) return 'Only .pdf files are accepted.';
  if (file.size > MAX_UPLOAD) return 'This PDF is larger than 10 MiB.';
  if (file.size === 0) return 'This file is empty.';
  return '';
}

// Network/5xx outcomes are uncertain: the server may have saved.
export const isAmbiguous = (e) => !e?.status || e.status >= 500;
