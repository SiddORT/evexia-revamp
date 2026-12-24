import assert from 'node:assert/strict';
import { test } from 'node:test';

const uuid = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const portals = {
  admin: { login: 'loginAdmin', user: { id: 'synthetic-admin', identity_kind: 'super_admin', system_role: 'super_admin', email: 'admin@example.test', permissions: ['admin.access'] } },
  staff: { login: 'loginAdmin', user: { id: 'synthetic-staff', identity_kind: 'staff', system_role: null, permissions: ['workspace.access', 'zone.view'] } },
  mr: { login: 'loginMr', user: { id: 'synthetic-mr', identity_kind: 'mr', system_role: 'mr', mr_id: uuid, permissions: [] } },
  doctor: { login: 'loginDoctor', user: { id: 'synthetic-doctor', identity_kind: 'doctor', system_role: 'doctor', doctor_id: uuid, email: 'doctor@example.test', display_name: 'Synthetic Doctor', doctor_number: 'DOC-1', permissions: [] } },
};
const json = (data, status = 200, reason) => new Response(status === 204 ? null : JSON.stringify(data), {
  status, headers: reason ? { 'X-Session-Reason': reason } : {},
});
const flush = async () => { for (let i = 0; i < 20; i += 1) await new Promise(setImmediate); };
const gate = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
let sequence = 0;

// Synthetic server and a mocked wall clock/timers; no listener, cookie or account is real.
async function fixture(t, portal, { lifetime = 2700 } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const events = {};
  const target = { addEventListener: (name, work) => { events[name] = work; }, hidden: false };
  globalThis.window = target;
  globalThis.document = target;
  globalThis.BroadcastChannel = undefined;
  let locks = Promise.resolve();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: {
    request: (_name, work) => { const next = locks.then(work); locks = next.catch(() => {}); return next; },
  } } });
  const server = { user: portals[portal].user, issued: 0, refreshes: 0, override: null };
  globalThis.fetch = async (url, options) => {
    const custom = await server.override?.(url, options);
    if (custom) return custom;
    if (url.endsWith('/logout')) return json(null, 204);
    if (url.endsWith('/me')) return json(server.user);
    if (url.endsWith('/refresh')) server.refreshes += 1;
    return json({ access_token: `synthetic-${++server.issued}`, expires_in: lifetime });
  };
  const api = await import(`./adminSession.js?renewal=${sequence++}`);
  t.after(async () => { server.override = null; await api.logoutAdmin(); delete globalThis.window; delete globalThis.document; });
  await api[portals[portal].login]('synthetic', 'synthetic-password', false);
  const statuses = [];
  api.subscribeSession(() => statuses.push(api.getSession().status));
  const advance = async (seconds) => {
    for (let i = 0; i < seconds; i += 1) { t.mock.timers.tick(1000); await flush(); }
  };
  // A sleeping computer: the wall clock moves but no timer runs until wake.
  const sleep = async (seconds) => { t.mock.timers.setTime(Date.now() + seconds * 1000); };
  return { api, server, statuses, advance, sleep, events };
}

