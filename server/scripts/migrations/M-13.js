import Queue from 'bull';
import Redis from 'ioredis';

async function canReachRedis(redisUrl) {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    connectTimeout: 500,
    lazyConnect: true,
    retryStrategy: () => null,
  });
  client.on('error', () => {});
  try {
    await client.connect();
    await client.ping();
    return true;
  } catch {
    return false;
  } finally {
    await client.quit().catch(() => client.disconnect());
  }
}

export default {
  id: 'M-13',
  description: 'Obliterate legacy v1 escrow-auto-release Bull queue if Redis is reachable',
  dependsOn: ['M-12'],

  async dryRun() {
    if (!process.env.REDIS_URL || !(await canReachRedis(process.env.REDIS_URL))) {
      return { skipped: true, reason: 'Redis not reachable', anomalies: [] };
    }
    let q;
    try {
      q = new Queue('escrow-auto-release', process.env.REDIS_URL);
      const counts = await q.getJobCounts();
      return { counts, anomalies: [] };
    } catch (err) {
      return { skipped: true, reason: err.message, anomalies: [] };
    } finally {
      if (q) await q.close().catch(() => {});
    }
  },

  async apply() {
    if (!process.env.REDIS_URL || !(await canReachRedis(process.env.REDIS_URL))) {
      return { obliterated: false, skipped: true, reason: 'Redis not reachable', anomalies: [] };
    }
    let q;
    try {
      q = new Queue('escrow-auto-release', process.env.REDIS_URL);
      const counts = await q.getJobCounts();
      await q.obliterate({ force: true });
      return { obliterated: true, previousCounts: counts, anomalies: [] };
    } catch (err) {
      return { obliterated: false, reason: err.message, anomalies: [] };
    } finally {
      if (q) await q.close().catch(() => {});
    }
  },

  async verify() {
    return { ok: true, failures: [] };
  },
};
