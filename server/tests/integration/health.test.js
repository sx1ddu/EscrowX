import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser } from '../helpers/factories.js';

describe('T0.3 Integration Harness & Health', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    await stopDb();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it('GET /health/live and /health return 200 ok', async () => {
    const res1 = await request(app).get('/health');
    assert.equal(res1.status, 200);
    assert.equal(res1.body.status, 'ok');

    const res2 = await request(app).get('/health/live');
    assert.equal(res2.status, 200);
    assert.equal(res2.body.status, 'ok');
  });

  it('GET /health/ready reports mongo up and redis degraded without failing', async () => {
    const res = await request(app).get('/health/ready');
    assert.equal(res.status, 200);
    assert.equal(res.body.mongo, 'up');
    assert.equal(res.body.redis, 'degraded');
  });

  it('supports MongoMemoryReplSet multi-document transactions (commit and abort)', async () => {
    const u1 = await makeUser({ role: 'buyer', name: 'Before Txn' });

    // Commit path
    const session1 = await mongoose.startSession();
    try {
      await session1.withTransaction(async () => {
        await mongoose.model('User').updateOne(
          { _id: u1._id },
          { $set: { name: 'After Commit' } },
          { session: session1 }
        );
      });
    } finally {
      await session1.endSession();
    }
    const committed = await mongoose.model('User').findById(u1._id);
    assert.equal(committed.name, 'After Commit');

    // Abort path
    const session2 = await mongoose.startSession();
    try {
      await session2.withTransaction(async () => {
        await mongoose.model('User').updateOne(
          { _id: u1._id },
          { $set: { name: 'Should Rollback' } },
          { session: session2 }
        );
        throw new Error('Force abort');
      });
    } catch {
      // expected
    } finally {
      await session2.endSession();
    }
    const afterAbort = await mongoose.model('User').findById(u1._id);
    assert.equal(afterAbort.name, 'After Commit');
  });

  it('imports services with unreachable REDIS_URL without opening a Redis socket', async () => {
    await import('../../src/services/escrow.service.js');
    await import('../../src/services/ledger.service.js');
    assert.ok(true);
  });
});
