import { purchaseOrderRequest } from '../auth/adminSession.js';
import { MalformedResponseError, validDate } from './serverPricingRules.js';
import { DOSES } from './serverImmunotherapy.js';
import { pricingReadMessage } from '../auth/pricingReadErrors.js';

export const DOSAGES = DOSES;
const request = (path, options) => purchaseOrderRequest(`/combinations${path}`, options, 'pricing-rules');
const uuid = (v) => typeof v === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const token = (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const integer = (v) => Number.isSafeInteger(v) && v >= 0;
const malformed = () => { throw new MalformedResponseError('combination pricing'); };
const CATEGORY_KEY_RE = /^category-rule-s([1-3])-(both|mix|no-mix)$/;
export const memberKey = (ids) => [...ids].sort().join(',');
export function categoryMemberKey(size, allergenType = 'both') {
  return `category-rule-s${size}-${size === 1 ? allergenType : 'both'}`;
}
export function parseCategoryMemberKey(key) {
  if (typeof key !== 'string') return null;
  const match = CATEGORY_KEY_RE.exec(key);
  if (!match) return null;
  const size = Number(match[1]);
  const allergenType = match[2];
  if (size > 1 && allergenType !== 'both') return null;
  return { size, allergenType };
}
export function isCategoryRule(rev) {
  return Boolean(rev && (!rev.members?.length) && parseCategoryMemberKey(rev.memberKey));
}
export function revisionKey(r) {
  return r?.memberKey || memberKey(r?.memberIds || []);
}
export function formatRuleLabel(r) {
  if (r?.members?.length) return r.members.map((m) => m.name).join(' + ');
  const parsed = parseCategoryMemberKey(r?.memberKey) || { size: r?.ruleSize || 1, allergenType: r?.allergenType || 'both' };
  const sizeText = parsed.size === 1 ? '1 allergen' : `${parsed.size} allergens`;
  const typeText = parsed.size === 1 && parsed.allergenType !== 'both'
    ? ` · ${parsed.allergenType === 'mix' ? 'Mix' : 'No Mix'}` : '';
  return `Category rule (${sizeText}${typeText})`;
}
const scopeKeyFromKey = (body, categoryId, mKey, dosage) => body.categoryScope === 'selected'
  ? `${categoryId}:${dosage}:${mKey}` : body.categoryScope === 'all'
    ? `${categoryId}:${mKey}` : mKey;
const scopeKey = (body, categoryId, ids, dosage) => scopeKeyFromKey(body, categoryId, memberKey(ids), dosage);
const sameList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.join(',') === b.join(',');
const metadata = (page, body) => body.categoryScope !== 'selected'
  || (sameList(page.categoryIds, body.categoryIds) && sameList(page.dosages, body.dosages));
const matchesType = (m, body) => (body.allergenType || 'both') === 'both'
  || m.mix === (body.allergenType === 'mix');
export function exactCombinationRate(value) {
  const input = String(value).trim();
  if (!/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(input)) {
    throw new Error('Enter a nonnegative INR amount with at most two decimals. Blank is unconfigured, not zero.');
  }
  const [whole, fraction = ''] = input.split('.');
  return `${whole}.${fraction.padEnd(2, '0')}`;
}
function member(m) {
  if (!m || !uuid(m.id) || typeof m.name !== 'string' || !m.name.trim()
    || typeof m.mix !== 'boolean' || !integer(m.version) || m.version < 1) malformed();
  return m;
}
function revision(r, categoryId, dosage) {
  if (!r || !uuid(r.id) || r.categoryId !== categoryId || r.dosage !== dosage
    || typeof r.categoryName !== 'string' || !Array.isArray(r.members) || !Array.isArray(r.memberIds)
    || !integer(r.version) || r.version < 1 || !validDate(r.effectiveFrom)
    || typeof r.totalMrp !== 'string' || !/^(?:0|[1-9][0-9]{0,11})\.[0-9]{2}$/.test(r.totalMrp)
    || !uuid(r.actorId) || typeof r.recordedAt !== 'string' || Number.isNaN(Date.parse(r.recordedAt))) malformed();
  const parsedCategory = r.memberKey ? parseCategoryMemberKey(r.memberKey) : null;
  if (parsedCategory) {
    if (r.members.length || r.memberIds.length
      || r.ruleSize !== parsedCategory.size || r.allergenType !== parsedCategory.allergenType) malformed();
    return r;
  }
  if (!r.members.length || r.members.length > 3
    || r.memberIds.join(',') !== memberKey(r.memberIds)
    || new Set(r.memberIds).size !== r.memberIds.length
    || r.members.map(member).map((m) => m.id).join(',') !== r.memberIds.join(',')) malformed();
  return r;
}
export async function combinationCategories(params, signal) {
  const page = await request('/categories', { params, signal });
  if (!Array.isArray(page?.items) || page.items.length > (params.limit || 50)
    || page.items.some((r) => !uuid(r.id) || typeof r.name !== 'string' || !r.name.trim()
      || !['active', 'inactive', 'deleted'].includes(r.status))
    || new Set(page.items.map((r) => r.id)).size !== page.items.length
    || (page.nextOffset !== null && page.nextOffset !== (params.offset || 0) + (params.limit || 50))) malformed();
  return page;
}
export async function pricingScopeCategories(query, offset, signal) {
  const page = await request('/scope-categories', { params: { query, offset, limit: 100 }, signal });
  if (!page || !Array.isArray(page.items) || !integer(page.total)
    || !token(page.catalogueVersion) || page.items.length !== Math.min(100, Math.max(0, page.total - offset))
    || page.nextOffset !== (offset + 100 < page.total ? offset + 100 : null)
    || page.items.some((r) => !uuid(r.id) || typeof r.name !== 'string' || !r.name.trim() || r.status !== 'active')
    || new Set(page.items.map((r) => r.id)).size !== page.items.length) malformed();
  return page;
}
export async function combinationAllergens(id, params, signal) {
  const page = await request(`/allergens/${id}`, { params, signal });
  if (!Array.isArray(page?.items) || !integer(page.total) || page.offset !== params.offset || page.limit !== params.limit
    || page.items.length !== Math.min(params.limit, Math.max(0, page.total - params.offset))) malformed();
  page.items.forEach(member);
  if (new Set(page.items.map((m) => m.id)).size !== page.items.length
    || page.items.some((m) => !matchesType(m, params) || (params.size > 1 && !m.mix))) malformed();
  return page;
}
export async function generateCombinations(body, signal) {
  try {
    return await validatedGeneration(body, signal);
  } catch (cause) {
    if (cause.malformed) {
      // Preserve strict shape/membership/version checks. A malformed successful
      // response is not an empty catalogue and must never supply a save scope.
      cause.message = pricingReadMessage('/combinations/generate', { reason: 'response' });
    }
    throw cause;
  }
}
async function validatedGeneration(body, signal) {
  const bulk = body.categoryScope === 'selected';
  const page = await request(bulk ? '/bulk-generate' : '/generate', { body, signal });
  const all = bulk || body.categoryScope === 'all';
  const doseCount = bulk ? body.dosages.length : 1;
  const expectedCategoryKey = categoryMemberKey(body.size, body.allergenType || 'both');
  // All-category singletons use the same complete-scope evidence and bounds.
  // Either Mix flag is valid at size 1; pairs/triples remain Mix-only below.
  if (!page || !metadata(page, body) || page.categoryId !== body.categoryId || page.categoryScope !== (body.categoryScope || 'single')
    || page.dosage !== body.dosage || page.size !== body.size
    || page.allergenType !== (body.allergenType || 'both')
    || !token(page.eligibilityVersion) || !token(page.scopeVersion) || !integer(page.scopeTotal) || page.scopeTotal > 1000
    || !Array.isArray(page.scopeKeys) || page.scopeKeys.length !== page.scopeTotal
    || new Set(page.scopeKeys).size !== page.scopeKeys.length
    || !page.rowVersions || typeof page.rowVersions !== 'object' || Array.isArray(page.rowVersions)
    || Object.keys(page.rowVersions).length !== page.scopeTotal
    || page.scopeKeys.some((key) => !Object.hasOwn(page.rowVersions, key) || !integer(page.rowVersions[key]))
    || !Array.isArray(page.categories) || page.categories.length > 500
    || page.categories.some((c) => {
      if (!c || !uuid(c.categoryId) || typeof c.categoryName !== 'string' || !c.categoryName.trim()
        || !integer(c.eligibleMembers) || c.eligibleMembers > 500 || !integer(c.ruleCount)) return true;
      if (body.categoryRule && c.eligibleMembers !== 0) return true;
      const exactCount = c.eligibleMembers < body.size ? 0 : body.size === 1 ? c.eligibleMembers
        : body.size === 2 ? c.eligibleMembers * (c.eligibleMembers - 1) / 2
          : c.eligibleMembers * (c.eligibleMembers - 1) * (c.eligibleMembers - 2) / 6;
      const expectedMapped = Boolean(body.categoryRule || (exactCount === 0 && !body.allergenIds));
      const expectedRules = expectedMapped ? doseCount : doseCount * exactCount;
      return Boolean(c.categoryMapped) !== expectedMapped
        || c.skipped !== (c.ruleCount === 0)
        || c.ruleCount !== expectedRules;
    })
    || new Set(page.categories.map((c) => c.categoryId)).size !== page.categories.length
    || (bulk && !sameList(page.categories.map((c) => c.categoryId), body.categoryIds))
    || page.categories.reduce((sum, c) => sum + c.ruleCount, 0) !== page.scopeTotal
    || (all ? page.categories.reduce((sum, c) => sum + c.eligibleMembers, 0) > 500
      : page.categories.length !== 1 || page.categories[0].categoryId !== body.categoryId)
    || page.scopeKeys.some((key) => {
      if (typeof key !== 'string') return true;
      const parts = key.split(':');
      const tail = parts.at(-1);
      if (parts.length !== (bulk ? 3 : all ? 2 : 1) || (all && !page.categories.some((c) => c.categoryId === parts[0]))
        || (bulk && !body.dosages.includes(parts[1]))) return true;
      if (tail === expectedCategoryKey) {
        const cat = all ? page.categories.find((c) => c.categoryId === parts[0]) : page.categories[0];
        return !cat?.categoryMapped;
      }
      if (body.categoryRule) return true;
      const ids = tail.split(',');
      return ids.length !== body.size || ids.some((id) => !uuid(id)) || memberKey(ids) !== tail
        || new Set(ids).size !== body.size || (body.allergenIds && ids.some((id) => !body.allergenIds.includes(id)));
    })
    || !integer(page.total) || page.total > page.scopeTotal || page.offset !== body.offset || page.limit !== body.limit
    || !Array.isArray(page.items) || page.items.length !== Math.min(body.limit, Math.max(0, page.total - body.offset))) malformed();
  page.items.forEach((row) => {
    if (!row) malformed();
    const category = page.categories.find((c) => c.categoryId === row.categoryId);
    if (!category || row.categoryName !== category.categoryName || (bulk && !body.dosages.includes(row.dosage))
      || !Array.isArray(row.members) || !page.scopeKeys.includes(row.key)) malformed();
    if (row.members.length === 0) {
      if (!category.categoryMapped || scopeKeyFromKey(body, row.categoryId, expectedCategoryKey, row.dosage) !== row.key) malformed();
    } else if (body.categoryRule || row.members.length !== body.size
      || scopeKey(body, row.categoryId, row.members.map(member).map((m) => m.id), row.dosage) !== row.key
      || row.members.map((m) => m.id).join(',') !== memberKey(row.members.map((m) => m.id))
      || new Set(row.members.map((m) => m.id)).size !== body.size
      || (body.size > 1 && row.members.some((m) => !m.mix))
      || row.members.some((m) => !matchesType(m, body))
      || (body.allergenIds && row.members.some((m) => !body.allergenIds.includes(m.id)))) malformed();
    if (row.latest) {
      const rev = revision(row.latest, row.categoryId, bulk ? row.dosage : body.dosage);
      if (scopeKeyFromKey(body, row.categoryId, revisionKey(rev), row.dosage) !== row.key
        || rev.version !== page.rowVersions[row.key]) malformed();
    } else if (page.rowVersions[row.key] !== 0) malformed();
  });
  if (all && page.categories.some((c) => page.scopeKeys.filter((key) => key.startsWith(`${c.categoryId}:`)).length !== c.ruleCount)) malformed();
  if (bulk && page.categories.some((c) => body.dosages.some((dosage) =>
    page.scopeKeys.filter((key) => key.startsWith(`${c.categoryId}:${dosage}:`)).length !== c.ruleCount / doseCount))) malformed();
  if (new Set(page.items.map((r) => r.key)).size !== page.items.length) malformed();
  return page;
}
export async function saveCombinationBatch(body, expectedKeys, expectedVersions, owner) {
  const bulk = body.categoryScope === 'selected';
  const expectedCategoryKey = categoryMemberKey(body.size, body.allergenType || 'both');
  const result = await request(bulk ? '/bulk-save' : '/save', { body });
  if (result?.requestId !== body.idempotencyKey || result.categoryId !== body.categoryId || result.dosage !== body.dosage
    || !metadata(result, body) || (result.categoryScope || 'single') !== (body.categoryScope || 'single')
    || result.effectiveFrom !== body.effectiveFrom || result.eligibilityVersion !== body.eligibilityVersion
    || result.scopeVersion !== body.scopeVersion || (result.allergenType || 'both') !== (body.allergenType || 'both')
    || !Array.isArray(result.saved) || result.saved.length !== expectedKeys.length) malformed();
  const edits = new Map(body.edits.map((e) => [e.memberKey || memberKey(e.memberIds), e.totalMrp]));
  result.saved.forEach((row) => {
    revision(row, bulk || body.categoryScope === 'all' ? row.categoryId : body.categoryId, bulk ? row.dosage : body.dosage);
    if (!uuid(row.categoryId) || (bulk && (!body.categoryIds.includes(row.categoryId) || !body.dosages.includes(row.dosage)))) malformed();
    const mKey = revisionKey(row);
    const key = scopeKeyFromKey(body, row.categoryId, mKey, row.dosage);
    if (row.memberIds.length === 0) {
      if (mKey !== expectedCategoryKey) malformed();
    } else if (body.categoryRule || row.memberIds.length !== body.size || (body.size > 1 && row.members.some((m) => !m.mix))
      || row.members.some((m) => !matchesType(m, body))
      || (body.allergenIds && row.memberIds.some((id) => !body.allergenIds.includes(id)))) malformed();
    if (!expectedKeys.includes(key)
      || row.version !== expectedVersions[key] + 1 || row.actorId !== owner
      || row.effectiveFrom !== body.effectiveFrom || row.totalMrp !== (edits.get(key) ?? body.copyRate)) malformed();
  });
  if (new Set(result.saved.map((r) => scopeKeyFromKey(body, r.categoryId, revisionKey(r), r.dosage))).size !== result.saved.length) malformed();
  return result;
}
export async function combinationHistory(id, dosage, key, offset, signal) {
  const page = await request(`/history/${id}`, { params: { dosage, memberKey: key, offset, limit: 25 }, signal });
  if (!Array.isArray(page?.items) || page.items.length > 25 || (page.nextOffset !== null && page.nextOffset !== offset + 25)) malformed();
  page.items.forEach((r) => {
    revision(r, id, dosage);
    if (key && revisionKey(r) !== key) malformed();
  });
  return page;
}

function savedRule(value) {
  const r = value?.latest;
  if (!r || !uuid(r.categoryId) || !DOSAGES.includes(r.dosage)
    || !['active', 'inactive'].includes(value.status) || !integer(value.statusVersion) || value.statusVersion < 1) malformed();
  revision(r, r.categoryId, r.dosage);
  return value;
}
export async function listSavedCombinationRules(params, signal) {
  const page = await request('/rules', { params, signal });
  if (!Array.isArray(page?.items) || !integer(page.total) || !integer(page.filtered)
    || page.filtered > page.total || page.offset !== params.offset || page.limit !== params.limit
    || page.items.length !== Math.min(params.limit, Math.max(0, page.filtered - params.offset))) malformed();
  page.items.forEach((value) => {
    savedRule(value);
    if (params.status !== 'all' && value.status !== params.status) malformed();
  });
  const keys = page.items.map((v) => JSON.stringify([v.latest.categoryId, v.latest.dosage, revisionKey(v.latest)]));
  if (new Set(keys).size !== keys.length) malformed();
  return page;
}
function groupedPage(page, params) {
  if (!Array.isArray(page?.items) || !integer(page.total) || !integer(page.filtered)
    || page.filtered > page.total || page.offset !== params.offset || page.limit !== params.limit
    || page.query !== params.query.trim() || page.status !== params.status
    || page.items.length !== Math.min(params.limit, Math.max(0, page.filtered - params.offset))) malformed();
}
export async function listSavedCombinationGroups(params, signal) {
  const page = await request('/groups', { params, signal });
  groupedPage(page, params);
  if (page.categoryId !== (params.categoryId || null) || page.dosage !== (params.dosage || null)
    || page.allergenId !== (params.allergenId || null)) malformed();
  page.items.forEach((g) => {
    if (!uuid(g.categoryId) || !DOSAGES.includes(g.dosage) || typeof g.categoryName !== 'string'
      || !g.categoryName.trim() || !integer(g.combinationCount) || g.combinationCount < 1
      || (params.categoryId && g.categoryId !== params.categoryId) || (params.dosage && g.dosage !== params.dosage)) malformed();
  });
  const keys = page.items.map((g) => `${g.dosage}:${g.categoryId}`);
  if (new Set(keys).size !== keys.length) malformed();
  return page;
}
export async function savedPricingCategories(query, offset, signal) {
  const limit = 50;
  const page = await request('/saved-categories', { params: { query, offset, limit }, signal });
  if (!page || !Array.isArray(page.items) || !integer(page.total)
    || page.offset !== offset || page.limit !== limit || page.query !== query.trim()
    || page.items.length !== Math.min(limit, Math.max(0, page.total - offset))
    || page.nextOffset !== (offset + limit < page.total ? offset + limit : null)
    || page.items.some((r) => !uuid(r.id) || typeof r.name !== 'string' || !r.name.trim())
    || new Set(page.items.map((r) => r.id)).size !== page.items.length) malformed();
  return page;
}
export async function savedPricingAllergens(query, offset, categoryId, signal) {
  const limit = 50;
  const params = { query, offset, limit, ...(categoryId ? { categoryId } : {}) };
  const page = await request('/saved-allergens', { params, signal });
  if (!page || !Array.isArray(page.items) || !integer(page.total)
    || page.offset !== offset || page.limit !== limit || page.query !== query.trim()
    || page.categoryId !== (categoryId || null)
    || page.items.length !== Math.min(limit, Math.max(0, page.total - offset))
    || page.nextOffset !== (offset + limit < page.total ? offset + limit : null)
    || page.items.some((r) => !uuid(r.id) || typeof r.name !== 'string' || !r.name.trim())
    || new Set(page.items.map((r) => r.id)).size !== page.items.length) malformed();
  return page;
}
export async function getSavedCombinationGroupDetails(categoryId, dosage, params, signal) {
  const page = await request(`/groups/${categoryId}/${dosage}`, { params, signal });
  groupedPage(page, params);
  if (page.categoryId !== categoryId || page.dosage !== dosage
    || page.allergenId !== (params.allergenId || null)) malformed();
  page.items.forEach((value) => {
    savedRule(value);
    if (value.latest.categoryId !== categoryId || value.latest.dosage !== dosage
      || (params.status !== 'all' && value.status !== params.status)
      || (params.allergenId && !value.latest.memberIds.includes(params.allergenId))) malformed();
  });
  if (new Set(page.items.map((r) => revisionKey(r.latest))).size !== page.items.length) malformed();
  return page;
}
export async function getSavedCombinationRule(id, signal) {
  return savedRule(await request(`/rules/${id}`, { signal }));
}
function statusEvent(e) {
  if (!e || !uuid(e.id) || !uuid(e.actorId) || !uuid(e.revisionId)
    || !['active', 'inactive'].includes(e.status) || !integer(e.version) || e.version < 1
    || typeof e.recordedAt !== 'string' || Number.isNaN(Date.parse(e.recordedAt))) malformed();
  return e;
}
export async function changeCombinationRuleStatus(record, body, owner) {
  const result = await request(`/rules/${record.latest.id}/status`, { body });
  savedRule(result?.rule); statusEvent(result?.event);
  const r = result.rule;
  if (result.requestId !== body.idempotencyKey || r.latest.id !== record.latest.id
    || r.latest.categoryId !== record.latest.categoryId || r.latest.dosage !== record.latest.dosage
    || revisionKey(r.latest) !== revisionKey(record.latest)
    || r.latest.totalMrp !== record.latest.totalMrp || r.latest.version !== record.latest.version
    || r.status !== body.status || r.statusVersion !== body.expectedVersion + 1
    || result.event.version !== r.statusVersion || result.event.status !== r.status
    || result.event.actorId !== owner || result.event.revisionId !== r.latest.id) malformed();
  return result;
}
export async function combinationStatusHistory(id, offset, signal) {
  const page = await request(`/rules/${id}/status-history`, { params: { offset, limit: 25 }, signal });
  if (!Array.isArray(page?.items) || page.items.length > 25
    || (page.nextOffset !== null && page.nextOffset !== offset + 25)) malformed();
  page.items.forEach(statusEvent);
  if (new Set(page.items.map((e) => e.id)).size !== page.items.length) malformed();
  return page;
}
