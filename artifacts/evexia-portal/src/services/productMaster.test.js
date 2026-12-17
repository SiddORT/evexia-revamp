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

test('Product Master save-outcome copy and journaled definite vs ambiguous rejections', async (t) => {
  globalThis.BroadcastChannel = undefined;
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  let events = 0;
  globalThis.window = { dispatchEvent: () => { events += 1; return true; } };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request: async (_key, work) => work() } } });
  const user = { id: 'synthetic-product-admin', email: 'product@example.test', system_role: 'super_admin', permissions: ['admin.access'] };
  let responder = async () => Response.json({ items: [], filtered: 0 });
  globalThis.fetch = async (url, options) => {
    if (!url.includes('/admin/products')) {
      return new Response(url.endsWith('/logout') ? null : JSON.stringify(url.endsWith('/me') ? user : { access_token: 'synthetic', expires_in: 900 }), { status: url.endsWith('/logout') ? 204 : 200 });
    }
    return responder(url, options);
  };
  const auth = await import('../auth/adminSession.js');
  t.after(async () => {
    await auth.logoutAdmin();
    delete globalThis.localStorage;
    delete globalThis.window;
  });
  await auth.loginAdmin(user.email, 'synthetic-password', false);
  const { createProduct, journaled, listProducts, newKey, pendingProduct, reconcileKey } = await import('./productMaster.js');

  // Product Master read failure uses Product Master copy, not Purchase Order copy.
  responder = async () => { throw new Error('network down'); };
  await assert.rejects(listProducts({}), (err) => {
    assert.match(err.message, /Unable to load Product Master data/);
    assert.doesNotMatch(err.message, /purchase order|reviewed order/i);
    return true;
  });

  // Definite 4xx rejections clear the pending lock and are not marked uncertain.
  const definiteCases = [
    { status: 422, code: 'validation_error', message: 'Check the highlighted fields.' },
    { status: 409, code: 'product_duplicate', message: 'A live product already uses this name, including inactive products.' },
    { status: 409, code: 'product_stale', message: 'Product changed. Your draft is preserved; review the current version.' },
    { status: 403, code: 'forbidden', message: 'Forbidden' },
  ];
  for (const c of definiteCases) {
    const key = newKey();
    responder = async () => Response.json({ error: { code: c.code, message: c.message } }, { status: c.status });
    await assert.rejects(journaled(key, () => createProduct({ idempotencyKey: key, name: 'Combo' })), (err) => {
      assert.equal(err.status, c.status);
      assert.notEqual(err.uncertain, true);
      assert.doesNotMatch(err.message, /reviewed order|purchase order/i);
      return true;
    });
    assert.equal(pendingProduct(), null, `pending lock should clear on definite ${c.status}/${c.code}`);
  }

  // Truly ambiguous failures keep the pending lock until reconciled.
  const ambiguousCases = [
    { label: 'network', fn: async () => { throw new Error('connection reset'); }, checkCopy: true },
    { label: '500', fn: async () => Response.json({ error: { code: 'internal', message: 'boom' } }, { status: 500 }), checkCopy: true },
    { label: '503', fn: async () => Response.json({ error: { code: 'unavailable', message: 'down' } }, { status: 503 }), checkCopy: true },
    { label: '401', fn: async () => Response.json({ error: { code: 'unauthorized', message: 'expired' } }, { status: 401 }), checkCopy: false },
    { label: '408', fn: async () => Response.json({ error: { code: 'timeout', message: 'Request timeout' } }, { status: 408 }), checkCopy: false },
    { label: '429', fn: async () => Response.json({ error: { code: 'rate_limit', message: 'Too many requests' } }, { status: 429 }), checkCopy: false },
    { label: 'product_retry', fn: async () => Response.json({ error: { code: 'product_retry', message: 'This request identity is closed or conflicts. Reconcile before another save.' } }, { status: 409 }), checkCopy: false },
    { label: 'product_retry_owner', fn: async () => Response.json({ error: { code: 'product_retry_owner', message: 'Request belongs to a different actor.' } }, { status: 403 }), checkCopy: false },
  ];
  for (const c of ambiguousCases) {
    const key = newKey();
    responder = c.fn;
    await assert.rejects(journaled(key, () => createProduct({ idempotencyKey: key, name: 'Combo' })), (err) => {
      assert.equal(err.uncertain, true, `${c.label} should stay uncertain`);
      assert.doesNotMatch(err.message, /reviewed order|purchase order/i);
      if (c.checkCopy) assert.match(err.message, /Product Master save outcome is unconfirmed/);
      return true;
    });
    assert.equal(pendingProduct()?.key, key, `${c.label} should keep pending lock`);

    // Reconciling a not_committed save clears the pending lock.
    responder = async () => Response.json({ state: 'not_committed', result: null });
    const reconciled = await reconcileKey(key);
    assert.equal(reconciled.state, 'not_committed');
    assert.equal(pendingProduct(), null, `${c.label} should clear after not_committed reconciliation`);
  }
  assert.ok(events > 0, 'pending state changes should notify listeners');
});
