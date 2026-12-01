import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Local asset preparation only: no network, application startup or release checks.
// Keep this format version in the fingerprint when the output contract changes.
const FORMAT = 'address-geography-v1';
export function prepareAddressGeography(portalRoot) {
  const require = createRequire(path.join(portalRoot, 'package.json'));
  const packageRoot = path.dirname(require.resolve('country-state-city/package.json'));
  const metadata = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  if (metadata.version !== '3.2.1') throw new Error('Review geography preparation before changing country-state-city 3.2.1.');
  const sources = ['country', 'state', 'city'].map((name) =>
    readFileSync(path.join(packageRoot, 'lib/assets', `${name}.json`), 'utf8'));
  const license = readFileSync(path.join(packageRoot, 'LICENSE'), 'utf8');
  const hash = createHash('sha256').update(FORMAT);
  for (const source of [...sources, license]) hash.update(source);
  const version = hash.digest('hex').slice(0, 24);
  const output = path.join(portalRoot, 'public', 'address-geography');
  const destination = path.join(output, version);
  // A completed directory is published atomically; interrupted preparation is
  // never mistaken for a complete catalogue by another development/build process.
  if (existsSync(destination)) {
    // Older preparation retained mkdtemp's 0700 mode after publication.
    // These public files must also be traversable by a static-server worker
    // running as a different user from the build/preparation process.
    chmodSync(destination, 0o755);
    return `address-geography/${version}/`;
  }
  const [countries, states, cities] = sources.map((source) => JSON.parse(source));
  const countryStates = new Map(countries.map(({ isoCode }) => [isoCode, []]));
  const stateCities = new Map();
  const ensureState = (country, state) => {
    const key = JSON.stringify([country, state]);
    if (!stateCities.has(key)) stateCities.set(key, new Set());
    return stateCities.get(key);
  };
  for (const { countryCode, isoCode, name } of states) {
    if (!countryStates.has(countryCode)) countryStates.set(countryCode, []);
    countryStates.get(countryCode).push({ isoCode, name });
    ensureState(countryCode, isoCode);
  }
  // Preserve all source city groups, including any not exposed by today's state
  // catalogue. Only exact duplicate names within one source state are collapsed,
  // matching the previous runtime selector's semantics.
  for (const [name, country, state] of cities) ensureState(country, state).add(name);
  mkdirSync(output, { recursive: true });
  const temporary = mkdtempSync(path.join(output, '.preparing-'));
  const write = (relative, value) => {
    const filename = path.join(temporary, relative);
    mkdirSync(path.dirname(filename), { recursive: true });
    writeFileSync(filename, JSON.stringify(value));
  };
  try {
    write('countries.json', countries.map(({ isoCode, name }) => ({ isoCode, name })));
    for (const [country, rows] of countryStates) write(`states/${encodeURIComponent(country)}.json`, rows);
    for (const [key, names] of stateCities) {
      const [country, state] = JSON.parse(key);
      write(`cities/${encodeURIComponent(country)}/${encodeURIComponent(state)}.json`, [...names]);
    }
    writeFileSync(path.join(temporary, 'LICENSE.txt'), license);
    write('source.json', { package: 'country-state-city', version: metadata.version, format: FORMAT,
      source: 'https://github.com/harpreetkhalsagtbit/country-state-city', license: 'GPL-3.0' });
    // mkdtemp intentionally starts private. Publish public catalogue assets
    // with a traversable root, including when copied from a root-run build.
    chmodSync(temporary, 0o755);
    try { renameSync(temporary, destination); }
    catch (error) {
      // Another Vite process may have prepared the identical content meanwhile.
      if (!['EEXIST', 'ENOTEMPTY'].includes(error.code) || !existsSync(destination)) throw error;
      chmodSync(destination, 0o755);
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
  return `address-geography/${version}/`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const portalRoot = fileURLToPath(new URL('../artifacts/evexia-portal/', import.meta.url));
  console.log(`Prepared local geography: ${prepareAddressGeography(portalRoot)}`);
}
