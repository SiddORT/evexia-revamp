// Isolated, frontend-only fixture. No managed services, API, DB or migrations.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const socket = createServer();
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const env = { ...process.env, PORT: String(port), BASE_PATH: '/', APP_ENV: 'test',
  REPLIT_DEV_DOMAIN: '', EVEXIA_TEST_API_PROXY_TARGET: '', EVEXIA_TEST_DEVELOPMENT_GATE: '',
  EVEXIA_MASTER_FIXTURE_URL: `http://127.0.0.1:${port}` };
const web = spawn('pnpm', ['--filter', '@workspace/evexia-portal', 'exec', 'vite', '--config', 'vite.config.js',
  '--host', '127.0.0.1'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let output = '';
web.stdout.on('data', value => { output = (output + value).slice(-4000); });
web.stderr.on('data', value => { output = (output + value).slice(-4000); });
const stop = () => { try { process.kill(-web.pid, 'SIGTERM'); } catch {} };
process.once('SIGINT', () => { stop(); process.exit(130); });
process.once('SIGTERM', () => { stop(); process.exit(143); });
try {
  let ready = false;
  for (let i = 0; i < 120; i++) {
    if (web.exitCode !== null) throw Error(`Isolated frontend exited: ${output}`);
    try { ready = (await fetch(env.EVEXIA_MASTER_FIXTURE_URL)).ok; } catch {}
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  if (!ready) throw Error(`Isolated frontend did not become ready: ${output}`);
  const check = spawn('pnpm', ['exec', 'playwright', 'test',
    'artifacts/evexia-portal/tests/master-session-recovery.preview.spec.mjs',
    '--workers=1', '--output=generated-artifacts/master-session-recovery'], { cwd: root, env, stdio: 'inherit' });
  process.exitCode = await new Promise(resolve => check.once('exit', code => resolve(code ?? 1)));
} finally { stop(); }
