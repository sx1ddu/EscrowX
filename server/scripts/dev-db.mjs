#!/usr/bin/env node
/**
 * Local development database: a single-node MongoDB *replica set* (required for
 * multi-document transactions) started with mongodb-memory-server, with data
 * persisted in server/.data/mongo so it survives restarts.
 *
 *   npm run dev:db          # listens on 127.0.0.1:27017, replica set "rs0"
 *
 * Matches the default MONGO_URI in .env.example:
 *   mongodb://127.0.0.1:27017/escrowx?replicaSet=rs0
 *
 * Development convenience only (the first run downloads the MongoDB binary,
 * ~80 MB). Use MongoDB Atlas or docker-compose.dev.yml for anything else.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const here = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.resolve(here, '..', '.data', 'mongo');
const port = Number(process.env.DEV_DB_PORT || 27017);
fs.mkdirSync(dbPath, { recursive: true });

const replSet = await MongoMemoryReplSet.create({
  binary: { version: process.env.MONGOMS_VERSION || '7.0.14' },
  replSet: { name: 'rs0', count: 1, storageEngine: 'wiredTiger' },
  instanceOpts: [{ port, dbPath, launchTimeout: 60_000 }],
});

console.log(`[dev-db] MongoDB replica set "rs0" ready at mongodb://127.0.0.1:${port}/?replicaSet=rs0`);
console.log(`[dev-db] Data directory: ${dbPath}`);
console.log('[dev-db] Press Ctrl+C to stop.');

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  await replSet.stop({ doCleanup: false });
  console.log('[dev-db] Stopped (data kept).');
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
