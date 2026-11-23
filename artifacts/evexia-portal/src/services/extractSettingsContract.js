import { normalizeQuantity } from './quantities.js';

export const EXTRACT_POLICY = 'category_dosage_count_rank_v2';
export const EXTRACT_POSITIONS = [[1, 1], [2, 1], [2, 2], [3, 1], [3, 2], [3, 3]];
export const EXTRACT_MAX_TARGETS = 1000;
const DOSES = ['PD', 'DD', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8'];
export const extractTargetKey = (target) => `${target.categoryId}/${target.dosage}`;

export function extractSelectionTargets(selection) {
  const { categoryIds, dosages } = selection;
  if (!Array.isArray(categoryIds) || !categoryIds.length || !Array.isArray(dosages) || !dosages.length
    || new Set(categoryIds).size !== categoryIds.length || new Set(dosages).size !== dosages.length
    || categoryIds.some((id) => typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id))
    || dosages.some((dose) => !DOSES.includes(dose)) || categoryIds.length * dosages.length > EXTRACT_MAX_TARGETS) {
    throw new Error(`Select unique categories and canonical dosages, up to ${EXTRACT_MAX_TARGETS} combinations. Nothing is split or truncated.`);
  }
  return categoryIds.flatMap((categoryId) => dosages.map((dosage) => ({ categoryId, dosage })));
}

// Shared by the authenticated transport and settings service. Never normalize
// a reply to make an incomplete or numerically different acknowledgement pass.
export function validExtractBulkReply(value, body, mutation = false) {
  try {
    const targets = extractSelectionTargets(body);
    if (!Array.isArray(value?.items) || value.items.length !== targets.length) return false;
    const actual = new Map(value.items.map((item) => [extractTargetKey(item), item]));
    if (actual.size !== targets.length || targets.some((t) => !actual.has(extractTargetKey(t)))) return false;
    if (!mutation) return true;
    if (body.policy !== EXTRACT_POLICY || !Array.isArray(body.targets) || body.targets.length !== targets.length) return false;
    const versions = new Map(body.targets.map((t) => [extractTargetKey(t), t.expected_version]));
    if (versions.size !== targets.length) return false;
    const rows = expectedExtractSaveRows(body.rows);
    return targets.every((target) => {
      const version = versions.get(extractTargetKey(target)), reply = actual.get(extractTargetKey(target));
      return Number.isInteger(version) && version >= 0 && version <= 2147483646
        && reply.version === version + 1 && reply.policy === EXTRACT_POLICY
        && Array.isArray(reply.rows) && reply.rows.length === rows.length
        && reply.rows.every((row, index) => row && ['compositionSize', 'rank', 'extract', 'dilution']
          .every((field) => row[field] === rows[index][field]));
    });
  } catch { return false; }
}

// Expected write result only: never rewrite an editor draft or normalize a reply.
// Match Volume's source grammar before stripping compatible leading zeroes.
function expectedQuantity(value) {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^[0-9]{1,6}(?:\.[0-9]{1,6})?$/.test(value)) {
    throw new Error('Use ml strings with up to six whole digits and six source decimals, or null for not recorded.');
  }
  const [integer, fraction] = value.split('.');
  return normalizeQuantity((integer.replace(/^0+/, '') || '0') + (fraction === undefined ? '' : `.${fraction}`),
    { maximum: '999999.999999' });
}

export function expectedExtractSaveRows(rows) {
  if (!Array.isArray(rows) || rows.length !== EXTRACT_POSITIONS.length) {
    throw new Error('Supply six ordered Single/Double/Triple pairs.');
  }
  return EXTRACT_POSITIONS.map(([compositionSize, rank], index) => {
    const row = rows[index];
    if (!row || row.compositionSize !== compositionSize || row.rank !== rank) {
      throw new Error('Supply six ordered Single/Double/Triple pairs.');
    }
    return { compositionSize, rank, extract: expectedQuantity(row.extract), dilution: expectedQuantity(row.dilution) };
  });
}
