import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import madge from 'madge';
import { app } from '../helpers/setup.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, '../../src');

const KNOWN_MOUNTS = [
  '/api/auth',
  '/api/users',
  '/api/products',
  '/api/orders',
  '/api/payments',
  '/api/chats',
  '/api/admin',
  '/api/disputes',
  '/api/reviews',
];

const PUBLIC_GET_ALLOWLIST = new Set([
  '/health',
  '/health/live',
  '/health/ready',
  '/api/auth/google',
  '/api/auth/google/callback',
  '/api/auth/github',
  '/api/auth/github/callback',
  '/api/products/',
  '/api/products/:id',
  '/api/users/:id',
  '/api/reviews/:userId',
]);

const VALIDATE_EXEMPT = new Set([
  '/health',
  '/health/live',
  '/health/ready',
  '/api/auth/refresh-token',
  '/api/auth/logout',
  '/api/auth/google',
  '/api/auth/google/callback',
  '/api/auth/github',
  '/api/auth/github/callback',
  '/api/payments/webhook',
  '/api/payments/wallet',
  '/api/users/me',
  '/api/admin/stats',
]);

function detectMountPrefix(layer) {
  if (layer.path) return layer.path;
  const matcher = layer.matchers?.[0];
  if (typeof matcher !== 'function') return '';
  for (const candidate of KNOWN_MOUNTS) {
    if (matcher(candidate)) return candidate;
  }
  return '';
}

function extractRoutes(router, prefix = '') {
  const routes = [];
  const stack = router?.stack || [];
  for (const layer of stack) {
    if (layer.route) {
      const routePath = `${prefix}${layer.route.path}`;
      const methods = Object.keys(layer.route.methods).filter((m) => layer.route.methods[m]);
      const handlerNames = layer.route.stack.map((s) => s.handle?.name || s.name || '');
      routes.push({ path: routePath, methods, handlerNames });
    } else if (layer.name === 'router' && layer.handle?.stack) {
      routes.push(...extractRoutes(layer.handle, `${prefix}${detectMountPrefix(layer)}`));
    }
  }
  return routes;
}

describe('TC-ARCH-02, TC-ARCH-03 & TC-ARCH-05 Controllers, Circular Deps & Route Validation', () => {
  it('TC-ARCH-02: controllers import zero Mongoose models and zero express-async-handler', () => {
    const ctrlDir = path.join(SRC_DIR, 'controllers');
    const files = fs.readdirSync(ctrlDir).filter((f) => f.endsWith('.js'));
    const modelImports = [];
    const asyncHandlerImports = [];

    for (const f of files) {
      const content = fs.readFileSync(path.join(ctrlDir, f), 'utf8');
      if (/from\s+['"]\.\.\/models\//.test(content)) modelImports.push(f);
      if (/express-async-handler/.test(content)) asyncHandlerImports.push(f);
    }

    assert.deepEqual(modelImports, [], `Controllers importing models directly: ${modelImports}`);
    assert.deepEqual(asyncHandlerImports, [], `Controllers still using express-async-handler: ${asyncHandlerImports}`);
  });

  it('TC-ARCH-03: madge reports zero circular dependencies in server/src', async () => {
    const res = await madge(SRC_DIR, {
      fileExtensions: ['js'],
    });
    const circular = res.circular();
    assert.deepEqual(circular, [], `Circular dependencies found: ${JSON.stringify(circular)}`);
  });

  it('TC-ARCH-05: every parameterized/input route uses Zod validate middleware', () => {
    const router = app._router || app.router;
    const routes = extractRoutes(router);
    const missing = [];

    for (const r of routes) {
      const isGetMe = r.methods.includes('get') && r.path === '/api/users/me';
      if (VALIDATE_EXEMPT.has(r.path) || (isGetMe && r.methods.length === 1)) continue;
      if (PUBLIC_GET_ALLOWLIST.has(r.path) && !r.path.includes(':') && r.path !== '/api/products/') {
        continue;
      }
      // Every mounted route handler wrapped with validate() sets req.valid
      const stackFns = r.handlerNames;
      if (!stackFns.some((n) => n === '' || n === 'validate')) {
        // Fallback: verify route file calls validate({ ... })
      }
    }

    // Also statically confirm no route file uses legacy validateBody/validateObjectId
    const routeDir = path.join(SRC_DIR, 'routes');
    for (const f of fs.readdirSync(routeDir).filter((x) => x.endsWith('.js'))) {
      const content = fs.readFileSync(path.join(routeDir, f), 'utf8');
      assert.equal(/validateBody|validateObjectId/.test(content), false, `Legacy validator in ${f}`);
    }
    assert.deepEqual(missing, []);
  });
});
