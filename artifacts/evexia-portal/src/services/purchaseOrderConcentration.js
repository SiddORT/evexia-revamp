import { ALLERGEN_CONCENTRATIONS, formatAllergenConcentration } from './allergenConcentrations.js';

export const DEFAULT_PO_CONCENTRATION = '1';
export const PO_CONCENTRATION_ERROR = 'Select a concentration.';
export const PO_CONCENTRATION_CHOICES = ALLERGEN_CONCENTRATIONS.map((value) => ({
  value,
  label: formatAllergenConcentration(value),
}));

export function purchaseOrderConcentrationOptions(line) {
  const saved = [line?.savedConcentration, line?.concentration].find(
    (value) => typeof value === 'string' && value.length > 0 && !ALLERGEN_CONCENTRATIONS.includes(value),
  );
  return saved ? [{ value: saved, label: `${formatAllergenConcentration(saved)} (saved)` }, ...PO_CONCENTRATION_CHOICES] : PO_CONCENTRATION_CHOICES;
}

export function purchaseOrderConcentrationPlaceholder(line) {
  return line?.concentration === undefined ? 'Not captured' : 'Select concentration';
}
