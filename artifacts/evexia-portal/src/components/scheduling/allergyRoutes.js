// Only these participant child views share the appointment's mounted draft.
export const ALLERGY_DETAIL = /^\/(doctor|mr)\/allergy-tests\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/(results(?:\/review)?|insights))?$/i;

export function allergyDetailRoute(path) {
  const match = ALLERGY_DETAIL.exec(path);
  const rawView = match?.[3]?.toLowerCase();
  return match ? { role: match[1].toLowerCase(), id: match[2].toLowerCase(),
    view: rawView === 'results/review' ? 'results' : (rawView || 'appointment') } : null;
}

export function isAppointmentNavigation(href, role, id) {
  if (!href) return false;
  const target = new URL(href, window.location.href);
  if (target.origin !== window.location.origin) return false;
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  if (base && !target.pathname.startsWith(`${base}/`)) return false;
  const route = allergyDetailRoute(target.pathname.slice(base.length).replace(/\/+$/, ''));
  return route?.role === role && route.id === id;
}
