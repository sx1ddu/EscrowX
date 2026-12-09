import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { resetRateLimiters } from '../../src/middlewares/rateLimiter.js';

let replSet = null;

export async function startDb() {
  if (mongoose.connection.readyState === 1 && replSet) {
    return replSet;
  }
  replSet = await MongoMemoryReplSet.create({
    binary: {
      version: process.env.MONGOMS_VERSION || (process.platform === 'win32' ? '6.0.19' : '7.0.14'),
      ...(process.env.MONGOMS_SYSTEM_BINARY
        ? { systemBinary: process.env.MONGOMS_SYSTEM_BINARY }
        : {}),
    },
    replSet: { count: 1, storageEngine: 'wiredTiger' },
    instanceOpts: [{ launchTimeout: 30000 }],
  });
  const uri = replSet.getUri();
  await mongoose.connect(uri, { dbName: 'escrowx_test' });
  await Promise.all(
    Object.values(mongoose.models).map((m) => m.syncIndexes().catch(() => {}))
  );
  return replSet;
}

export async function resetDb() {
  resetRateLimiters();
  if (mongoose.connection.readyState !== 1) return;
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

export async function stopDb() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (replSet) {
    await replSet.stop();
    replSet = null;
  }
}
