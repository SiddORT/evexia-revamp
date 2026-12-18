import { test, expect } from '@playwright/test';

if (process.env.EVEXIA_ISOLATED_AUTH_PREVIEW !== '1') throw new Error('Use the isolated synthetic preview runner.');
if (process.env.EVEXIA_CHROMIUM_PATH) test.use({ launchOptions: { executablePath: process.env.EVEXIA_CHROMIUM_PATH, args: ['--no-sandbox'] } });
test.setTimeout(150_000);
const base = () => process.env.EVEXIA_PREVIEW_BASE_URL;

test('quarterly history persists, conflicts preserve drafts, and retries do not duplicate achievement', async ({ page, browser }, info) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${base()}/admin/login`);
  await page.getByLabel('Email or Employee Code').fill('EVX-001');
  await page.getByLabel('Password', { exact: true }).fill(process.env.EVEXIA_TEST_ADMIN_PASSWORD);
  await page.getByTestId('button-submit-login').click();
  await expect(page.getByTestId('button-admin-profile')).toBeVisible();
  const refs = await page.evaluate(async () => {
    const s = await import('/src/auth/adminSession.js');
    const id = crypto.randomUUID().slice(0, 8);
    const zone = await s.zoneRequest('', {body:{name:`History zone ${id}`,status:'active'}});
    const designation = await s.designationRequest('', {body:{name:`History designation ${id}`,shortName:'MR',status:'active'}});
    const password = `Synthetic-history-${id}-only`;
    const created = await s.mrRequest('', {body:{
      name:`History MR ${id}`,employeeCode:`HIST-${id}`,userId:`hist.${id}`,initialPassword:password,
      phone:'9876543210',email:'',contactRequirement:'optional',hq:null,zoneId:zone.id,zoneIds:[zone.id],
      coverageScope:'zone',hqIds:[],areaIds:[],dateOfJoining:'2020-01-01',designation_id:designation.id,
      reportingManagerId:null,paymentLimit:'0',doctorDaysLimit:0,status:'active',pincode:'110001',
      addressLine1:'Synthetic address',addressLine2:'',landmark:'Synthetic landmark',city:'Delhi',state:'Delhi',country:'India',
    }});
    const mr = created.record;
    const now = new Date();
    const year = now.getFullYear() - (now.getMonth() < 3 ? 1 : 0);
    const target = await s.salesTargetRequest('',{body:{
      mrId:mr.id,startYear:year,endYear:year+1,q1:'1000',q2:'1000',q3:'1000',q4:'1000',status:'active',
    }});
    return {mr,target,password:created.credentials.password || password,userId:created.credentials.userId,year};
  });
  await page.goto(`${base()}/admin/masters/sales-targets`);
  const action = () => page.getByTestId(`button-history-sales-target-${refs.target.id}`);
  await expect(action()).toHaveAttribute('title','Add History');
  await action().click();
  await expect(page.getByTestId('text-history-identity')).toContainText(refs.mr.name);
  await expect(page.getByTestId('input-history-q1-sales')).toBeVisible();
  await page.getByTestId('input-history-q1-sales').fill('500.001');
  await page.getByTestId('input-history-q1-returns').fill('100');
  await page.getByTestId('button-save-history').click();
  await expect(page.getByTestId('input-history-q1-sales')).toHaveAttribute('aria-invalid','true');
  await page.getByTestId('input-history-q1-sales').fill('500');
  await page.getByTestId('input-history-q4-sales').fill('0');
  await page.getByTestId('input-history-q4-returns').fill('100.01');
  await expect(page.getByTestId('text-history-q4-net')).toContainText('-₹100.01');
  await page.getByTestId('button-save-history').click();
  await expect(page.getByTestId('status-history-saved')).toContainText('version 1');
  await page.getByTestId('button-close-history').click();
  await expect(action()).toHaveAttribute('title','View/Edit History');
  await expect(action()).toBeFocused();
  await page.reload();
  await action().click();
  await expect(page.getByTestId('input-history-q1-sales')).toHaveValue('500.00');
  await page.getByTestId('input-history-q1-sales').fill('600');
  // Another authorized save creates a real optimistic-concurrency conflict.
  await page.evaluate(async ({id,mrId,year}) => {
    const s=await import('/src/services/serverSalesTargets.js');
    const fresh=await s.getSalesTargetHistory(id);
    await s.saveSalesTargetHistory(id,{mrId,startYear:year,expected_version:fresh.version,request_id:crypto.randomUUID(),
      quarters:{...fresh.quarters,q1:{sales:'700',returns:'100'}}});
  },{id:refs.target.id,mrId:refs.mr.id,year:refs.year});
  await page.getByTestId('button-save-history').click();
  await expect(page.getByTestId('status-history-stale')).toContainText('Your draft above is unchanged');
  await expect(page.getByTestId('text-history-q1-sales')).toContainText('600');
  await page.getByTestId('button-history-load-current').click();
  await expect(page.getByTestId('input-history-q1-sales')).toHaveValue('700.00');
  await page.getByTestId('input-history-q1-sales').fill('500');
  let captured;
  // The client sends `/history?` (trailing empty query), so match on pathname, not a glob.
  const historyPath = u => new URL(u).pathname.endsWith(`/sales-targets/${refs.target.id}/history`);
  await page.route(historyPath, async route => {
    if (route.request().method() !== 'POST') return route.continue();
    captured = route.request().postDataJSON();
    await route.fetch(); // Commit succeeds on the server...
    // ...but the browser sees an unreceived/unavailable response (ambiguous outcome).
    await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'unavailable',message:'Response lost after commit'}})});
  });
  await page.getByTestId('button-save-history').click();
  await expect(page.getByTestId('button-history-retry-same')).toBeVisible();
  await page.unroute(historyPath);
  const retryRequest = page.waitForRequest(r => r.method()==='POST' && historyPath(r.url()));
  await page.getByTestId('button-history-retry-same').click();
  expect((await retryRequest).postDataJSON()).toEqual(captured);
  await expect(page.getByTestId('status-history-saved')).toContainText('version 3');
  await page.getByTestId('button-close-history').click();
  await page.setViewportSize({width:390,height:844});
  await page.getByTestId(`button-history-sales-target-mobile-${refs.target.id}`).click();
  await expect(page.getByTestId('input-history-q1-sales')).toHaveValue('500.00');
  await page.getByTestId('input-history-q1-sales').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('input-history-q1-returns')).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('mobile-history.jpg'),fullPage:true});
  await page.getByTestId('button-close-history').click();

  const context=await browser.newContext();
  const mrPage=await context.newPage();
  try {
    await mrPage.goto(`${base()}/mr`);
    await mrPage.evaluate(async ({userId,password})=>{
      const s=await import('/src/auth/adminSession.js');
      await s.loginMr(userId,password,false);
    },refs);
    await mrPage.goto(`${base()}/mr/targets`);
    await expect(mrPage.getByTestId('target-achievement-breakdown')).toContainText('₹299.99');
    await expect(mrPage.getByTestId('text-target-percentage')).toHaveText('7.50%');
    await mrPage.getByTestId('button-toggle-target-filters').click();
    await mrPage.getByTestId('select-target-period').click();
    await mrPage.getByRole('listbox', { name: 'Period', exact: true }).getByRole('option', { name: 'Q4', exact: true }).click();
    await expect(mrPage.getByTestId('text-target-percentage')).toHaveText('-10.00%');
    await mrPage.goto(`${base()}/mr/home`);
    await expect(mrPage.getByTestId('overview-annual-breakdown')).toContainText('₹299.99');
    await mrPage.getByTestId('button-open-performance').click();
    await expect(mrPage.getByTestId('panel-annual-breakdown')).toContainText('₹299.99');
    await expect(mrPage.getByText(/excludes quarterly history/)).toBeVisible();
    await mrPage.screenshot({path:info.outputPath('history-performance.jpg'),fullPage:true});
  } finally {await context.close();}
  expect(errors).toEqual([]);
});
