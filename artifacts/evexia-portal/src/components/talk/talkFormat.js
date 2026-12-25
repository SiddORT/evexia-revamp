// Shared by the chat panel and the Super Admin log.
export function lookupPeriod(period, date) {
  if (!period) return '';
  return period.asOf ? `As of ${date(period.asOf)}` : `${date(period.from)} – ${date(period.to)}`;
}

export const lookupFilters = (filters) => (filters?.length
  ? filters.map(([name, value]) => `${name}: ${value}`).join(' · ') : 'No filters');
