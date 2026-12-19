const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function parseIsoCalendarDate(value) {
  if (typeof value !== 'string') return null;
  const match = ISO_DATE.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return ms;
}

export function daysUntilExpiry(expiryDate, businessDate) {
  const expiryMs = parseIsoCalendarDate(expiryDate);
  const businessMs = parseIsoCalendarDate(businessDate);
  if (expiryMs === null || businessMs === null) return null;
  return Math.round((expiryMs - businessMs) / MS_PER_DAY);
}

/**
 * Derive remaining time and urgency from server calendar dates only.
 * Never falls back to client wall-clock time.
 */
export function describeExpiryRemaining(expiryDate, businessDate) {
  const days = daysUntilExpiry(expiryDate, businessDate);
  if (days === null) return { days: null, label: '', urgency: 'neutral' };
  if (days < 0) return { days, label: 'Expired', urgency: 'critical' };
  if (days === 0) return { days: 0, label: 'Expires today', urgency: 'critical' };
  if (days === 1) return { days: 1, label: '1 day left', urgency: 'critical' };
  if (days <= 30) return { days, label: `${days} days left`, urgency: 'critical' };
  if (days <= 90) return { days, label: `${days} days left`, urgency: 'soon' };
  const months = Math.round(days / 30);
  return { days, label: `${days} days (~${months} mo) left`, urgency: 'healthy' };
}

export function shortBottleRef(unitId) {
  if (typeof unitId !== 'string' || !unitId.trim()) return 'Unknown';
  const compact = unitId.replace(/-/g, '').trim();
  return compact.slice(0, 8).toUpperCase();
}

export function suborderLabel(order, groupIndex) {
  return order?.groups?.[groupIndex]?.id || `SUB ${groupIndex + 1}`;
}

export function groupMatchCount(group) {
  if (!group || group.state !== 'available') return 0;
  return Math.max(Number(group.filtered) || 0, group.items?.length || 0);
}

export function summarizeFinishedMatches(data, selections = [], offset = 0) {
  const groups = Array.isArray(data?.groups) ? data.groups : [];
  let matchingSuborders = 0;
  let totalBottles = 0;
  let unavailableSuborders = 0;
  let hasMore = false;

  for (const g of groups) {
    if (g.state === 'unavailable') {
      unavailableSuborders += 1;
      continue;
    }
    const count = groupMatchCount(g);
    if (count > 0) {
      matchingSuborders += 1;
      totalBottles += count;
    }
    const limit = Number(g.limit) > 0 ? Number(g.limit) : 10;
    if (offset + limit < (Number(g.filtered) || 0)) {
      hasMore = true;
    }
  }

  const hasAnyMatches = matchingSuborders > 0;
  const hasPrev = offset > 0;
  const hasSelections = Array.isArray(selections) && selections.length > 0;
  const isPureEmptyState = Boolean(data) && !hasAnyMatches && unavailableSuborders === 0 && !hasSelections;

  return {
    totalSuborders: groups.length,
    matchingSuborders,
    totalBottles,
    unavailableSuborders,
    hasAnyMatches,
    hasPrev,
    hasMore,
    showPagination: hasPrev || hasMore,
    isPureEmptyState,
  };
}
