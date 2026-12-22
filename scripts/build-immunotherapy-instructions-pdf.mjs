// Prints the approved Settings "Instructions" template into the fixed A4 PDF the
// API serves. Run again after that template's wording or layout changes:
//   node scripts/build-immunotherapy-instructions-pdf.mjs
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const portal = path.join(root, 'artifacts/evexia-portal');
const portalRequire = createRequire(path.join(portal, 'package.json'));
const viteRequire = createRequire(portalRequire.resolve('vite'));
const esbuild = viteRequire('esbuild');
const work = mkdtempSync(path.join(tmpdir(), 'imm-instructions-'));
const data = (file, type) => `data:${type};base64,${readFileSync(path.join(portal, file)).toString('base64')}`;

try {
  const bundle = path.join(work, 'render.cjs');
  await esbuild.build({
    stdin: {
      contents: `import { renderToStaticMarkup } from 'react-dom/server';
        import Doc from './src/components/admin/ImmunotherapyTemplateDocument.jsx';
        process.stdout.write(renderToStaticMarkup(<Doc document={{ type: 'instructions', model: { isSample: false } }} />));`,
      resolveDir: portal, loader: 'jsx',
    },
    bundle: true, platform: 'node', outfile: bundle, jsx: 'automatic', loader: { '.css': 'empty' },
    define: { 'import.meta.env.BASE_URL': '"/"' },
  });
  const markup = execFileSync(process.execPath, [bundle], { encoding: 'utf8' })
    .replaceAll('/images/evexia-logo.png', data('public/images/evexia-logo.png', 'image/png'));
  const font = (name) => `@font-face{font-family:"${name}";src:url(${data(`public/fonts/stellergo/${name.replaceAll(' ', '')}.ttf`, 'font/ttf')})}`;
  const html = path.join(work, 'page.html');
  writeFileSync(html, `<!doctype html><meta charset="utf-8"><title>Immunotherapy instructions</title><style>
    ${font('Noto Sans')}${font('Noto Sans Devanagari')}
    ${readFileSync(path.join(portal, 'src/immunotherapyTemplateDocument.css'), 'utf8')}
    @page{size:A4;margin:8mm}html,body{margin:0;padding:0;-webkit-print-color-adjust:exact}
    .po-doc{width:194mm;font-family:"Noto Sans","Noto Sans Devanagari",sans-serif}
    .po-doc .po-doc__page--instr{padding:0 1em;font-size:1.32cqw}
    .po-doc__ce{position:relative;margin-top:0}
    .po-doc.po-doc .po-doc__tagline{white-space:nowrap;font-size:1.6em}
    .po-doc__bottle,.po-doc__list li,.po-doc__foot{break-inside:avoid}
  </style>${markup}`);
  const output = path.join(root, 'artifacts/api-server/backend/app/assets/immunotherapy-instructions-dd.pdf');
  execFileSync(process.env.CHROMIUM_BIN || 'chromium', ['--headless', '--disable-gpu', '--no-sandbox',
    '--no-pdf-header-footer', `--print-to-pdf=${output}`, pathToFileURL(html).href], { stdio: 'pipe' });
  console.log(output);
} finally {
  rmSync(work, { recursive: true, force: true });
}
