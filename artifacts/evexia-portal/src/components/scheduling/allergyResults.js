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
export const emptyDraft = () => ({ template: null, histamine: { wheal: '', erythema: '' }, saline: { wheal: '', erythema: '' }, rows: [] });

// Display labels and clinical names have separate lifetimes and limits. Never
// invent a missing translation or truncate a saved label to make it valid.
export function draftFromTemplate(template, languageId = template.languages[0].id) {
  return { ...emptyDraft(), template: { ...template, language_id: languageId },
    rows: template.items.map((item) => {
      const labels = Object.values(item.texts).map((s) => s.trim()).filter(Boolean);
      const control = labels.length > 0 && labels.every((s) => controlOf(s) === controlOf(labels[0])) ? controlOf(labels[0]) : null;
      return { ...blankRow(), template_item_id: item.id, name: item.texts[languageId], control };
    }) };
}

export function draftFromResults(results) {
  if (!results) return emptyDraft();
  const pair = (c) => ({ wheal: c?.wheal ?? '', erythema: c?.erythema ?? '',
    source_report_id: c?.source_report_id ?? null, source_page: c?.source_page ?? null, source_row: c?.source_row ?? null });
  const rows = (results.rows || []).map((r) => ({ key: rowKey(), name: r.name ?? '', wheal: r.wheal ?? '', erythema: r.erythema ?? '',
    template_item_id: r.template_item_id ?? null,
    source_report_id: r.source_report_id ?? null, source_page: r.source_page ?? null, source_row: r.source_row ?? null }));
  return {
    template: results.template ?? null,
    histamine: { ...pair(results.histamine), wheal: results.histamine?.raw_wheal ?? results.histamine?.wheal ?? '' }, saline: pair(results.saline),
    rows: results.template ? results.template.items.map((item) => {
      const control = results.template.controls?.[item.id];
      return control ? { ...blankRow(), template_item_id: item.id, name: item.texts[results.template.language_id], control }
        : rows.find((r) => r.template_item_id === item.id);
    }) : rows,
  };
}

const strip = (d) => JSON.stringify({ t: d.template ? [d.template.id, d.template.version, d.template.language_id] : null,
  h: [normMeasure(d.histamine.wheal), normMeasure(d.histamine.erythema), d.histamine.source_report_id ?? null, d.histamine.source_page ?? null, d.histamine.source_row ?? null], s: [normMeasure(d.saline.wheal), normMeasure(d.saline.erythema), d.saline.source_report_id ?? null, d.saline.source_page ?? null, d.saline.source_row ?? null],
  r: d.rows.map((r) => [r.template_item_id ?? null, r.control ?? null, r.name.trim(), normMeasure(r.wheal), normMeasure(r.erythema), r.source_report_id ?? null, r.source_page ?? null, r.source_row ?? null]) });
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
  if (d.template && (d.rows.length !== d.template.items.length
      || d.rows.some((r, i) => r.template_item_id !== d.template.items[i]?.id))) {
    errors.rows = 'Keep every saved template item once in order, or explicitly switch to template-less entry.';
  }
  for (const c of ['histamine', 'saline']) for (const f of ['wheal', 'erythema']) {
    if (c === 'histamine' && f === 'wheal') {
      if (String(d[c][f] ?? '').length > 100 || /[\u0000-\u001f]/.test(d[c][f] ?? '')) errors[`${c}.${f}`] = 'Use at most 100 characters for an unresolved control.';
      continue; // Invalid control text is saved as unresolved, never calculated.
    }
    const e = measureError(d[c][f]); if (e) errors[`${c}.${f}`] = e;
  }
  const names = new Set();
  d.rows.forEach((r) => {
    const item = d.template?.items.find((i) => i.id === r.template_item_id);
    const known = new Set(Object.values(item?.texts || {}).map(controlOf).filter(Boolean));
    if (known.size && (!r.control || (known.size === 1 && !known.has(r.control)))) {
      errors[`${r.key}.name`] = 'Associate this saved control label with its matching shared control.';
    }
    if (r.control) {
      if (!d.template || !['histamine', 'saline'].includes(r.control)) errors.rows = 'Resolve the control association.';
      return;
    }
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
    ...(d.template ? { template: { id: d.template.id, version: d.template.version, language_id: d.template.language_id,
      controls: Object.fromEntries(d.rows.filter((r) => r.control).map((r) => [r.template_item_id, r.control])) } } : {}),
    histamine: measureError(d.histamine.wheal)
      ? { ...pair(d.histamine), wheal: null, raw_wheal: normMeasure(d.histamine.wheal) }
      : { ...pair(d.histamine), raw_wheal: null }, saline: pair(d.saline),
    rows: d.rows.filter((r) => !r.control).map((r) => ({ name: r.name.trim(), wheal: normMeasure(r.wheal), erythema: normMeasure(r.erythema),
      ...(r.template_item_id ? { template_item_id: r.template_item_id } : {}),
      source_report_id: UUID.test(r.source_report_id || '') ? r.source_report_id : null,
      source_page: Number.isSafeInteger(r.source_page) ? r.source_page : null,
      source_row: Number.isSafeInteger(r.source_row) ? r.source_row : null })),
  };
}

