#!/usr/bin/env node
/**
 * `npm run test:e2e` — runs the browser workflows end to end.
 *
 * 1. starts the E2E API (server/tests/e2e/e2e-server.mjs) on E2E_API_PORT (5055)
 * 2. builds the client against that API into client/dist-e2e and serves it on 4174
 * 3. runs e2e/workflows.e2e.mjs with node:test and a local Chrome/Chromium
 * 4. stops everything
 *
 * Needs Chrome or Chromium installed (CHROME_PATH to override); the run is
 * skipped with a clear message otherwise. No browser download is required.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiPort = Number(process.env.E2E_API_PORT || 5055);
const webPort = Number(process.env.E2E_WEB_PORT || 4174);
const API = `http://localhost:${apiPort}`;
const WEB = `http://localhost:${webPort}`;

const chromeCandidates = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].filter(Boolean);
const chrome = chromeCandidates.find((p) => fs.existsSync(p));
if (!chrome) {
  console.log('[e2e] SKIPPED: no Chrome/Chromium found. Set CHROME_PATH to run the browser tests.');
  process.exit(0);
}

const children = [];
function start(cmd, args, opts) {
  const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts });
  child.output = '';
  child.stdout.on('data', (d) => (child.output += d));
  child.stderr.on('data', (d) => (child.output += d));
  children.push(child);
  return child;
}

async function waitForHttp(url, label, timeoutMs = 90_000) {
  const startAt = Date.now();
  while (Date.now() - startAt < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${label} did not start at ${url}`);
}

function cleanup() {
  for (const c of children) {
    if (c.exitCode === null) c.kill('SIGTERM');
  }
}
process.on('SIGINT', () => {
  cleanup();
  process.exit(130);
});

let exitCode = 1;
try {
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  console.log('[e2e] building client against the test API...');
  const build = spawnSync(npx, ['vite', 'build', '--outDir', 'dist-e2e', '--emptyOutDir'], {
    cwd: path.join(root, 'client'),
    env: { ...process.env, VITE_API_URL: `${API}/api`, VITE_SOCKET_URL: API },
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (build.status !== 0) throw new Error('client build failed');

  console.log('[e2e] starting test API and static client...');
  const api = start(process.execPath, ['tests/e2e/e2e-server.mjs'], {
    cwd: path.join(root, 'server'),
    env: { ...process.env, E2E_API_PORT: String(apiPort), E2E_CLIENT_URL: WEB },
  });
  start(npx, ['vite', 'preview', '--outDir', 'dist-e2e', '--port', String(webPort), '--strictPort'], {
    cwd: path.join(root, 'client'),
    shell: process.platform === 'win32',
  });
  await waitForHttp(`${API}/health`, 'E2E API').catch((err) => {
    console.error(api.output);
    throw err;
  });
  await waitForHttp(WEB, 'client preview');

  console.log(`[e2e] running browser workflows with ${chrome}`);
  const result = spawnSync(
    process.execPath,
    ['--test', '--test-concurrency=1', '--test-reporter=spec', 'e2e/workflows.e2e.mjs'],
    {
      cwd: root,
      env: { ...process.env, CHROME_PATH: chrome, E2E_API_URL: API, E2E_WEB_URL: WEB },
      stdio: 'inherit',
    }
  );
  exitCode = result.status ?? 1;
} catch (err) {
  console.error(`[e2e] ${err.message}`);
  exitCode = 1;
} finally {
  cleanup();
}
process.exit(exitCode);
