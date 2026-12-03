import { test, expect } from '@playwright/test';
import { staffDesignation } from './helpers/staffDesignation.mjs';

if (process.env.EVEXIA_CHROMIUM_PATH) test.use({ launchOptions: { executablePath: process.env.EVEXIA_CHROMIUM_PATH, args: ['--no-sandbox'] } });
const base = () => process.env.EVEXIA_PREVIEW_BASE_URL.replace(/\/$/, '');

async function login(page, identifier, password) {
  await page.goto(`${base()}/admin/login`);
  await page.getByLabel('Email or Employee Code').fill(identifier);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByTestId('button-submit-login').click();
  await expect(page.getByTestId('button-admin-profile')).toBeVisible();
}

async function renewAndNavigate(page) {
  await page.evaluate(async () => {
    const auth = await import('/src/auth/adminSession.js');
    await auth.verifySession(true);
    if (auth.getSession().status !== 'authenticated') throw Error('Renewal failed');
  });
  await page.goto(`${base()}/admin/masters/zones`);
  await expect(page.getByTestId('button-admin-profile')).toBeVisible();
  await expect(page.getByTestId('admin-session-content')).toBeVisible();
}

for (const kind of ['Super Admin', 'staff']) {
  test(`${kind} independent browsers keep Master access after login, renewal and isolated logout`, async ({ page, browser }, testInfo) => {
    test.setTimeout(120000);
    await login(page, 'EVX-001', process.env.EVEXIA_TEST_ADMIN_PASSWORD);
    let identifier = 'EVX-001', password = process.env.EVEXIA_TEST_ADMIN_PASSWORD;
    if (kind === 'staff') {
      const designation_id = await staffDesignation(page);
      const credentials = await page.evaluate(async (designation_id) => {
        const suffix = crypto.randomUUID().slice(0, 8);
        const roles = await import('/src/services/rolePermissions.js');
        const staff = await import('/src/services/staff.js');
        const role = await roles.createRole({ name: `Concurrent clerk ${suffix}`, description: 'Synthetic session test' });
        await roles.setRolePermissions(role.id, ['zone.view'], role.version);
        const made = await staff.createStaff({
          name: `Concurrent staff ${suffix}`, email: `concurrent-${suffix}@example.com`,
          phone: '9876543210', dialCountry: 'IN', status: 'active',
          custom_role_id: role.id, designation_id, employeeCode: null,
          dateOfJoining: '2025-01-05', initialPassword: 'Synthetic concurrent clerk password 91!',
        });
        await staff.setStaffAccess(made.record, { customRoleId: role.id, loginEnabled: true });
        return { identifier: made.record.email, password: made.initial_password };
      }, designation_id);
      ({ identifier, password } = credentials);
      await page.evaluate(async () => (await import('/src/auth/adminSession.js')).logoutAdmin());
      await login(page, identifier, password);
    }
    const otherContext = await browser.newContext();
    try {
      const other = await otherContext.newPage();
      await login(other, identifier, password);
      await renewAndNavigate(page);
      await renewAndNavigate(other);
      await page.screenshot({ path: testInfo.outputPath('first-browser-master.png') });
      await other.screenshot({ path: testInfo.outputPath('second-browser-master.png') });
      await page.evaluate(async () => (await import('/src/auth/adminSession.js')).logoutAdmin());
      await renewAndNavigate(other);
      // Tabs in one cookie context remain coupled, even though devices are independent.
      const sharedTab = await otherContext.newPage();
      await sharedTab.goto(`${base()}/admin/masters/zones`);
      await expect(sharedTab.getByTestId('button-admin-profile')).toBeVisible();
      await other.evaluate(async () => (await import('/src/auth/adminSession.js')).logoutAdmin());
      await expect(sharedTab.getByTestId('admin-session-content')).toBeHidden();
    } finally { await otherContext.close(); }
  });
}
