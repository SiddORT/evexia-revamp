import assert from 'node:assert/strict';
import { test } from 'node:test';

const admin = { id: 'synthetic-admin', email: 'admin@example.test', identity_kind: 'super_admin',
  system_role: 'super_admin', permissions: ['admin.access', 'staff.manage', 'roles.manage'] };
const staff = { id: 'synthetic-staff', email: null, identity_kind: 'staff', system_role: null,
  permissions: ['workspace.access', 'zone.view', 'courier.view', 'staff.view', 'role.view'] };
const json = (data, status = 200, reason) => new Response(JSON.stringify(data), {
  status, headers: reason ? { 'X-Session-Reason': reason } : {},
});
const gate = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
let sequence = 0;
async function fixture(t, handler, identity = admin) {
  let locks = Promise.resolve(), current = identity, revision = 0, refreshes = 0;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: {
    request: (_name, work) => { const next = locks.then(work); locks = next.catch(() => {}); return next; },
  } } });
  globalThis.fetch = async (url, options) => {
    const custom = await handler?.(url, options);
    if (custom) return custom;
    if (url.endsWith('/logout')) return new Response(null, { status: 204 });
    if (url.endsWith('/me')) return json(current);
    if (url.endsWith('/refresh')) refreshes++;
    return json({ access_token: `synthetic-${++revision}`, expires_in: 900 });
  };
  const api = await import(`./adminSession.js?recovery=${sequence++}`);
  t.after(() => api.logoutAdmin());
  await api.loginAdmin('synthetic', 'synthetic-password', false);
  return { api, refreshes: () => refreshes, identity: value => { current = value; } };
}

for (const identity of [admin, staff]) {
  test(`${identity.identity_kind}: route verification and concurrent Master reads renew only once`, async t => {
    const seen = [];
    const { api, refreshes } = await fixture(t, (url, options) => {
      if (!url.includes('/admin/')) return;
      seen.push(options.headers.Authorization);
      return json({ items: [] }, options.headers.Authorization === 'Bearer synthetic-1' ? 401 : 200, 'expired');
    }, identity);
    await api.verifySession(false, 'admin');
    await Promise.all([api.zoneRequest(), api.courierRequest(), api.staffRequest(), api.roleRequest()]);
    assert.equal(refreshes(), 1);
    assert.equal(api.getSession().status, 'authenticated');
    assert.ok(seen.includes('Bearer synthetic-2'));
  });
}

for (const transport of ['staffRequest', 'roleRequest', 'courierRequest', 'zoneRequest']) {
  test(`${transport}: delayed old terminal 401 cannot end a renewed session`, async t => {
    const started = gate(), old = gate();
    let reads = 0;
    const { api, refreshes } = await fixture(t, async (url) => {
      if (!url.includes('/admin/')) return;
      if (++reads === 1) { started.resolve(); await old.promise; return json({}, 401, 'invalid'); }
      return json({ items: [] });
    });
    const read = api[transport]();
    await started.promise;
    await api.verifySession(true);
    old.resolve();
    assert.deepEqual(await read, { items: [] });
    assert.equal(refreshes(), 1);
    assert.equal(api.getSession().status, 'authenticated');
    assert.equal(reads, 2);
  });
}

test('local access expiry renews before dispatch without changing session duration', async t => {
  const { api, refreshes } = await fixture(t, url => url.includes('/admin/') ? json({ items: [] }) : undefined);
  const now = Date.now;
  try {
    Date.now = () => now() + 901000;
    await api.courierRequest();
    assert.equal(refreshes(), 1);
    assert.equal(api.getSession().status, 'authenticated');
  } finally { Date.now = now; }
});

test('local access expiry still checks revocation before touching the shared cookie', async t => {
  let revoked = false;
  const { api, refreshes } = await fixture(t, url =>
    revoked && url.endsWith('/me') ? json({}, 401, 'invalid') : undefined);
  const now = Date.now;
  try {
    Date.now = () => now() + 901000;
    revoked = true;
    await api.verifySession();
    assert.equal(api.getSession().status, 'anonymous');
    assert.equal(refreshes(), 0);
  } finally { Date.now = now; }
});

for (const reason of ['invalid', 'replaced']) {
  test(`${reason}: current rejected bearer never restores using the shared cookie`, async t => {
    const { api, refreshes } = await fixture(t, url => url.includes('/admin/') ? json({}, 401, reason) : undefined);
    await assert.rejects(api.courierRequest(), { status: 401 });
    await api.verifySession(true);
    assert.equal(api.getSession().status, 'anonymous');
    assert.equal(refreshes(), 0);
  });
}

test('revoked /me is terminal', async t => {
  let outcome = '';
  const { api, refreshes } = await fixture(t, url =>
    outcome && url.endsWith('/me') ? json({}, 401, outcome) : undefined);
  outcome = 'invalid';
  await api.verifySession(true);
  assert.equal(api.getSession().status, 'anonymous');
  assert.equal(refreshes(), 0);
});

