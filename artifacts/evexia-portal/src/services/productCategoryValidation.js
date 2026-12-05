import { catalogueRate } from './rates.js';
import { businessTextErrors, masterNameError, normalizeMasterName } from './masterValidation.js';
export const normalizeCategoryName = normalizeMasterName;
// Match Python str.split whitespace, without silently deleting format controls.
export const normalizeCategoryTag = (value) => value.replace(/[\u0009-\u000d\u001c-\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/gu, ' ').replace(/^ +| +$/g, '');
export function categoryTagError(value) {
  const normalized = normalizeCategoryTag(value);
  if (!normalized || [...normalized].length > 80) return 'Use 1–80 characters per tag.';
  if (!/[\p{L}\p{N}]/u.test(normalized)) return 'A tag must contain letters or numbers.';
  if (/[\p{C}\ufffe\uffff]/u.test(value.replace(/[\t\r\n\u0085\u200c\u200d]/gu, ''))) return 'Unsupported tag characters.';
  return '';
}
export function validCategoryPrice(value) {
  try { catalogueRate(value); return true; } catch { return false; }
}
export function validateProductCategory(values) {
  const errors = businessTextErrors(values, ['description']);
  const name = normalizeCategoryName(values.name);
  const nameError = masterNameError(name, 'allergen category name');
  if (nameError) errors.name = nameError;
  if ([...values.description.trim()].length > 2000) errors.description = 'Description must be at most 2,000 characters.';
   if (values.unit_price !== undefined && values.unit_price.trim() && !validCategoryPrice(values.unit_price)) errors.unit_price = 'Use up to 12 integer and 6 source decimal digits. Half-up rounded to two places; rounded maximum 999999999999.99.';
  if (!['active', 'inactive'].includes(values.status)) errors.status = 'Select a status.';
  if (values.tags !== undefined && (!Array.isArray(values.tags) || values.tags.length > 20 || values.tags.some(categoryTagError))) errors.tags = 'Use up to 20 tags, each containing letters or numbers and 1–80 characters.';
  return errors;
}
