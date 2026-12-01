import { indianLocationState } from './locationGeography.js';

// Same-origin, versioned JSON assets prepared from the pinned package by Vite.
// Never import the worldwide city JSON or its barrel into the browser graph.
// Source/license: country-state-city 3.2.1, GPL-3.0; see GEOGRAPHY_DATA.md.
const catalogueRoot = `${import.meta.env.BASE_URL}${__ADDRESS_GEOGRAPHY_PATH__}`;
const completed = new Map();
const text = (value) => typeof value === 'string' && value.length > 0;
const namedCode = (row) => row && text(row.isoCode) && text(row.name);
async function loadRows(file, signal, valid) {
  signal?.throwIfAborted();
  if (completed.has(file)) return completed.get(file);
  // Cache fulfilled data only, never pending/rejected fetches or module imports.
  // Revalidate on explicit retry rather than reuse a cached failed response.
  const response = await fetch(`${catalogueRoot}${file}`, {
    signal, cache: 'no-cache', credentials: 'omit', redirect: 'error',
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Geography asset could not be loaded.');
  }
  const rows = await response.json();
  signal?.throwIfAborted();
  if (!Array.isArray(rows) || !rows.every(valid)) throw new Error('Geography asset is invalid.');
  completed.set(file, rows);
  return rows;
}
export const geographyKey = (value = '') => value.normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replaceAll('&', 'and').replace(/[^\p{L}\p{N}]/gu, '');
const sorted = (rows) => rows.sort((a, b) => a.label.localeCompare(b.label));
export async function countries(signal) {
  const rows = await loadRows('countries.json', signal, namedCode);
  return sorted(rows.map(({ isoCode, name }) => ({ value: isoCode, code: isoCode, name, label: name })));
}
export async function states(country, signal) {
  const rows = await loadRows(`states/${encodeURIComponent(country)}.json`, signal, namedCode);
  const options = new Map();
  rows.forEach((row) => {
    const indian = country === 'IN' ? indianLocationState(row.name) : null;
    const name = indian?.name || row.name, code = indian?.code || row.isoCode;
    const previous = options.get(code);
    options.set(code, { value: `${country}/${code}`, code, name, label: name,
      cityStateCodes: [...(previous?.cityStateCodes || []), row.isoCode] });
  });
  return sorted([...options.values()]);
}
export async function cities(country, state, cityStateCodes, signal) {
  const groups = await Promise.all([...new Set(cityStateCodes)].map((code) =>
    loadRows(`cities/${encodeURIComponent(country)}/${encodeURIComponent(code)}.json`, signal, text)));
  const names = new Set(groups.flat());
  return sorted([...names].map((name) => ({ value: `${country}/${state}/${encodeURIComponent(name)}`, name, label: name })));
}
export const findCountry = (rows, value) => rows.find((row) =>
  row.code === value || geographyKey(row.name) === geographyKey(value));
export const findState = (rows, value, country) => rows.find((row) =>
  geographyKey(row.name) === geographyKey(value) || (country === 'IN'
    && indianLocationState(value) && indianLocationState(row.name)?.code === indianLocationState(value).code));
export function postalAddress(choice, codes) {
  if (!['india', 'in'].includes(geographyKey(choice.country))) throw new Error('Postal country is not India.');
  return { [codes ? 'countryCode' : 'country']: codes ? 'IN' : 'India',
    state: indianLocationState(choice.state)?.name || choice.state, city: choice.city };
}
