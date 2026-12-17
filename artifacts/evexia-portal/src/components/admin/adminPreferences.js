import { recordLocalAction } from '../../services/localActivity.js';
import { useSyncExternalStore } from 'react';
import { DATE_FORMATS, CLOCK_FORMATS, TIME_ZONES, DISPLAY_DEFAULTS, formatCalendarDate, formatTimestamp, formatTimestampDate } from '../../services/datePresentation.js';
import { captureExportPreferences, setUnsavedExportPreference } from '../../services/exportPreferences.js';
export { DATE_FORMATS, CLOCK_FORMATS, TIME_ZONES, DISPLAY_DEFAULTS } from '../../services/datePresentation.js';
import { ADMIN_APPEARANCES, ADMIN_THEMES, readAdminAppearance, readAdminTheme, saveAdminAppearance, saveAdminTheme } from './adminTheme.js';

export const DISPLAY_KEYS = {
  dateFormat: 'evexia.admin.dateFormat',
  timeZone: 'evexia.admin.timeZone',
  clock: 'evexia.admin.clock',
};
const OPTIONS = { dateFormat: DATE_FORMATS, timeZone: TIME_ZONES, clock: CLOCK_FORMATS, theme: ADMIN_THEMES, appearance: ADMIN_APPEARANCES };

export function validatePreference(key, value) {
  return typeof value === 'string' && Object.hasOwn(OPTIONS[key] || {}, value)
    ? value : (DISPLAY_DEFAULTS[key] ?? (key === 'theme' ? 'classic' : 'light'));
}

function read(key) {
  if (key === 'theme') return readAdminTheme();
  if (key === 'appearance') return readAdminAppearance();
  try { return validatePreference(key, window.localStorage.getItem(DISPLAY_KEYS[key])); }
  catch { return DISPLAY_DEFAULTS[key]; }
}

export function readAdminPreferences() {
  return { dateFormat: read('dateFormat'), timeZone: read('timeZone'), clock: read('clock'), theme: read('theme'), appearance: read('appearance') };
}

let current;
let persistence = Object.freeze({ dateFormat: 'unknown', timeZone: 'unknown', clock: 'unknown' });
const listeners = new Set();
export function useDisplayPreferencePersistence() {
  return useSyncExternalStore(subscribeAdminPreferences, () => persistence, () => persistence);
}
function snapshot() {
  if (!current) current = readAdminPreferences();
  return current;
}
export function subscribeAdminPreferences(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function useAdminPreferences() {
  return useSyncExternalStore(subscribeAdminPreferences, snapshot, () => ({ ...DISPLAY_DEFAULTS, theme: 'classic', appearance: 'light' }));
}
export function setAdminPreference(key, value, { recordActivity = true } = {}) {
  if (!Object.hasOwn(OPTIONS, key) || validatePreference(key, value) !== value) return;
  let persisted = false;
  current = { ...snapshot(), [key]: value };
  if (key === 'theme') saveAdminTheme(value);
  else if (key === 'appearance') saveAdminAppearance(value);
  else try {
    window.localStorage.setItem(DISPLAY_KEYS[key], value);
    setUnsavedExportPreference(key, undefined);
    persisted = true;
  }
  catch { setUnsavedExportPreference(key, value); /* In-memory choice remains active for this visit. */ }
  if (Object.hasOwn(DISPLAY_KEYS, key)) {
    persistence = Object.freeze({ ...persistence, [key]: persisted ? 'saved' : 'unsaved' });
  }
  if (recordActivity) recordLocalAction('settings', 'settings_changed');
  listeners.forEach((listener) => listener());
  return { persisted };
}

export function getAdminDisplayPreferences() {
  return captureExportPreferences();
}
export function useAdminDateFormatters() {
  const preferences = useAdminPreferences();
  return {
    date: (value) => formatCalendarDate(value, preferences),
    timestamp: (value, seconds = false) => formatTimestamp(value, preferences, seconds),
    timestampDate: (value) => formatTimestampDate(value, preferences),
  };
}
export function formatAdminDate(value, preferences = snapshot()) {
  return formatCalendarDate(value, preferences);
}
export function formatAdminTimestamp(value, preferences = snapshot(), seconds = false) {
  return formatTimestamp(value, preferences, seconds);
}
export function formatAdminTimestampDate(value, preferences = snapshot()) {
  return formatTimestampDate(value, preferences);
}
