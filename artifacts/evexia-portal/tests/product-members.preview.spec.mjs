import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
if (process.env.EVEXIA_CHROMIUM_PATH) test.use({ launchOptions: { executablePath: process.env.EVEXIA_CHROMIUM_PATH, args: ['--no-sandbox'] } });
const base = () => process.env.EVEXIA_PREVIEW_BASE_URL;
const refs = '**/api/v1/admin/products/references*';
const row = (page, n) => page.locator('.product-member-row').nth(n);
const picker = (page, n) => row(page, n).getByRole('combobox');
const menu = (page, n) => row(page, n).getByRole('listbox');
async function keyboardPick(page, n, term) {
  await picker(page, n).fill(term);
  await expect(menu(page, n).getByRole('option')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(picker(page, n)).toBeFocused();
  await expect(picker(page, n)).toHaveAttribute('aria-expanded', 'false');
}

test('Product-members Add/Edit: real choices, paging, keyboard, stale reads and Retry preserve the recipe', async ({ page }) => {
  test.setTimeout(180_000);
  const identifier = execFileSync('python3', ['-B', 'artifacts/api-server/backend/tests/product_reference_preview_fixture.py'], { stdio: 'pipe', encoding: 'utf8' }).trim();
  await page.goto(`${base()}/admin/login`);
  await page.getByLabel('Email or Employee Code').fill(identifier);
  await page.getByLabel('Password', { exact: true }).fill(process.env.EVEXIA_TEST_ADMIN_PASSWORD);
  await page.getByTestId('button-submit-login').click();
  await expect(page.getByTestId('button-admin-profile')).toBeVisible();
  let fail = true, holdInitial;
  const initial = new Promise(resolve => { holdInitial = resolve; });
  await page.route(refs, async route => {
    await initial;
    if (fail) await route.fulfill({ status: 503, contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'inventory_unavailable', message: 'PRIVATE_SQL_HOST_DETAIL' } }) });
    else await route.continue();
  });
  await page.goto(`${base()}/admin/masters/products/new`);
  await page.getByTestId('input-product-name').fill('Synthetic dropdown recipe');
  await page.getByTestId('input-product-mrp').fill('10');
  await page.getByTestId('input-product-selling-price').fill('5');
  await picker(page, 0).click();
  await expect(picker(page, 0)).toHaveAttribute('aria-busy', 'true');
  await expect(menu(page, 0)).toContainText('Loading choices');
  await expect(menu(page, 0)).not.toContainText('No matches found');
  holdInitial();
  await expect(row(page, 0).getByRole('alert')).toContainText('Product allergen choices');
  await expect(menu(page, 0)).toContainText('Use Retry');
  await expect(page.getByText(/PRIVATE_SQL_HOST_DETAIL|Unable to load purchase orders/)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('product-reference-failure.png'), fullPage: true });
  fail = false;
  await row(page, 0).getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(row(page, 0).getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('input-product-name')).toHaveValue('Synthetic dropdown recipe');
  await picker(page, 0).click();
  await expect(menu(page, 0).getByRole('option')).toHaveCount(50);
  // Load more is the established external paging control; close the overlaid
  // menu before using it, then reopen the same retained selection.
  await page.keyboard.press('Escape');
  await row(page, 0).getByRole('button', { name: 'Load more', exact: true }).click();
  await picker(page, 0).click();
  await expect(menu(page, 0).getByRole('option')).toHaveCount(55);
  await menu(page, 0).getByRole('option', { name: 'Fixture pollen 054 · 1:100', exact: true }).click();
  // Later-page ID stays selected while a subsequent search has no results.
  await picker(page, 0).fill('No-such-fixture-allergen');
  await expect(menu(page, 0)).toContainText('No matches found');
  await page.keyboard.press('Escape');
  await expect(picker(page, 0)).toHaveValue('Fixture pollen 054 · 1:100');
  await keyboardPick(page, 1, 'Fixture pollen 001');
  await page.getByTestId('input-member-qty-0').fill('0.25');
  await page.getByTestId('input-member-qty-1').fill('0.5');
  await page.getByTestId('button-add-member').click();
  await keyboardPick(page, 2, 'Fixture pollen 002');
  await page.getByTestId('input-member-qty-2').fill('0.75');
  await page.unroute(refs);
  // Old search responses arriving after the new query cannot replace it.
  let releaseOld, oldStarted, oldFinished;
  const old = new Promise(resolve => { releaseOld = resolve; });
  const started = new Promise(resolve => { oldStarted = resolve; });
  const finished = new Promise(resolve => { oldFinished = resolve; });
  await page.route(refs, async route => {
    if (new URL(route.request().url()).searchParams.get('query') === 'Fixture pollen 003') {
      const response = await route.fetch();
      oldStarted();
      await old;
      try { await route.fulfill({ response }); } finally { oldFinished(); }
    } else await route.continue();
  });
  await picker(page, 2).fill('Fixture pollen 003');
  await started;
  await picker(page, 2).fill('Fixture pollen 004');
  await expect(menu(page, 2).getByRole('option')).toHaveText('Fixture pollen 004 · 1:100');
  releaseOld(); await finished;
  await expect(menu(page, 2).getByRole('option')).toHaveText('Fixture pollen 004 · 1:100');
  await page.keyboard.press('Escape'); // keep the prior selection (002)
  await page.unroute(refs);
  await page.screenshot({ path: test.info().outputPath('product-reference-selected.png'), fullPage: true });
  const savedResponse = page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/admin/products' && r.request().method() === 'POST');
  await page.getByTestId('button-save-product').click();
  const response = await savedResponse;
  expect(response.status()).toBe(201);
  const saved = await response.json();
  expect(saved.members).toHaveLength(3);
  expect(new Set(saved.members.map(m => m.allergenId)).size).toBe(3);
  await expect(page).toHaveURL(/\/admin\/masters\/products$/);
  // Cold Edit retains saved identities and names even when references fail.
  await page.route(refs, route => route.fulfill({ status: 502, contentType: 'text/html', body: '<html>PRIVATE_SQL_HOST_DETAIL</html>' }));
  await page.goto(`${base()}/admin/masters/products/${saved.id}`);
  await expect(page.getByTestId('input-product-name')).toHaveValue(saved.name);
  for (let n = 0; n < 3; n++) {
    await expect(picker(page, n)).toHaveValue(saved.members[n].name);
    await expect(page.getByTestId(`input-member-qty-${n}`)).toHaveValue(saved.members[n].quantity);
    await expect(row(page, n).getByRole('alert')).toContainText('Product allergen choices');
  }
  await page.getByTestId('input-product-name').fill('Synthetic dropdown recipe edited');
  await page.unroute(refs);
  await row(page, 0).getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(row(page, 0).getByRole('alert')).toHaveCount(0);
  const editedResponse = page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/v1/admin/products/${saved.id}`);
  await page.getByTestId('button-save-product').click();
  const edited = await editedResponse;
  expect(edited.status()).toBe(200);
  expect((await edited.json()).members.map(m => m.allergenId)).toEqual(saved.members.map(m => m.allergenId));
  await expect(page).toHaveURL(/\/admin\/masters\/products$/);
});
