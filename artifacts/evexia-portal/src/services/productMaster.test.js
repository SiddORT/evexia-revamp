import assert from 'node:assert/strict';
import { test } from 'node:test';

test('Product member transport distinguishes failures, validates pages and preserves IDs', async (t) => {
  globalThis.BroadcastChannel = undefined;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request: async (_key, work) => work() } } });
  const user = { id: 'synthetic-product-admin', email: 'product@example.test', system_role: 'super_admin', permissions: ['admin.access'] };
  const item = { id: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', name: 'Saved pollen · 1:100', version: 1, unit: 'procurement quantity units' };
  let mode = 'ok';
  const calls = [];
  globalThis.fetch = async (url, options) => {
    if (!url.includes('/admin/products') && !url.includes('/admin/purchase-orders')) {
      return new Response(url.endsWith('/logout') ? null : JSON.stringify(url.endsWith('/me') ? user : { access_token: 'synthetic', expires_in: 900 }), { status: url.endsWith('/logout') ? 204 : 200 });
    }
    calls.push({ url, options });
    if (mode === 'network') throw new Error('PRIVATE_PROVIDER_DETAIL');
    if (mode === 'html') return new Response('<html>PRIVATE_PROVIDER_DETAIL</html>', { status: 502 });
    if (mode === 'bad-json') return new Response('<html>PRIVATE_PROVIDER_DETAIL</html>');
    if (typeof mode === 'number') return Response.json({ error: { code: mode === 503 ? 'inventory_unavailable' : 'PRIVATE_CODE', message: 'PRIVATE_PROVIDER_DETAIL' } }, { status: mode });
    const p = new URL(url, 'https://test.invalid').searchParams;
    return Response.json(mode === 'malformed' ? { items: [] }
      : { items: mode === 'empty' ? [] : [item], offset: Number(p.get('offset') || 0), limit: Number(p.get('limit') || 25), filtered: mode === 'empty' ? 0 : 51 });
  };
  const auth = await import('../auth/adminSession.js');
  t.after(() => auth.logoutAdmin());
  await auth.loginAdmin(user.email, 'synthetic-password', false);
  const { listMemberReferences } = await import('./productMaster.js');
  const result = await listMemberReferences('allergens', { query: 'pollen', limit: 50, offset: 50 });
  assert.equal(result.items[0].id, item.id);
  assert.match(calls.at(-1).url, /\/products\/references\?query=pollen&limit=50&offset=50$/);
  assert.equal(calls.at(-1).options.method, 'GET');
  for (mode of ['network', 'html', 'bad-json', 'malformed', 403, 404, 422, 429, 500, 503]) {
    await assert.rejects(listMemberReferences('allergens', {}), (error) => {
      assert.match(error.message, /Product|inventory/);
      assert.doesNotMatch(error.message, /purchase order|PRIVATE_/i);
      assert.match(error.message, /Retry/);
      return true;
    });
  }
  mode = 'empty';
  assert.deepEqual((await listMemberReferences('allergens', {})).items, []);
  mode = 'ok';
  assert.equal((await listMemberReferences('allergens', {})).items[0].name, item.name);
  // Do not alter the shared Purchase Order resource's failure wording.
  mode = 'network';
  await assert.rejects(auth.purchaseOrderRequest(), /Unable to load purchase orders/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(listMemberReferences('allergens', {}, controller.signal), { name: 'AbortError' });
});