export const controlOf = (name) => {
  const s = String(name || '').trim().toLowerCase();
  return s === 'histamine' || s === 'saline' ? s : null;
};

// Exact saved labels/current names only. Candidate collisions include unreadable
// proposals, so a readable duplicate cannot silently win over another source.
export function resolveParsedDestinations(d, proposals) {
  const label = (v) => String(v ?? '').trim().toLowerCase();
  const names = new Map();
  const destinations = new Map();
  const candidates = proposals.map((p) => {
    const name = label(p.name);
    names.set(name, (names.get(name) || 0) + 1);
    const matches = new Set();
    const control = controlOf(name);
    if (control) matches.add(`control:${control}`);
    for (const row of d.rows) {
      const item = d.template?.items.find((i) => i.id === row.template_item_id);
      if ([row.name, ...Object.values(item?.texts || {})].some((s) => name && label(s) === name)) {
        const unassociatedControl = !row.control && Object.values(item?.texts || {}).some(controlOf);
        matches.add(row.control ? `control:${row.control}` : unassociatedControl ? `unassociated:${row.key}` : row.key);
      }
    }
    for (const target of matches) destinations.set(target, (destinations.get(target) || 0) + 1);
    return matches;
  });
  return proposals.map((p, i) => {
    const matches = candidates[i];
    const target = matches.size === 1 ? [...matches][0] : null;
    const readable = (normMeasure(p.wheal) !== null || normMeasure(p.erythema) !== null)
      && !measureError(p.wheal) && !measureError(p.erythema);
    return readable && names.get(label(p.name)) === 1 && target && !target.startsWith('unassociated:')
      && destinations.get(target) === 1 ? target : null;
  });
}

// Automatic population is deliberately narrower than explicit import: never
// create an unmatched row or replace any existing value/source in a destination.
export function populateParsedDraft(d, proposals, reportId) {
  const targets = resolveParsedDestinations(d, proposals);
  const selected = [];
  const safeTargets = [];
  targets.forEach((target, i) => {
    if (!target) return;
    const destination = target.startsWith('control:') ? d[target.slice(8)] : d.rows.find((r) => r.key === target);
    if (!destination || normMeasure(destination.wheal) !== null || normMeasure(destination.erythema) !== null
        || destination.source_report_id) return;
    selected.push(proposals[i]); safeTargets.push(target);
  });
  return { ...applyProposals(d, selected, reportId, safeTargets), populated: selected.length,
    unresolved: proposals.length - selected.length };
}

