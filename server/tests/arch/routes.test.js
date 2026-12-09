import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../helpers/setup.js';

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

const PUBLIC_NON_GET_ALLOWLIST = new Set([
  '/api/auth/register',
  '/api/auth/verify-otp',
  '/api/auth/resend-otp',
  '/api/auth/login',
  '/api/auth/refresh-token',
  '/api/auth/logout',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/payments/webhook',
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

function extractRoutes(router, prefix = '', inheritedMiddlewares = []) {
  const routes = [];
  const stack = router?.stack || [];
  const activeMiddlewares = [...inheritedMiddlewares];

  for (const layer of stack) {
    if (layer.route) {
      const routePath = `${prefix}${layer.route.path}`;
      const methods = Object.keys(layer.route.methods).filter((m) => layer.route.methods[m]);
      const routeHandlers = layer.route.stack.map((s) => s.handle?.name || s.name || '');
      routes.push({
        path: routePath,
        methods,
        handlerNames: [...activeMiddlewares, ...routeHandlers],
      });
    } else if (layer.name === 'router' && layer.handle?.stack) {
      const subPrefix = detectMountPrefix(layer);
      routes.push(
        ...extractRoutes(layer.handle, `${prefix}${subPrefix}`, activeMiddlewares)
      );
    } else if (typeof layer.handle === 'function') {
      const name = layer.handle.name || layer.name || '';
      if (name && (!layer.matchers?.length || layer.matchers[0]('/') || layer.slash)) {
        activeMiddlewares.push(name);
      }
    }
  }
  return routes;
}

describe('TC-ARCH-04 Route Authentication Inventory', () => {
  it('ensures every non-GET route requires protect middleware except explicit public allowlist', () => {
    const router = app._router || app.router;
    const routes = extractRoutes(router);
    const nonGet = routes.filter((r) => r.methods.some((m) => m !== 'get'));
    assert.ok(nonGet.length > 0, 'Expected non-GET routes to be discovered');

    for (const r of nonGet) {
      if (PUBLIC_NON_GET_ALLOWLIST.has(r.path)) continue;
      assert.ok(
        r.handlerNames.includes('protect'),
        `Non-GET route ${r.methods.join(',').toUpperCase()} ${r.path} is missing protect middleware (found: ${r.handlerNames.join(', ')})`
      );
    }
  });
});
