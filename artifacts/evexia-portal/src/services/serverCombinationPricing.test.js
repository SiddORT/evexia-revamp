import assert from 'node:assert/strict';
import { test } from 'node:test';

const CAT_A = '00000000-0000-4000-8000-000000000001';
const CAT_B = '00000000-0000-4000-8000-000000000002';
const OWNER = '00000000-0000-4000-8000-000000000099';
const REQ_ID = '00000000-0000-4000-8000-000000000123';
const REV_ID_1 = '00000000-0000-4000-8000-000000000201';
const REV_ID_2 = '00000000-0000-4000-8000-000000000202';
const REV_ID_3 = '00000000-0000-4000-8000-000000000203';
const REV_ID_4 = '00000000-0000-4000-8000-000000000204';
const TOKEN_A = 'a'.repeat(64);
const TOKEN_B = 'b'.repeat(64);

test('Combination pricing client validates single and bulk categoryRule scopes and rejects malformed payloads', async (t) => {
  globalThis.BroadcastChannel = undefined;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request: async (_k, work) => work() } } });
  const user = { id: OWNER, email: 'synthetic@example.test', system_role: 'super_admin', permissions: ['admin.access'] };
  let nextResponse = null;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    if (url.includes('/admin/pricing-rules/combinations')) {
      calls.push({ url, body: options?.body ? JSON.parse(options.body) : null });
      return new Response(JSON.stringify(nextResponse), { status: 200 });
    }
    return new Response(
      url.endsWith('/logout') ? null : JSON.stringify(url.endsWith('/me') ? user : { user, access_token: 't', expires_in: 900 }),
      { status: url.endsWith('/logout') ? 204 : 200 },
    );
  };

  const session = await import('../auth/adminSession.js');
  t.after(() => session.logoutAdmin());
  const svc = await import('./serverCombinationPricing.js');
  await session.loginAdmin(user.email, 'synthetic-password', false);

  // Label helpers
  assert.equal(svc.categoryMemberKey(2, 'both'), 'category-rule-s2-both');
  assert.equal(svc.formatRuleLabel({ memberKey: 'category-rule-s2-both', members: [], ruleSize: 2, allergenType: 'both' }), 'Category rule (2 allergens)');
  assert.equal(svc.formatRuleLabel({ memberKey: 'category-rule-s1-no-mix', members: [], ruleSize: 1, allergenType: 'no-mix' }), 'Category rule (1 allergen · No Mix)');

  // 1. Single-category categoryRule=true generation & save
  const singleBody = {
    categoryId: CAT_A, dosage: 'PD', size: 3, allergenType: 'both', allergenIds: null, categoryRule: true,
    query: '', offset: 0, limit: 25,
  };
  nextResponse = {
    categoryId: CAT_A, categoryScope: 'single', dosage: 'PD', size: 3, allergenType: 'both',
    eligibilityVersion: TOKEN_A, scopeVersion: TOKEN_B, scopeTotal: 1,
    scopeKeys: ['category-rule-s3-both'],
    rowVersions: { 'category-rule-s3-both': 0 },
    categories: [{ categoryId: CAT_A, categoryName: 'Food', eligibleMembers: 0, ruleCount: 1, skipped: false, categoryMapped: true }],
    total: 1, offset: 0, limit: 25,
    items: [{ key: 'category-rule-s3-both', categoryId: CAT_A, categoryName: 'Food', members: [], latest: null }],
  };
  const singlePage = await svc.generateCombinations(singleBody);
  assert.equal(singlePage.scopeTotal, 1);
  assert.equal(calls.at(-1).body.categoryRule, true);

  nextResponse = {
    requestId: REQ_ID, categoryId: CAT_A, categoryScope: 'single', dosage: 'PD', allergenType: 'both',
    effectiveFrom: '2026-05-01', eligibilityVersion: TOKEN_A, scopeVersion: TOKEN_B,
    saved: [{
      id: REV_ID_1, categoryId: CAT_A, categoryName: 'Food', dosage: 'PD',
      memberKey: 'category-rule-s3-both', memberIds: [], members: [], ruleSize: 3, allergenType: 'both',
      totalMrp: '250.00', effectiveFrom: '2026-05-01', version: 1, actorId: OWNER, recordedAt: '2026-05-01T00:00:00Z',
    }],
  };
  const singleSaved = await svc.saveCombinationBatch({
    categoryId: CAT_A, dosage: 'PD', size: 3, allergenType: 'both', allergenIds: null, categoryRule: true,
    eligibilityVersion: TOKEN_A, scopeVersion: TOKEN_B, effectiveFrom: '2026-05-01',
    copyRate: '250.00', edits: [], idempotencyKey: REQ_ID,
  }, ['category-rule-s3-both'], { 'category-rule-s3-both': 0 }, OWNER);
  assert.equal(singleSaved.saved.length, 1);

  // 2. Bulk multi-category & multi-dosage categoryRule=true generation & save
  const bulkKeys = [
    `${CAT_A}:DD:category-rule-s2-both`,
    `${CAT_A}:PD:category-rule-s2-both`,
    `${CAT_B}:DD:category-rule-s2-both`,
    `${CAT_B}:PD:category-rule-s2-both`,
  ];
  const bulkVersions = Object.fromEntries(bulkKeys.map((k) => [k, 0]));
  const bulkBody = {
    categoryScope: 'selected', categoryId: null, dosage: null, allergenIds: null,
    categoryIds: [CAT_A, CAT_B], dosages: ['DD', 'PD'], size: 2, allergenType: 'both', categoryRule: true,
    query: '', offset: 0, limit: 25,
  };
  nextResponse = {
    categoryId: null, categoryScope: 'selected', dosage: null, categoryIds: [CAT_A, CAT_B], dosages: ['DD', 'PD'],
    size: 2, allergenType: 'both', eligibilityVersion: TOKEN_A, scopeVersion: TOKEN_B,
    scopeTotal: 4, scopeKeys: bulkKeys, rowVersions: bulkVersions,
    categories: [
      { categoryId: CAT_A, categoryName: 'Food', eligibleMembers: 0, ruleCount: 2, skipped: false, categoryMapped: true },
      { categoryId: CAT_B, categoryName: 'Pollens', eligibleMembers: 0, ruleCount: 2, skipped: false, categoryMapped: true },
    ],
    total: 4, offset: 0, limit: 25,
    items: [
      { key: bulkKeys[0], categoryId: CAT_A, dosage: 'DD', categoryName: 'Food', members: [], latest: null },
      { key: bulkKeys[1], categoryId: CAT_A, dosage: 'PD', categoryName: 'Food', members: [], latest: null },
      { key: bulkKeys[2], categoryId: CAT_B, dosage: 'DD', categoryName: 'Pollens', members: [], latest: null },
      { key: bulkKeys[3], categoryId: CAT_B, dosage: 'PD', categoryName: 'Pollens', members: [], latest: null },
    ],
  };
  const bulkPage = await svc.generateCombinations(bulkBody);
  assert.equal(bulkPage.scopeTotal, 4);
  assert.match(calls.at(-1).url, /\/bulk-generate$/);

  nextResponse = {
    requestId: REQ_ID, categoryId: null, categoryScope: 'selected', dosage: null,
    categoryIds: [CAT_A, CAT_B], dosages: ['DD', 'PD'], allergenType: 'both',
    effectiveFrom: '2026-05-01', eligibilityVersion: TOKEN_A, scopeVersion: TOKEN_B,
    saved: [
      [REV_ID_1, CAT_A, 'Food', 'DD'],
      [REV_ID_2, CAT_A, 'Food', 'PD'],
      [REV_ID_3, CAT_B, 'Pollens', 'DD'],
      [REV_ID_4, CAT_B, 'Pollens', 'PD'],
    ].map(([id, categoryId, categoryName, dosage]) => ({
      id, categoryId, categoryName, dosage,
      memberKey: 'category-rule-s2-both', memberIds: [], members: [], ruleSize: 2, allergenType: 'both',
      totalMrp: '195.00', effectiveFrom: '2026-05-01', version: 1, actorId: OWNER, recordedAt: '2026-05-01T00:00:00Z',
    })),
  };
  const bulkSaved = await svc.saveCombinationBatch({
    categoryScope: 'selected', categoryId: null, dosage: null, allergenIds: null,
    categoryIds: [CAT_A, CAT_B], dosages: ['DD', 'PD'], size: 2, allergenType: 'both', categoryRule: true,
    eligibilityVersion: TOKEN_A, scopeVersion: TOKEN_B, effectiveFrom: '2026-05-01',
    copyRate: '195.00', edits: [], idempotencyKey: REQ_ID,
  }, bulkKeys, bulkVersions, OWNER);
  assert.equal(bulkSaved.saved.length, 4);
  assert.match(calls.at(-1).url, /\/bulk-save$/);

  // 3. Reject malformed categoryRule response with non-zero eligibleMembers
  nextResponse = {
    categoryId: CAT_A, categoryScope: 'single', dosage: 'PD', size: 3, allergenType: 'both',
    eligibilityVersion: TOKEN_A, scopeVersion: TOKEN_B, scopeTotal: 1,
    scopeKeys: ['category-rule-s3-both'],
    rowVersions: { 'category-rule-s3-both': 0 },
    categories: [{ categoryId: CAT_A, categoryName: 'Food', eligibleMembers: 5, ruleCount: 1, skipped: false, categoryMapped: true }],
    total: 1, offset: 0, limit: 25,
    items: [{ key: 'category-rule-s3-both', categoryId: CAT_A, categoryName: 'Food', members: [], latest: null }],
  };
  await assert.rejects(() => svc.generateCombinations(singleBody), (err) => Boolean(err.malformed));
});
