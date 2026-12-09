import { getRedis } from '../config/redis.js';

const VERSION_KEY = 'products:v';

async function getVersion() {
  const redis = getRedis();
  if (!redis) return '0';
  try {
    const v = await Promise.race([
      redis.get(VERSION_KEY),
      new Promise((_, reject) => setTimeout(() => reject(new Error('redis timeout')), 250)),
    ]);
    return v || '0';
  } catch {
    return '0';
  }
}

export async function getCached(key) {
  const redis = getRedis();
  if (!redis) return null;
  try {
    const v = await getVersion();
    const raw = await Promise.race([
      redis.get(`v${v}:${key}`),
      new Promise((_, reject) => setTimeout(() => reject(new Error('redis timeout')), 250)),
    ]);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function setCached(key, value, ttlSec = 60) {
  const redis = getRedis();
  if (!redis) return;
  try {
    const v = await getVersion();
    await Promise.race([
      redis.setex(`v${v}:${key}`, ttlSec, JSON.stringify(value)),
      new Promise((_, reject) => setTimeout(() => reject(new Error('redis timeout')), 250)),
    ]);
  } catch {
    // Fail-open
  }
}

export async function bumpVersion() {
  const redis = getRedis();
  if (!redis) return;
  try {
    await Promise.race([
      redis.incr(VERSION_KEY),
      new Promise((_, reject) => setTimeout(() => reject(new Error('redis timeout')), 250)),
    ]);
  } catch {
    // Fail-open
  }
}
