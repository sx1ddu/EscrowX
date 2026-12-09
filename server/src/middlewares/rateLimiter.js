import { rateLimit, MemoryStore } from 'express-rate-limit';

function rateLimitResponse(message) {
  return {
    success: false,
    message,
    error: { code: 'RATE_LIMITED' },
  };
}

const stores = [new MemoryStore(), new MemoryStore(), new MemoryStore()];

/** Per-IP limits; defaults are the production values, overridable for load/E2E tests. */
function limit(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

export function resetRateLimiters() {
  for (const s of stores) {
    s.resetAll?.();
  }
}

export const globalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: () => limit('RATE_LIMIT_GLOBAL_MAX', 200),
  store: stores[0],
  message: rateLimitResponse('Too many requests. Try again later.'),
  standardHeaders: true,
  legacyHeaders: false,
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: () => limit('RATE_LIMIT_AUTH_MAX', 10),
  store: stores[1],
  message: rateLimitResponse('Too many auth attempts. Try again in 15 minutes.'),
  standardHeaders: true,
  legacyHeaders: false,
});

export const paymentRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: () => limit('RATE_LIMIT_PAYMENT_MAX', 5),
  store: stores[2],
  message: rateLimitResponse('Too many payment requests. Slow down.'),
  standardHeaders: true,
  legacyHeaders: false,
});