// Applies explicitly selected proposals. Returns the new draft plus names that
// would replace existing values, so the caller can confirm before calling with overwrite.
export function applyProposals(d, proposals, reportId, targets) {
  const next = { ...d, histamine: { ...d.histamine }, saline: { ...d.saline }, rows: d.rows.map((r) => ({ ...r })) };
  const replaced = [];
  const used = new Set();
  for (const [index, p] of proposals.entries()) {
    if (p.wheal == null && p.erythema == null) throw new Error('This suggestion has no readable measurements. Review the source and enter missing values manually; a blank template is not a completed result.');
    const src = { source_report_id: reportId, source_page: p.source_page ?? null, source_row: p.source_row ?? null };
    const vals = { wheal: p.wheal ?? '', erythema: p.erythema ?? '', suggested: true };
    const target = targets?.[index];
    const addNew = target === 'new' && !d.template;
    if (addNew && controlOf(p.name)) throw new Error('Associate Histamine and Saline with their shared controls, not a new allergen row.');
    if (d.template && !target) throw new Error('Choose a destination for every selected suggestion. Unmatched and ambiguous labels require manual association.');
    const linked = target && next.rows.find((r) => r.key === target)?.control;
    const c = linked || (target ? (target.startsWith('control:') ? target.slice(8) : null) : controlOf(p.name));
    const destination = c ? `control:${c}` : addNew ? `new:${String(p.name).trim().toLowerCase()}` : target || String(p.name).trim().toLowerCase();
    if (used.has(destination)) throw new Error('Two selected suggestions have the same destination. Resolve duplicates and import one source row at a time.');
    used.add(destination);
    if (c) {
      if (!['histamine', 'saline'].includes(c)) throw new Error('Choose a valid control destination.');
      if (normMeasure(next[c].wheal) !== null || normMeasure(next[c].erythema) !== null || next[c].source_report_id) replaced.push(c === 'histamine' ? 'Histamine control' : 'Saline control');
      next[c] = { ...vals, ...src }; continue;
    }
    const i = addNew ? -1 : target ? next.rows.findIndex((r) => r.key === target)
      : next.rows.findIndex((r) => r.name.trim().toLowerCase() === String(p.name).trim().toLowerCase());
    if (target && !addNew && i < 0) throw new Error('The selected form row changed. Choose its destination again.');
    if (i >= 0) { replaced.push(`item ${i + 1}: ${next.rows[i].name || 'clinical name unresolved'}`); next.rows[i] = { ...next.rows[i], ...vals, ...src }; }
    else next.rows.push({ key: rowKey(), name: String(p.name || ''), ...vals, ...src });
  }
  return { draft: next, replaced };
}

// Explicit source attachment for unreadable/unmatched evidence lines. This
// never copies a guessed name or measurement into the selected destination.
export function associateEvidence(d, target, reportId, evidence) {
  const src = { source_report_id: reportId, source_page: evidence.page, source_row: evidence.row };
  const linked = d.rows.find((r) => r.key === target)?.control;
  if (linked) return { ...d, [linked]: { ...d[linked], ...src } };
  if (target === 'control:histamine' || target === 'control:saline') {
    const c = target.slice(8);
    return { ...d, [c]: { ...d[c], ...src } };
  }
  if (!d.rows.some((r) => r.key === target)) throw new Error('Choose a current form row or control.');
  return { ...d, rows: d.rows.map((r) => r.key === target ? { ...r, ...src } : r) };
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

// Integer millionths preserve the accepted six-place decimal rule without rounding.
const units = (v) => {
  const s = normMeasure(v);
  if (s === null || measureError(s)) return null;
  const [whole, fraction = ''] = s.split('.');
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
};
export function draftRankings(histamine, rows) {
  const h = units(histamine);
  const calculable = h !== null && h > 0n;
  return { calculable, rows: rows.map((r, index) => {
    const w = units(r.wheal);
    return { ...r, index, value: w, rule_match: calculable && w !== null ? [1000000n, 2000000n, 3000000n].includes(h - w) : null };
  }).sort((a, b) => a.value === b.value ? a.index - b.index : a.value === null ? 1 : b.value === null ? -1 : a.value > b.value ? -1 : 1) };
}

export function parsedFindings(proposals = []) {
  const named = (p) => typeof p.name === 'string' && p.name.trim().length <= MAX_NAME
    && /[\p{L}\p{N}]/u.test(p.name) && !/[\u0000-\u001f]/.test(p.name);
  const counts = new Map();
  proposals.forEach((p) => { const name = String(p.name || '').trim().toLowerCase(); counts.set(name, (counts.get(name) || 0) + 1); });
  const readable = proposals.filter((p) => named(p) && counts.get(p.name.trim().toLowerCase()) === 1
    && !measureError(p.wheal) && !measureError(p.erythema));
  const histamine = readable.find((p) => controlOf(p.name) === 'histamine')?.wheal;
  return { ...draftRankings(histamine, readable.filter((p) => !controlOf(p.name))),
    controls: readable.filter((p) => controlOf(p.name)), unresolved: proposals.length - readable.length };
}

// Retained source order is complete across allergen rows and shared-control links.
export function completeResultTemplate(results) {
  const t = results.template;
  if (!t) return true;
  const controls = t.controls || {};
  const ids = new Set(t.items.map((i) => i.id));
  return Object.entries(controls).every(([id, c]) => ids.has(id) && ['histamine', 'saline'].includes(c))
    && results.rows.length + Object.keys(controls).length === t.items.length
    && results.rows.every((r, i) => r.template_item_id === t.items.filter((item) => !controls[item.id])[i]?.id);
}