for (const portal of Object.keys(portals)) {
  test(`${portal}: renews before expiry without publishing any session change`, async (t) => {
    const { api, server, statuses, advance } = await fixture(t, portal);
    const user = api.getSession().user;
    await advance(2399);
    assert.equal(server.refreshes, 0);
    await advance(2);
    assert.equal(server.refreshes, 1);
    await advance(2400);
    assert.equal(server.refreshes, 2);
    assert.equal(api.getSession().user, user);
    assert.deepEqual(statuses, []);
  });

  test(`${portal}: the one-minute lifetime renews early and repeatedly`, async (t) => {
    const { server, statuses, advance } = await fixture(t, portal, { lifetime: 60 });
    await advance(44);
    assert.equal(server.refreshes, 0);
    await advance(2);
    assert.equal(server.refreshes, 1);
    await advance(90);
    assert.equal(server.refreshes, 3);
    assert.deepEqual(statuses, []);
  });

  test(`${portal}: a temporary failure stays usable and is retried`, async (t) => {
    const { api, server, statuses, advance } = await fixture(t, portal);
    let failures = 2;
    server.override = (url) => {
      if (url.endsWith('/refresh') && failures-- > 0) return json({}, 503);
      return null;
    };
    await advance(2500);
    assert.equal(server.refreshes, 1);
    assert.equal(api.getSession().status, 'authenticated');
    assert.deepEqual(statuses, []);
  });

  test(`${portal}: retries are bounded and the workspace locks once the token expires`, async (t) => {
    const { api, server, statuses, advance } = await fixture(t, portal);
    let attempts = 0;
    server.override = (url) => {
      if (!url.endsWith('/refresh')) return null;
      attempts += 1;
      throw new Error('synthetic outage');
    };
    await advance(2699);
    assert.equal(attempts, 4);
    assert.equal(api.getSession().status, 'authenticated');
    assert.deepEqual(statuses, []);
    await advance(2);
    assert.deepEqual(statuses, ['renewing', 'renewal-error']);
    await advance(600);
    assert.equal(attempts, 5);
    server.override = null;
    await api.verifySession(false, portal === 'staff' ? 'admin' : portal);
    assert.equal(api.getSession().status, 'authenticated');
    statuses.length = 0;
    await advance(2401);
    assert.equal(server.refreshes, 2);
    assert.deepEqual(statuses, []);
  });

  for (const [name, path, status, reason, message] of [
    ['replaced session', '/me', 401, 'replaced', /signed in elsewhere/],
    ['revoked session', '/me', 401, 'invalid', /session has expired/],
    ['expired session', '/refresh', 401, undefined, /session has expired/],
    ['removed access', '/me', 403, undefined, /no longer has access/],
  ]) {
    test(`${portal}: ${name} locks immediately during background renewal`, async (t) => {
      const { api, server, advance } = await fixture(t, portal);
      server.override = (url) => (url.endsWith(path) ? json({}, status, reason) : null);
      await advance(2401);
      assert.equal(api.getSession().status, 'anonymous');
      assert.equal(api.getSession().user, null);
      assert.match(api.getSession().message, message);
      // A known replaced or revoked bearer never touches the shared cookie.
      if (path === '/me') assert.equal(server.refreshes, 0);
    });
  }

  for (const via of ['timer', 'focus', 'visibilitychange']) {
    test(`${portal}: expired after sleep blocks until renewed (${via})`, async (t) => {
      const { api, server, statuses, advance, sleep, events } = await fixture(t, portal);
      const held = gate();
      server.override = async (url) => { if (url.endsWith('/refresh')) await held.promise; return null; };
      await sleep(3000);
      if (via === 'timer') await advance(10);
      else { events[via](); await flush(); }
      assert.equal(api.getSession().status, 'renewing');
      held.resolve();
      await flush();
      assert.equal(api.getSession().status, 'authenticated');
      assert.deepEqual(statuses, ['renewing', 'authenticated']);
      assert.equal(server.refreshes, 1);
    });
  }

  test(`${portal}: a returning tab close to expiry renews in the background`, async (t) => {
    const { server, statuses, sleep, events } = await fixture(t, portal);
    await sleep(1000);
    events.focus(); await flush();
    assert.equal(server.refreshes, 0);
    await sleep(1500);
    events.focus(); events.visibilitychange(); await flush();
    assert.equal(server.refreshes, 1);
    assert.deepEqual(statuses, []);
  });
}

test('changed saved permissions are published without a blocking state', async (t) => {
  const { api, server, statuses, advance } = await fixture(t, 'staff');
  server.user = { ...server.user, permissions: ['workspace.access'] };
  await advance(2401);
  assert.deepEqual(statuses, ['authenticated']);
  assert.deepEqual(api.getSession().user.permissions, ['workspace.access']);
});

test('a different owner after renewal locks the workspace', async (t) => {
  const { api, server, advance } = await fixture(t, 'admin');
  server.override = (url, options) => (url.endsWith('/me') && options.headers.Authorization !== 'Bearer synthetic-1'
    ? json({ ...portals.admin.user, id: 'synthetic-other' }) : null);
  await advance(2401);
  assert.equal(api.getSession().status, 'anonymous');
  assert.match(api.getSession().message, /session changed/);
});

test('requests stay usable while renewal runs and one started before it still completes', async (t) => {
  const { api, server, statuses, advance } = await fixture(t, 'admin');
  const renewing = gate(), reading = gate();
  const bearers = [];
  server.override = async (url, options) => {
    if (url.endsWith('/refresh')) await renewing.promise;
    if (!url.includes('/admin/zones')) return null;
    bearers.push(options.headers.Authorization);
    if (bearers.length === 1) await reading.promise;
    return json({ items: [] });
  };
  const early = api.zoneRequest();
  await advance(2401);
  assert.deepEqual(await api.zoneRequest(), { items: [] });
  renewing.resolve();
  await flush();
  reading.resolve();
  assert.deepEqual(await early, { items: [] });
  assert.deepEqual(await api.zoneRequest(), { items: [] });
  assert.deepEqual(bearers, ['Bearer synthetic-1', 'Bearer synthetic-1', 'Bearer synthetic-2']);
  assert.deepEqual(statuses, []);
});

test('expiry during a slow background renewal blocks and does not rotate twice', async (t) => {
  const { api, server, statuses, advance } = await fixture(t, 'admin');
  const held = gate();
  server.override = async (url) => { if (url.endsWith('/refresh')) await held.promise; return null; };
  await advance(2710);
  assert.equal(api.getSession().status, 'renewing');
  held.resolve();
  await flush();
  assert.equal(api.getSession().status, 'authenticated');
  assert.equal(server.refreshes, 1);
  assert.deepEqual(statuses, ['renewing', 'authenticated']);
});

test('logout defeats a late background renewal', async (t) => {
  const { api, server, advance } = await fixture(t, 'admin');
  const held = gate();
  server.override = async (url) => { if (url.endsWith('/refresh')) await held.promise; return null; };
  await advance(2401);
  const leaving = api.logoutAdmin();
  held.resolve();
  assert.equal(await leaving, true);
  await flush();
  assert.equal(api.getSession().status, 'anonymous');
  await advance(3000);
  assert.equal(server.refreshes, 1);
});