test('expired /me renews and verifies the new bearer before authorizing', async t => {
  let expired = false;
  const { api, refreshes } = await fixture(t, (url, options) =>
    expired && url.endsWith('/me') && options.headers.Authorization === 'Bearer synthetic-1'
      ? json({}, 401, 'expired') : undefined);
  expired = true;
  await api.verifySession(false, 'admin');
  assert.equal(api.getSession().status, 'authenticated');
  assert.equal(refreshes(), 1);
});

test('genuine refresh expiry ends access and prevents further recovery attempts', async t => {
  const { api } = await fixture(t, url => url.endsWith('/refresh') ? json({}, 401) : undefined);
  await api.verifySession(true);
  assert.equal(api.getSession().status, 'anonymous');
  let calls = 0;
  const original = globalThis.fetch;
  globalThis.fetch = (...args) => { calls++; return original(...args); };
  await api.verifySession(true);
  assert.equal(calls, 0);
});

test('transient verification hides authority, retains owner and recovers explicitly', async t => {
  let outage = false;
  const { api } = await fixture(t, url => outage && url.endsWith('/me') ? json({}, 503) : undefined);
  const owner = api.getSession().user;
  outage = true;
  await api.verifySession();
  assert.equal(api.getSession().status, 'renewal-error');
  assert.equal(api.getSession().user, owner);
  await assert.rejects(api.courierRequest(), { status: 401 });
  outage = false;
  await api.verifySession();
  assert.equal(api.getSession().status, 'authenticated');
  assert.equal(api.getSession().user.id, owner.id);
});

test('retry after a transient failure retains bearer evidence of later revocation', async t => {
  let outcome = '';
  const { api, refreshes } = await fixture(t, url =>
    outcome && url.endsWith('/me') ? json({}, outcome === 'outage' ? 503 : 401, 'invalid') : undefined);
  outcome = 'outage';
  await api.verifySession();
  assert.equal(api.getSession().status, 'renewal-error');
  outcome = 'revoked';
  await api.verifySession();
  assert.equal(api.getSession().status, 'anonymous');
  assert.equal(refreshes(), 0);
});

test('refresh with a different cookie owner never publishes that identity', async t => {
  const { api, identity } = await fixture(t);
  const published = [];
  const unsubscribe = api.subscribeSession(() => published.push(api.getSession()));
  identity({ ...admin, id: 'other-synthetic-admin' });
  await api.verifySession(true);
  unsubscribe();
  assert.equal(api.getSession().status, 'anonymous');
  assert.ok(!published.some(s => s.user?.id === 'other-synthetic-admin'));
});

test('permission changes deny a formerly allowed Master without ending valid staff access', async t => {
  const { api, identity } = await fixture(t, undefined, staff);
  identity({ ...staff, permissions: ['workspace.access', 'zone.view'] });
  await api.verifySession();
  await assert.rejects(api.courierRequest(), { status: 403 });
  assert.equal(api.getSession().status, 'authenticated');
});

for (const operation of ['write', 'import', 'download', 'staff search']) {
  test(`${operation} is not replayed after access renewal`, async t => {
    let requests = 0;
    const { api, refreshes } = await fixture(t, url => {
      if (!url.includes('/admin/')) return;
      requests++;
      return json({}, 401, 'expired');
    });
    const work = operation === 'write' ? () => api.courierRequest('', { body: { name: 'Synthetic' } })
      : operation === 'import' ? () => api.courierRequest('/import/review', { file: 'Synthetic CSV' })
      : operation === 'download' ? () => api.courierRequest('/export', { download: true })
      : () => api.staffRequest('/search', { query: 'synthetic', cursor: null, limit: 100 });
    await assert.rejects(work(), { status: 401 });
    assert.equal(requests, 1);
    assert.equal(refreshes(), 1);
    assert.equal(api.getSession().status, 'authenticated');
  });
}

test('persistent directory 401 is bounded without overriding a verified session', async t => {
  let requests = 0;
  const { api, refreshes } = await fixture(t, url => {
    if (!url.includes('/admin/')) return;
    requests++;
    return json({}, 401, 'expired');
  });
  await assert.rejects(api.courierRequest(), { status: 401 });
  assert.equal(requests, 2);
  assert.equal(refreshes(), 1);
  assert.equal(api.getSession().status, 'authenticated');
});

test('logout and same-user re-login defeat a delayed decoded Master body', async t => {
  const started = gate(), body = gate();
  const { api } = await fixture(t, url => url.includes('/admin/') ? {
    ok: true, status: 200, json: () => { started.resolve(); return body.promise; },
  } : undefined);
  const read = api.courierRequest();
  await started.promise;
  await api.logoutAdmin();
  await api.loginAdmin('synthetic', 'synthetic-password', false);
  const rejected = assert.rejects(read, { status: 401 });
  body.resolve({ items: ['previous session private data'] });
  await rejected;
  assert.equal(api.getSession().status, 'authenticated');
});
