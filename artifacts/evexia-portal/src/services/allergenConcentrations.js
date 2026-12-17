// Shared entry choices; historical saved descriptions remain readable/editable.
export const ALLERGEN_CONCENTRATIONS = ['0.2', '0.5', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

const ALLOWED_CONCENTRATION_SET = new Set(ALLERGEN_CONCENTRATIONS);
const CONCENTRATION_VARIANT_RE = /^([0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:\s*mg\/ml)?$/i;

function exactDecimalKey(raw) {
  const [intPartRaw, fracPartRaw = ''] = raw.split('.');
  const intPart = intPartRaw.replace(/^0+/, '') || '0';
  const fracPart = fracPartRaw.replace(/0+$/, '');
  return fracPart ? `${intPart}.${fracPart}` : intPart;
}

export function canonicalAllergenConcentration(value) {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  if (!trimmed || trimmed.length > 32) return null;
  const match = CONCENTRATION_VARIANT_RE.exec(trimmed);
  if (!match) return null;
  const key = exactDecimalKey(match[1]);
  return ALLOWED_CONCENTRATION_SET.has(key) ? key : null;
}

export function normalizeAllergenConcentration(value) {
  if (value === null || value === undefined) return '';
  const raw = String(value);
  return canonicalAllergenConcentration(raw) ?? raw;
}

export function formatAllergenConcentration(value) {
  if (value === null || value === undefined) return '';
  const raw = String(value);
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 32) return raw;
  const match = CONCENTRATION_VARIANT_RE.exec(trimmed);
  if (!match) return raw;
  const key = exactDecimalKey(match[1]);
  return key !== '0' ? `${key} mg/mL` : raw;
}
