import { getAdminDashboardOptions, INITIAL_FILTERS, TYPE_LABELS } from './serverAdminDashboard.js';

// The existing options contract is UUID-keyset ordered. Start immediately before
// a selected value to resolve its authorized display label without walking or
// exporting the directory. This request never changes the financial scope.
export async function outstandingSelectionLabels(filters, signal) {
  const entries = await Promise.all([['mrId', 'mrs'], ['zoneId', 'zones']].map(async ([key, resource]) => {
    const value = filters[key];
    if (!value) return [key, ''];
    const numeric = BigInt(`0x${value.replaceAll('-', '')}`);
    const previous = numeric > 0n ? (numeric - 1n).toString(16).padStart(32, '0') : null;
    const cursor = previous ? previous.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') : undefined;
    const page = await getAdminDashboardOptions({ resource, cursor, signal });
    const selected = page.items.find((item) => item.value === value);
    if (!selected) throw new Error('A selected MR or Zone label is unavailable. Review the filters on Dashboard, then retry.');
    return [key, selected.label];
  }));
  return Object.fromEntries(entries);
}

// Only report inputs travel between pages; never transfer a privileged snapshot
// through browser storage or navigation state.
export function outstandingLocation(data, search = data.mrDue.search) {
  const f = data.filters;
  const params = new URLSearchParams({
    fy: String(f.startYear), mr: f.mrId || '', zone: f.zoneId || '',
    type: f.kind || '', status: f.status || '', search,
  });
  return `/admin/mr-outstanding?${params}`;
}

export function outstandingInputs(queryString) {
  const params = new URLSearchParams(queryString);
  return {
    filters: Object.fromEntries(Object.keys(INITIAL_FILTERS).map((key) => [key, params.get(key) || ''])),
    search: (params.get('search') || '').slice(0, 100),
  };
}

export function outstandingScope(data, labels = {}) {
  const f = data.filters;
  return [
    ['Financial year', `${f.startYear}-${f.startYear + 1}`],
    ['Order dates from', data.dateFrom], ['Order dates to', data.dateTo],
    ['MR scope', f.mrId ? labels.mrId || 'Selected MR · resolving name…' : 'All MRs'],
    ['Current MR Zone', f.zoneId ? labels.zoneId || 'Selected Zone · resolving name…' : 'All Zones'],
    ['Order type', f.kind ? TYPE_LABELS[f.kind] : 'All order types'],
    ['Status', f.status || 'All statuses'],
    ['As of', data.asOf],
  ];
}

const cell = (value) => {
  const text = String(value);
  // Quote CSV syntax and neutralize formulas, including leading whitespace and
  // control characters recognized by spreadsheet importers.
  const safe = /^[\s\u0000-\u001f]*[=+\-@]/u.test(text) || /^[\t\r\n]/u.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

export function outstandingCSV(data, labels = {}) {
  const due = data.mrDue;
  if ((data.filters.mrId && !labels.mrId) || (data.filters.zoneId && !labels.zoneId)
      || !due.complete || !due.aggregate.complete || due.offset !== 0
      || due.total > 20000 || due.total !== due.items.length
      || due.items.some((row) => !row.due.complete || !/^(0|[1-9]\d{0,29})\.\d{2}$/.test(row.due.amount))) {
    throw new Error('A complete outstanding report is required before export.');
  }
  const rows = [
    ['Report', 'MR outstanding · Dashboard Due · INR'],
    ...outstandingScope(data, labels),
    ['MR name search', due.search || 'All saved MR names'],
    ['Matching MR rows', due.total],
    ['Aggregate scoped Dashboard Due (independent of name search)', due.aggregate.amount],
    ['Financial scope', 'Configured Kits + SPT only; Immunotherapy / Lupin unconfigured. Not ledger balance.'],
    ['Zone attribution', "Saved order owner's current saved assignments, not order-time geography. Missing attribution is included only in All Zones."],
    ...data.scope.map((text) => ['Report definition', text]),
    ...data.warnings.map((text) => ['Report warning', text]),
    [],
    ['Row number', 'MR name', 'Dashboard Due (INR)'],
    ...due.items.map((row, index) => [index + 1, row.name, row.due.amount]),
  ];
  return `\uFEFF${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}
