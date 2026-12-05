import { test, expect } from '@playwright/test';

// Frontend-only presentation fixtures: every API request is intercepted and no
// real account, cookie, database or backend authorization is exercised here.
test.use({ launchOptions: { executablePath: process.env.EVEXIA_CHROMIUM_PATH || '/repl/tools/bin/chromium',
  args: ['--no-sandbox'] } });
const base = () => {
  const value = process.env.EVEXIA_MASTER_FIXTURE_URL;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(value || '')) throw Error('Use the isolated Master fixture runner.');
  return value;
};
const administrator = { id: 'synthetic-admin', email: 'admin@example.test', username: 'EVX-999',
  identity_kind: 'super_admin', system_role: 'super_admin',
  permissions: ['admin.access', 'staff.manage', 'roles.manage'] };
const staff = { id: 'synthetic-staff', email: null, username: 'EVX-998',
  identity_kind: 'staff', system_role: null, staff_name: 'Synthetic Clerk',
  permissions: ['workspace.access', 'zone.view', 'courier.view', 'courier.add'] };

async function fixture(page, identity = administrator) {
  const state = { identity, refreshes: 0, unavailable: false, revoked: false, gate: null, writes: 0,
    expireReads: false, unexpected: [] };
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const respond = (body, status = 200, reason) => route.fulfill({ status, json: body,
      headers: reason ? { 'X-Session-Reason': reason } : {} });
    if (path === '/api/v1/portal/resolve') return respond({ role: null });
    if (path === '/api/v1/notifications' && request.method() === 'GET') return respond({ items: [], unreadCount: 0 });
    if (path === '/api/v1/auth/logout') return route.fulfill({ status: 204 });
    if (path === '/api/v1/auth/me') {
      if (state.unavailable) return respond({}, 503);
      if (state.revoked) return respond({}, 401, 'invalid');
      return respond(state.identity);
    }
    if (path === '/api/v1/auth/refresh' || path === '/api/v1/auth/login') {
      if (path.endsWith('/refresh')) state.refreshes++;
      if (state.gate) await state.gate;
      return respond({ access_token: `synthetic-${state.refreshes}`, expires_in: 900 });
    }
    if (path === '/api/v1/admin/reporting/activity') return route.fulfill({ status: 204 });
    if (['/api/v1/admin/zones', '/api/v1/admin/courier-partners'].includes(path) && request.method() === 'GET') {
      if (state.expireReads && request.headers().authorization === 'Bearer synthetic-0') return respond({}, 401, 'expired');
      return respond({ items: [], total: 0, filtered: 0 });
    }
    // Fail closed; never forward an unrecognized request to a configured API.
    if (request.method() !== 'GET') state.writes++;
    state.unexpected.push(`${request.method()} ${path}`);
    return respond({}, 503);
  });
  await page.goto(`${base()}/admin/login`);
  await page.evaluate(async () => {
    const auth = await import('/src/auth/adminSession.js');
    await auth.loginAdmin('synthetic-only', 'synthetic-fixture-only', false);
    history.pushState({}, '', '/admin/masters/courier-partners');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByTestId('button-admin-profile')).toBeVisible();
  await expect(page.getByTestId('text-courier-partner-count')).toContainText('0');
  return state;
}

for (const identity of [administrator, staff]) {
  test(`${identity.identity_kind} navigates Master pages through access expiry without credentials`, async ({ page }) => {
    const state = await fixture(page, identity);
    state.expireReads = true;
    await page.getByTestId('link-admin-zones').click();
    await expect(page.getByTestId('admin-session-content')).toBeVisible();
    await expect(page.getByTestId('status-zones-empty')).toBeVisible();
    await page.locator('a[href="/admin/masters/courier-partners"]').click();
    await expect(page.getByTestId('text-courier-partner-count')).toContainText('0');
    await expect(page.getByTestId('button-add-courier-partner')).toBeVisible();
    expect(state.refreshes).toBe(1);
    await expect(page.locator('#draft-signin-password')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Go to login' })).toHaveCount(0);
    expect(state.writes).toBe(0);
    expect(state.unexpected).toEqual([]);
  });
}

test('Courier draft remains mounted, hidden and inert through temporary failures and same-owner recovery', async ({ page }, testInfo) => {
  const state = await fixture(page);
  await page.getByTestId('button-add-courier-partner').click();
  const input = page.getByLabel('Courier partner name *');
  await input.fill('Synthetic retained draft');
  await page.evaluate(() => { window.fixtureDraftNode = document.getElementById('courier-partner-name'); });
  let release;
  state.gate = new Promise(resolve => { release = resolve; });
  const renewal = page.evaluate(async () => (await import('/src/auth/adminSession.js')).verifySession(true));
  await expect(page.getByTestId('admin-session-content')).toBeHidden();
  await expect(page.getByTestId('admin-session-content')).toHaveAttribute('inert', '');
  await expect(input).toHaveValue('Synthetic retained draft');
  release();
  await renewal;
  state.gate = null;
  await expect(input).toBeVisible();
  state.unavailable = true;
  await page.evaluate(async () => (await import('/src/auth/adminSession.js')).verifySession());
  await expect(page.getByRole('heading', { name: 'Unable to verify access' })).toBeVisible();
  await expect(input).toBeHidden();
  await expect(input).toHaveValue('Synthetic retained draft');
  await expect(page.getByTestId('admin-session-content')).toHaveAttribute('inert', '');
  await page.screenshot({ path: testInfo.outputPath('temporary-verification-hidden-draft.png') });
  state.unavailable = false;
  await page.getByRole('button', { name: 'Retry session verification' }).click();
  await expect(input).toBeVisible();
  expect(await page.evaluate(() => window.fixtureDraftNode === document.getElementById('courier-partner-name'))).toBe(true);
  await expect(page.getByTestId('text-courier-partner-count')).toContainText('0');
  state.revoked = true;
  const before = state.refreshes;
  await page.evaluate(async () => (await import('/src/auth/adminSession.js')).verifySession(true));
  await expect(page.getByRole('heading', { name: 'Session ended. Please log in again.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Go to login' })).toBeVisible();
  await expect(page.locator('#draft-signin-password')).toHaveCount(0);
  await expect(input).toBeHidden();
  expect(state.refreshes).toBe(before);
  await page.screenshot({ path: testInfo.outputPath('ended-session-explicit-login.png') });
  expect(state.writes).toBe(0);
  expect(state.unexpected).toEqual([]);
});
