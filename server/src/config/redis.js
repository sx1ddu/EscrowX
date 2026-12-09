import Redis from 'ioredis';
import logger from '../utils/logger.js';

let redisClient = null;
let redisHealthy = false;
const readyListeners = new Set();

/**
 * Connects the shared Redis client (cache + health) and keeps reconnecting with a
 * capped back-off for as long as the process lives. Redis is optional: the app
 * fails open (cache misses, inline outbox processing, MongoDB sweepers) while it
 * is unreachable, and resumes queue processing automatically when it returns.
 */
export function connectRedis(redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379') {
  if (redisClient) return redisClient;

  let lastWarnAt = 0;
  redisClient = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 2000,
    lazyConnect: false,
    // Never give up: returning null would stop reconnection forever.
    retryStrategy(times) {
      return Math.min(times * 500, 10_000);
    },
  });

  redisClient.on('ready', () => {
    redisHealthy = true;
    logger.info('Redis Connected');
    for (const listener of readyListeners) {
      try {
        listener();
      } catch (err) {
        logger.error(`Redis ready listener failed: ${err.message}`);
      }
    }
  });
  redisClient.on('close', () => {
    redisHealthy = false;
  });
  redisClient.on('error', (err) => {
    redisHealthy = false;
    // Avoid flooding the logs while Redis is down: warn at most once a minute.
    const now = Date.now();
    if (now - lastWarnAt > 60_000) {
      lastWarnAt = now;
      logger.warn(`Redis unavailable (degraded fail-open): ${err.message}`);
    }
  });

  return redisClient;
}

/**
 * Registers a callback that runs every time Redis becomes ready (including the
 * first connection). Returns an unsubscribe function.
 */
export function onRedisReady(listener) {
  readyListeners.add(listener);
  if (isRedisHealthy()) listener();
  return () => readyListeners.delete(listener);
}

/**
 * Resolves true once Redis is ready, or false after timeoutMs. Used at boot so
 * startup logs state clearly whether queues are active.
 */
export function waitForRedis(timeoutMs = 3000) {
  if (isRedisHealthy()) return Promise.resolve(true);
  if (!redisClient) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      redisClient?.off('ready', onReady);
      resolve(false);
    }, timeoutMs);
    timer.unref?.();
    function onReady() {
      clearTimeout(timer);
      resolve(true);
    }
    redisClient.once('ready', onReady);
  });
}

export const getRedis = () => redisClient;
export const getCacheClient = () => redisClient;
export const getBullConnection = () => process.env.REDIS_URL || 'redis://127.0.0.1:6379';
export const isRedisHealthy = () =>
  Boolean(redisClient && redisHealthy && redisClient.status === 'ready');

export async function disconnectRedis() {
  readyListeners.clear();
  if (!redisClient) return;
  const c = redisClient;
  redisClient = null;
  redisHealthy = false;
  try {
    await c.quit();
  } catch {
    c.disconnect();
  }
}
