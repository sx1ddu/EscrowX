import Redis from 'ioredis';
import logger from '../utils/logger.js';

let redisClient = null;
let redisHealthy = false;

export function connectRedis(redisUrl = process.env.REDIS_URL || 'redis://localhost:6379') {
  if (redisClient) return redisClient;

  redisClient = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 2000,
    lazyConnect: false,
    retryStrategy(times) {
      if (times > 5) return null;
      return Math.min(times * 500, 3000);
    },
  });

  redisClient.on('ready', () => {
    redisHealthy = true;
    logger.info('Redis Connected');
  });
  redisClient.on('close', () => {
    redisHealthy = false;
  });
  redisClient.on('error', (err) => {
    redisHealthy = false;
    logger.warn(`Redis unavailable (degraded fail-open): ${err.message}`);
  });

  return redisClient;
}

export const getRedis = () => redisClient;
export const getCacheClient = () => redisClient;
export const getBullConnection = () => process.env.REDIS_URL || 'redis://localhost:6379';
export const isRedisHealthy = () => Boolean(redisClient && redisHealthy && redisClient.status === 'ready');

export async function disconnectRedis() {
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
