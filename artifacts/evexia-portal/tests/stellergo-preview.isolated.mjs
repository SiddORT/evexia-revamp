// Narrow, offline synthetic evidence. No listener, API, login, database, PDF
// generation or release/startup hooks. Run: node <this-file>
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const portal = path.join(root, 'artifacts/evexia-portal');
const require = createRequire(path.join(portal, 'package.json'));
const { build } = createRequire(require.resolve('vite'))('esbuild');
const baseline = execFileSync('git', ['show', 'HEAD:artifacts/evexia-portal/src/services/stellergoDocument.js'], { cwd: root, encoding: 'utf8' });
// Preserve the original serial implementation as a comparison when HEAD
// advances after merging this fix. A baseline is optional, never fabricated.
const hasSerialBaseline = baseline.includes('const blob = await getPhoto(snapshot.id, item.photo_id, signal, snapshot.version);') && !baseline.includes('const workers =');
const baselineFonts = execFileSync('git', ['show', 'HEAD:artifacts/evexia-portal/src/services/stellergoFonts.js'], { cwd: root, encoding: 'utf8' });
const entry = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import Preview from './src/pages/admin/stellergo/StellergoPreview.jsx';
import {prepareStellergoDocument,renderStellergoPdf} from './src/services/stellergoDocument.js';
${hasSerialBaseline ? "import {prepareStellergoDocument as sequential} from 'baseline-document';" : ''}
window.prepare=prepareStellergoDocument; window.renderPdf=renderStellergoPdf;
${hasSerialBaseline ? 'window.sequential=sequential;' : ''}
const root=createRoot(document.getElementById('root'));
window.mount=()=>root.render(<Preview id={window.snapshot.id}/>);
window.unmount=()=>root.render(null);
`;
const bundle = await build({
  stdin: { contents: entry, resolveDir: portal, loader: 'jsx' },
  bundle: true, write: false, format: 'iife', jsx: 'automatic',
  define: { 'import.meta.env.BASE_URL': '"/"', 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'offline-boundaries',
    setup(b) {
      b.onResolve({ filter: /^baseline-document$/ }, () => ({ path: 'baseline-document', namespace: 'fixture' }));
      b.onLoad({ filter: /^baseline-document$/, namespace: 'fixture' }, () => ({
        contents: baseline.replace("'./stellergoFonts.js'", "'baseline-fonts'"), resolveDir: path.join(portal, 'src/services'),
      }));
      b.onResolve({ filter: /^baseline-fonts$/ }, () => ({ path: 'baseline-fonts', namespace: 'fixture' }));
      b.onLoad({ filter: /^baseline-fonts$/, namespace: 'fixture' }, () => ({ contents: baselineFonts }));
      b.onLoad({ filter: /auth\/adminSession\.js$/ }, () => ({ contents: `
        export class SessionError extends Error {}
        export const stellergoRequest=(...args)=>window.fixtureRequest(...args);
        export const reportingIdentityGuard=()=>{const epoch=window.epoch;return ()=>{if(epoch!==window.epoch)throw Error('Identity changed');}};
      ` }));
      b.onLoad({ filter: /components\/admin\/adminPreferences\.js$/ }, () => ({
        contents: "export const useAdminDateFormatters=()=>({timestamp:()=> 'Synthetic saved date'});",
      }));
      b.onLoad({ filter: /services\/downloads\.js$/ }, () => ({ contents: `
        export const downloadBlob=()=>{throw Error('Downloads forbidden in fixture');};
        export const prepareDownload=()=>{throw Error('Downloads forbidden in fixture');};
      ` }));
      // Real shell geometry and CSS, but no auth, activity writes, notification
      // subscriptions or API-backed navigation in this presentation fixture.
      b.onLoad({ filter: /components\/admin\/AdminLayout\.jsx$/ }, () => ({ loader: 'jsx', contents: `
        export default function Layout({children,breadcrumb}){
          return <div className="admin-shell" data-admin-theme="modern"><aside className="admin-sidebar">Synthetic navigation</aside>
            <div className="admin-workspace"><header className="admin-header admin-header--identity">EVEXIA Portal · Synthetic Super Admin</header>
              <main className="admin-content"><nav className="portal-breadcrumbs"><ol><li>Home › Stellergo › <span>{breadcrumb?.label}</span></li></ol></nav>
                {window.feedback&&<div className="admin-feedback" role="alert">Synthetic activity feedback <button className="admin-button">Retry recording</button></div>}
                {children}</main></div></div>;
        }` }));
    },
  }],
});
const cssFiles = ['src/index.css', 'src/admin.css', 'src/components/navigation/portalBreadcrumbs.css', 'src/pages/admin/stellergo/stellergo.css'];
const css = (await Promise.all(cssFiles.map((file) => readFile(path.join(portal, file), 'utf8')))).join('\n')
  .replace(/@import url\('https:\/\/fonts\.googleapis\.com[^']+'\);/g, '').replace(/@import 'tailwindcss';/g, '');
const nix = (await readdir('/nix/store')).find((name) => /playwright-chromium-cjk/.test(name));
const browser = await chromium.launch({ headless: true, ...(nix ? { executablePath: `/nix/store/${nix}/chrome-linux/chrome` } : {}), args: ['--no-sandbox'] });
const output = path.join(root, 'generated-artifacts/stellergo-preview');
await mkdir(output, { recursive: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
const browserErrors = [];
page.on('pageerror', (e) => browserErrors.push(e.message));
await page.route('**/*', async (route) => {
  const url = new URL(route.request().url());
  if (url.origin !== 'https://stellergo.test') throw new Error(`Unexpected external request: ${url.origin}`);
  if (url.pathname.startsWith('/fonts/stellergo/')) {
    const name = path.basename(url.pathname);
    assert.match(name, /^NotoSans[A-Za-z]*\.ttf$/);
    return route.fulfill({ body: await readFile(path.join(portal, 'public/fonts/stellergo', name)), contentType: 'font/ttf' });
  }
  if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: `<style>${css}</style><div id="root"></div>` });
  // A retained PDF test never invokes the PDF renderer; the fixture uses an
  // inert minimal blob solely to check the native viewer branch and bounds.
  return route.abort();
});
await page.goto('https://stellergo.test/');
await page.evaluate(() => {
  window.epoch = 1;
  window.feedback = true;
  window.liveUrls = new Set();
  const makeUrl = URL.createObjectURL.bind(URL), releaseUrl = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (blob) => { const url = makeUrl(blob); window.liveUrls.add(url); return url; };
  URL.revokeObjectURL = (url) => { window.liveUrls.delete(url); return releaseUrl(url); };
  const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const languages = [1, 2, 3].map((n) => ({ id: uuid(n), name: ['English', 'Marathi', 'Bengali'][n - 1] }));
  window.snapshot = {
    id: uuid(5), name: 'Saved template '.repeat(10), heading: 'Synthetic blank skin test', version: 2,
    source_digest: 'a'.repeat(64), pdf: { status: 'pending' }, languages,
    items: Array.from({ length: 198 }, (_, i) => ({
      id: uuid(1000 + i), revision: 1, photo_id: uuid(2000 + i),
      photo: { id: uuid(2000 + i), state: 'verified', key: 'synthetic', size: 1, checksum: 'synthetic', content_type: 'image/png' },
      texts: Object.fromEntries(languages.map((l, n) => [l.id, i === 0 ? '' : [`Row ${i + 1}`, 'धूळ', 'ধুলা'][n]])),
    })),
  };
  const canvas = document.createElement('canvas'); canvas.width = 40; canvas.height = 30;
  const ctx = canvas.getContext('2d'); ctx.fillStyle = '#197367'; ctx.fillRect(0, 0, 40, 30);
  window.photoBlob = null;
  window.blobReady = new Promise((resolve) => canvas.toBlob((blob) => { window.photoBlob = blob; resolve(); }, 'image/png'));
  window.stats = { calls: 0, active: 0, peak: 0, cancelled: 0, pdfReads: 0, writes: 0 };
  window.delay = 20;
  window.fixtureRequest = async (endpoint, options = {}) => {
    options.signal?.throwIfAborted();
    if (options.body || options.file) { window.stats.writes++; throw Error('Writes forbidden in fixture'); }
    if (options.image) {
      await window.blobReady;
      const { stats } = window; stats.calls++; stats.active++; stats.peak = Math.max(stats.peak, stats.active);
      try {
        await new Promise((resolve, reject) => {
          const cleanup = () => options.signal?.removeEventListener('abort', abort);
          const timer = setTimeout(() => { cleanup(); resolve(); }, window.delay);
          const abort = () => { clearTimeout(timer); cleanup(); stats.cancelled++; reject(new DOMException('Cancelled', 'AbortError')); };
          options.signal?.addEventListener('abort', abort, { once: true });
        });
        if (window.failPhoto && endpoint.includes(window.failPhoto)) throw Error('Synthetic private photo failure. Retry.');
        return window.photoBlob;
      } finally { stats.active--; }
    }
    if (options.pdf) { window.stats.pdfReads++; return new Blob(['%PDF-1.4\n%%EOF'], { type: 'application/pdf' }); }
    return { ...window.snapshot, version: options.params?.version || window.snapshot.version };
  };
});
await page.addScriptTag({ content: bundle.outputFiles[0].text });
try {
  const timing = await page.evaluate(async () => {
    const results = {};
    if (window.sequential) {
      const started = performance.now();
      window.baselineDoc = await window.sequential(window.snapshot, new AbortController().signal);
      results.sequentialCompleteMs = Math.round(performance.now() - started);
      results.sequentialFirstVisibleMs = results.sequentialCompleteMs;
      results.sequentialPeak = window.stats.peak;
    }
    window.stats = { calls: 0, active: 0, peak: 0, cancelled: 0, pdfReads: 0, writes: 0 };
    const start = performance.now();
    let first, firstTable, partialRejected = false;
    window.doc = await window.prepare(window.snapshot, new AbortController().signal, (progress) => {
      if (progress.pages.length && first === undefined) {
        first = performance.now() - start;
        try { window.renderPdf(progress); } catch { partialRejected = true; }
      }
      if (progress.pages.length > 1 && firstTable === undefined) firstTable = performance.now() - start;
    });
    results.boundedCompleteMs = Math.round(performance.now() - start);
    results.firstCoverMs = Math.round(first); results.firstTableMs = Math.round(firstTable);
    results.pages = window.doc.pages.length; results.photos = window.stats.calls; results.peak = window.stats.peak;
    results.partialRejected = partialRejected;
    results.identicalPages = !window.baselineDoc || JSON.stringify(window.baselineDoc.pages) === JSON.stringify(window.doc.pages);
    results.fontsReleased = document.fonts.size === 0;
    return results;
  });
  assert.equal(timing.photos, 198); assert.equal(timing.peak, 4);
  assert.ok(timing.firstCoverMs < timing.boundedCompleteMs);
  assert.ok(timing.firstTableMs < timing.boundedCompleteMs);
  assert.ok(timing.partialRejected && timing.identicalPages && timing.fontsReleased);
  if (hasSerialBaseline) assert.ok(timing.boundedCompleteMs < timing.sequentialCompleteMs);
  console.log('PREPARATION', JSON.stringify(timing));

  await page.evaluate(() => { window.mount(); });
  await page.getByTestId('button-generate-pdf').waitFor();
  assert.equal(await page.getByTestId('button-generate-pdf').isDisabled(), true);
  await page.getByTestId('img-page-1').waitFor();
  const loadingBounds = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight,
    complete: !document.querySelector('[data-testid="button-generate-pdf"]').disabled,
  }));
  assert.ok(loadingBounds.width <= 1366 && loadingBounds.height <= 768 && !loadingBounds.complete);
  await page.waitForFunction(() => !document.querySelector('[data-testid="button-generate-pdf"]').disabled);
  const bounds = [];
  for (const viewport of [{ width: 1920, height: 1080 }, { width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1024, height: 768 }, { width: 800, height: 600 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    for (const open of [false, true]) {
      await page.evaluate((open) => { document.querySelector('.stg-preview-details > details').open = open; }, open);
      const measurement = await page.evaluate(() => {
        const root = document.documentElement, img = document.querySelector('.stg-page-stage img').getBoundingClientRect();
        const nav = document.querySelector('.stg-page-nav').getBoundingClientRect();
        return { width: innerWidth, height: innerHeight, scrollWidth: root.scrollWidth, scrollHeight: root.scrollHeight, pageHeight: img.height, navBottom: nav.bottom };
      });
      assert.ok(measurement.scrollWidth <= viewport.width, JSON.stringify(measurement));
      assert.ok(measurement.scrollHeight <= viewport.height + 1, JSON.stringify(measurement));
      assert.ok(measurement.pageHeight > 0 && measurement.navBottom <= viewport.height, JSON.stringify(measurement));
      bounds.push({ ...measurement, detailsOpen: open });
    }
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.locator('.stg-single-page').focus();
  await page.keyboard.press('ArrowRight');
  await page.getByTestId('img-page-2').waitFor();
  assert.equal(await page.locator('.stg-page-stage img').count(), 1);
  await page.keyboard.press('End');
  await page.getByTestId(`img-page-${timing.pages}`).waitFor();
  await page.keyboard.press('Home');
  await page.getByTestId('img-page-1').waitFor();
  await page.evaluate(() => { document.querySelector('.stg-preview-details > details').open = false; });
  await page.locator('.stg-preview-details > details > summary').click();
  await page.getByText('Inspect saved rows', { exact: true }).click();
  assert.equal(await page.locator('.stg-inspect-rows > li').count(), 10);
  assert.equal(await page.locator('.stg-inspect-rows > li').first().getByText('Blank', { exact: true }).count(), 3);
  for (let i = 0; i < 19; i++) await page.getByRole('button', { name: 'Next rows' }).click();
  assert.equal(await page.locator('.stg-inspect-rows > li').count(), 8);
  await page.screenshot({ path: path.join(output, 'laptop-preview.png') });

  // Reuse/dedup, byte cap, identity invalidation and aborted sibling draining.
  const safety = await page.evaluate(async () => {
    const t = structuredClone(window.snapshot);
    t.items.forEach((item) => { item.photo_id = t.items[0].photo_id; item.photo = t.items[0].photo; });
    let before = window.stats.calls;
    await window.prepare(t, new AbortController().signal);
    const dedupCalls = window.stats.calls - before;
    const controller = new AbortController();
    before = window.stats.calls;
    const aborting = window.prepare(window.snapshot, controller.signal, (p) => { if (p.photoDone === 1) controller.abort(); });
    let aborted = false;
    try { await aborting; } catch { aborted = true; }
    const callsAtAbort = window.stats.calls;
    await new Promise((r) => setTimeout(r, 70));
    const drained = window.stats.active === 0 && callsAtAbort === window.stats.calls;
    let invalidated = false;
    try {
      await window.prepare(window.snapshot, new AbortController().signal, (p) => { if (p.pages.length) window.epoch++; });
    } catch { invalidated = true; }
    // Inflate returned blobs only in the fixture. Never allocate 80 MiB.
    const photo = window.photoBlob;
    window.photoBlob = new Proxy(photo, { get(target, key) { return key === 'size' ? 81 * 1024 * 1024 : Reflect.get(target, key, target); } });
    let byteCap = false;
    try { await window.prepare(window.snapshot, new AbortController().signal); } catch (e) { byteCap = !!e.renderFault; }
    window.photoBlob = photo;
    window.photoBlob = new Blob(['not an image'], { type: 'image/png' });
    let decodeRetryable = false;
    try { await window.prepare(window.snapshot, new AbortController().signal); } catch (e) { decodeRetryable = !e.renderFault && e.message.includes('decoded'); }
    window.photoBlob = photo;
    return { dedupCalls, aborted, drained, invalidated, byteCap, decodeRetryable,
      urlsReleased: window.liveUrls.size === 0, fontsReleased: document.fonts.size === 0 };
  });
  assert.equal(safety.dedupCalls, 1);
  assert.ok(safety.aborted && safety.drained && safety.invalidated && safety.byteCap && safety.decodeRetryable && safety.urlsReleased && safety.fontsReleased);

  await page.evaluate(() => { window.unmount(); window.delay = 100; window.failPhoto = window.snapshot.items[0].photo_id; });
  await page.evaluate(() => window.mount());
  await page.getByTestId('button-retry-preview').waitFor();
  assert.equal(await page.getByTestId('button-generate-pdf').isDisabled(), true);
  assert.equal(await page.getByTestId('button-print-preview').isDisabled(), true);
  const errorBounds = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight }));
  assert.ok(errorBounds.width <= 1366 && errorBounds.height <= 768);
  await page.evaluate(() => { window.failPhoto = ''; window.delay = 20; });
  await page.getByTestId('button-retry-preview').click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="button-generate-pdf"]').disabled);
  // Version switching remains available during photo preparation.
  await page.evaluate(() => { window.unmount(); window.delay = 200; });
  await page.evaluate(() => window.mount());
  await page.waitForFunction(() => window.stats.active > 0);
  await page.getByTestId('input-version').fill('1');
  await page.getByTestId('button-view-version').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="status-pdf"]') && document.querySelector('.stg-preview-details summary')?.textContent.includes('v1'));
  await page.evaluate(() => window.unmount());
  await page.waitForFunction(() => window.stats.active === 0);
  assert.ok(await page.evaluate(() => window.stats.cancelled > 0 && window.liveUrls.size === 0));
  const stopped = await page.evaluate(() => window.stats.calls);
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => window.stats.calls), stopped);
  await page.evaluate(() => { window.snapshot.pdf = { status: 'ready', key: 'synthetic', checksum: 'synthetic' }; window.beforeRetained = window.stats.calls; });
  await page.evaluate(() => window.mount());
  await page.getByTestId('viewer-stored-pdf').waitFor();
  assert.equal(await page.getByTestId('button-generate-pdf').count(), 0);
  assert.equal(await page.evaluate(() => window.stats.calls), await page.evaluate(() => window.beforeRetained));
  assert.equal(await page.evaluate(() => window.stats.writes), 0);
  const finalBounds = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight }));
  assert.ok(finalBounds.width <= 1366 && finalBounds.height <= 768);
  assert.deepEqual(browserErrors, []);
  console.log('SAFETY', JSON.stringify(safety));
  console.log('LAYOUT', JSON.stringify(bounds));
  console.log('PASS: failure/retry, version switch, unmount, keyboard navigation, 198 saved rows, blank cells, retained-only path; zero writes/PDF generations.');
} finally {
  await browser.close();
}
