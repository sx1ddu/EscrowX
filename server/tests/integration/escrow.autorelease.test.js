import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import '../helpers/setup.js';
import {
  makeUser,
  makeProduct,
  makeOrder,
  makeCapturedAttempt,
  makeFundedOrder,
} from '../helpers/factories.js';
import { createFakeQueueAdapter } from '../helpers/fakeQueue.js';
import { setQueueAdapter } from '../../src/jobs/queue.js';
import { registerEscrowReleaseConsumer } from '../../src/jobs/escrowRelease.job.js';
import { dispatchBatch } from '../../src/jobs/outboxDispatcher.js';
import { releaseDue } from '../../src/jobs/sweepers.js';
import * as OrderService from '../../src/services/order.service.js';
import * as EscrowService from '../../src/services/escrow.service.js';
import { runInTransaction } from '../../src/db/transaction.js';
import Order from '../../src/models/order.model.js';
import Dispute from '../../src/models/dispute.model.js';

describe('T1.4 & T2.4 Auto-Release Only After Delivery (TC-ESC-09/10/14/15/19)', () => {
  let fakeQueue;

  before(async () => {
    await startDb();
  });

  after(async () => {
    setQueueAdapter(null);
    await stopDb();
  });

  beforeEach(async () => {
    fakeQueue = createFakeQueueAdapter();
    setQueueAdapter(fakeQueue);
    registerEscrowReleaseConsumer();
    await resetDb();
  });

  it('TC-ESC-14: fundFromCapture schedules NO auto-release job; funded order never auto-releases', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const product = await makeProduct({ seller: seller._id, priceInPaise: 100_000 });
    const order = await makeOrder({
      buyer: buyer._id,
      seller: seller._id,
      product: product._id,
      amountInPaise: 100_000,
      escrowStatus: 'pending',
    });
    const attempt = await makeCapturedAttempt({ order });

    await runInTransaction((session) =>
      EscrowService.fundFromCapture({ orderId: order._id, attempt }, session)
    );
    await dispatchBatch();
    assert.equal(
      fakeQueue.jobs.filter((j) => j.name === 'escrow-release').length,
      0
    );

    const plus6Days = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000);
    const sweeperRes = await releaseDue({ now: plus6Days });
    assert.equal(sweeperRes.released, 0);

    const directRes = await EscrowService.releaseDueOrder({
      orderId: order._id,
      now: plus6Days,
    });
    assert.equal(directRes.released, false);

    const reloaded = await Order.findById(order._id);
    assert.equal(reloaded.escrowStatus, 'funded');
  });

  it('TC-ESC-09 & TC-ESC-10: markDelivered enqueues release:<orderId>:<stateVersion>; releaseDueOrder releases only when autoReleaseAt <= now', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const { order } = await makeFundedOrder({
      buyer: buyer._id,
      seller: seller._id,
      amountInPaise: 100_000,
    });

    const t0 = new Date('2026-12-01T00:00:00Z');
    const delivered = await OrderService.markDelivered({
      orderId: order._id,
      sellerId: seller._id,
      trackingId: 'TRK123',
      now: t0,
    });
    assert.equal(delivered.escrowStatus, 'delivered');
    assert.ok(delivered.autoReleaseAt);

    await dispatchBatch();
    const releaseJobs = fakeQueue.jobs.filter((j) => j.id.startsWith('release:'));
    assert.equal(releaseJobs.length, 1);
    assert.equal(releaseJobs[0].id, `release:${order._id}:${delivered.stateVersion}`);

    const plus3Days = new Date(t0.getTime() + 3 * 24 * 60 * 60 * 1000);
    const notDue = await EscrowService.releaseDueOrder({ orderId: order._id, now: plus3Days });
    assert.equal(notDue.released, false);

    const plus8Days = new Date(t0.getTime() + 8 * 24 * 60 * 60 * 1000);
    const due = await EscrowService.releaseDueOrder({ orderId: order._id, now: plus8Days });
    assert.equal(due.released, true);

    const finalOrder = await Order.findById(order._id);
    assert.equal(finalOrder.escrowStatus, 'released');
  });

  it('TC-ESC-15: disputed order with past autoReleaseAt is never auto-released', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const past = new Date(Date.now() - 86_400_000);
    const order = await makeOrder({
      buyer: buyer._id,
      seller: seller._id,
      escrowStatus: 'disputed',
      autoReleaseAt: past,
    });
    await Dispute.create({
      order: order._id,
      raisedBy: buyer._id,
      against: seller._id,
      reason: 'not_received',
      description: 'Item never arrived after shipping deadline.',
      status: 'open',
    });

    const res = await EscrowService.releaseDueOrder({ orderId: order._id });
    assert.equal(res.released, false);
    const reloaded = await Order.findById(order._id);
    assert.equal(reloaded.escrowStatus, 'disputed');
  });

  it('TC-ESC-19: sweeper releaseDue recovers and releases due delivered orders even when queue is emptied', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const { order } = await makeFundedOrder({
      buyer: buyer._id,
      seller: seller._id,
      amountInPaise: 100_000,
    });

    const t0 = new Date('2026-12-01T00:00:00Z');
    await OrderService.markDelivered({ orderId: order._id, sellerId: seller._id, now: t0 });
    await dispatchBatch();
    fakeQueue.clear();

    const plus8Days = new Date(t0.getTime() + 8 * 24 * 60 * 60 * 1000);
    const res = await releaseDue({ now: plus8Days });
    assert.equal(res.released, 1);

    const finalOrder = await Order.findById(order._id);
    assert.equal(finalOrder.escrowStatus, 'released');
  });
});
