#!/usr/bin/env node
/**
 * Installs the server and client applications after `npm install` at the root.
 *
 * EscrowX keeps two independent npm projects (server/ and client/), each with
 * its own package-lock.json, so they can be deployed separately (API on
 * Render/Railway, SPA on Vercel). This script runs `npm install` inside each one
 * so a single root `npm install` sets up everything without hoisting or
 * rewriting either lockfile.
 *
 * Set ESCROWX_SKIP_APP_INSTALL=1 to skip (e.g. in CI that installs apps itself).
 * Pass `--ci` to use `npm ci` (clean, lockfile-exact installs).
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.ESCROWX_SKIP_APP_INSTALL === '1') {
  console.log('[escrowx] ESCROWX_SKIP_APP_INSTALL=1, skipping server/client install');
  process.exit(0);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const useCi = process.argv.includes('--ci');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const args = useCi ? ['ci', '--no-audit', '--no-fund'] : ['install', '--no-audit', '--no-fund'];

for (const app of ['server', 'client']) {
  const cwd = path.join(root, app);
  console.log(`\n[escrowx] ${args.join(' ')} in ${app}/`);
  const result = spawnSync(npm, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) {
    console.error(`[escrowx] Installing ${app}/ failed (exit ${result.status}).`);
    process.exit(result.status || 1);
  }
}
console.log('\n[escrowx] server/ and client/ dependencies installed.');
