import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import '../helpers/setup.js';
import { makeUser, makeFundedOrder } from '../helpers/factories.js';
import { setNotificationOverrides } from '../../src/services/notification.service.js';
import { enqueueOutbox } from '../../src/services/outbox.service.js';
import { dispatchBatch, reclaimStuckOutbox } from '../../src/jobs/outboxDispatcher.js';
import { runInTransaction } from '../../src/db/transaction.js';
import * as OrderService from '../../src/services/order.service.js';
import * as EscrowService from '../../src/services/escrow.service.js';
import OutboxEvent from '../../src/models/outboxEvent.model.js';
import AuditLog from '../../src/models/auditLog.model.js';

describe('T2.3 Transactional Outbox & Immutable Audit Log (TC-REL-03, TC-AUD-01)', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    setNotificationOverrides({});
    await stopDb();
  });

  beforeEach(async () => {
    setNotificationOverrides({});
    await resetDb();
  });

  it('AC-T2.3-1: enqueueOutbox inside an aborted transaction leaves zero rows', async () => {
    await assert.rejects(
      () =>
        runInTransaction(async (session) => {
          await enqueueOutbox(
            [
              {
                type: 'NOTIFY',
                payload: { userIds: ['u1'], event: 'X', data: {} },
                dedupeKey: 'abort:test:1',
              },
            ],
            session
          );
          throw new Error('Forced abort');
        }),
      /Forced abort/
    );
    assert.equal(await OutboxEvent.countDocuments(), 0);
  });

  it('TC-REL-03: retries transient failure with backoff and reclaims stuck processing rows', async () => {
    let calls = 0;
    const delivered = [];
    setNotificationOverrides({
      notifyUser: (uid, ev, data) => {
        calls += 1;
        if (calls === 1) throw new Error('Transient socket error');
        delivered.push({ uid, ev, data });
      },
    });

    const t0 = new Date();
    await runInTransaction((session) =>
      enqueueOutbox(
        [
          {
            type: 'NOTIFY',
            payload: { userIds: ['u1'], event: 'PING', data: { ok: true } },
            dedupeKey: 'retry:test:1',
            availableAt: t0,
          },
        ],
        session
      )
    );

    const first = await dispatchBatch({ now: t0 });
    assert.equal(first.failed, 1);

    // Retry after backoff (10s+)
    const second = await dispatchBatch({ now: new Date(t0.getTime() + 15_000) });
    assert.equal(second.succeeded, 1);
    assert.equal(delivered.length, 1);

    // Simulate worker crash leaving row stuck in 'processing' past lockedUntil
    await OutboxEvent.create({
      type: 'NOTIFY',
      payload: { userIds: ['u2'], event: 'RECLAIM', data: {} },
      status: 'processing',
      attempts: 1,
      lockedUntil: new Date(t0.getTime() - 60_000),
      availableAt: new Date(t0.getTime() - 60_000),
    });

    const reclaimed = await reclaimStuckOutbox({ now: new Date(t0.getTime() + 30_000) });
    assert.equal(reclaimed.reclaimed, 1);
    const doneAfter = await dispatchBatch({ now: new Date(t0.getTime() + 30_000) });
    assert.equal(doneAfter.succeeded, 1);
  });

  it('TC-AUD-01: AuditLog is immutable and records financial escrow transitions', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const { order } = await makeFundedOrder({
      buyer: buyer._id,
      seller: seller._id,
      amountInPaise: 100_000,
    });
    await OrderService.markDelivered({ orderId: order._id, sellerId: seller._id });
    await EscrowService.confirmDelivery({ orderId: order._id, buyerId: buyer._id });

    const logs = await AuditLog.find({ 'target.id': String(order._id) }).lean();
    const actions = logs.map((l) => l.action);
    assert.ok(actions.includes('ESCROW_FUNDED'));
    assert.ok(actions.includes('ORDER_DELIVERED'));
    assert.ok(actions.includes('ESCROW_RELEASED'));

    await assert.rejects(
      () => AuditLog.updateOne({ _id: logs[0]._id }, { $set: { action: 'TAMPER' } }),
      /immutable/i
    );
    await assert.rejects(() => AuditLog.deleteOne({ _id: logs[0]._id }), /immutable/i);
  });
});
