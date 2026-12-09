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
import * as OrderService from '../../src/services/order.service.js';
import * as EscrowService from '../../src/services/escrow.service.js';
import * as DisputeService from '../../src/services/dispute.service.js';
import LedgerService from '../../src/services/ledger.service.js';
import { runInTransaction } from '../../src/db/transaction.js';
import Order from '../../src/models/order.model.js';
import Dispute from '../../src/models/dispute.model.js';
import JournalEntry from '../../src/models/journalEntry.model.js';

describe('T1.5 / T2.4 Concurrency Races (TC-CONC-01, TC-CONC-02, TC-CONC-03, TC-CONC-06)', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    setQueueAdapter(null);
    await stopDb();
  });

  beforeEach(async () => {
    setQueueAdapter(createFakeQueueAdapter());
    await resetDb();
  });

  it('TC-CONC-01: confirm x confirm (50 iterations) yields 1 RELEASE entry and exact seller wallet', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });

    for (let i = 0; i < 50; i++) {
      const { order } = await makeFundedOrder({
        buyer: buyer._id,
        seller: seller._id,
        amountInPaise: 100_000,
      });
      await OrderService.markDelivered({ orderId: order._id, sellerId: seller._id });

      const results = await Promise.allSettled([
        EscrowService.confirmDelivery({ orderId: order._id, buyerId: buyer._id }),
        EscrowService.confirmDelivery({ orderId: order._id, buyerId: buyer._id }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      assert.ok(fulfilled.length >= 1, `Iteration ${i}: expected winner`);

      const finalOrder = await Order.findById(order._id);
      assert.equal(finalOrder.escrowStatus, 'released');

      const releaseEntries = await JournalEntry.countDocuments({
        eventType: 'RELEASE',
        'refs.orderId': order._id,
      });
      assert.equal(releaseEntries, 1, `Iteration ${i}: expected exactly 1 RELEASE entry`);
    }

    const wallet = await LedgerService.getWallet(seller._id);
    assert.equal(wallet.availableInPaise, 50 * 98_000);
  });

  it('TC-CONC-02: confirm vs dispute raise (50 iterations) leaves no dispute when released', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });

    for (let i = 0; i < 50; i++) {
      const { order } = await makeFundedOrder({
        buyer: buyer._id,
        seller: seller._id,
        amountInPaise: 100_000,
      });
      await OrderService.markDelivered({ orderId: order._id, sellerId: seller._id });

      const results = await Promise.allSettled([
        EscrowService.confirmDelivery({ orderId: order._id, buyerId: buyer._id }),
        DisputeService.createDispute({
          orderId: order._id,
          userId: buyer._id,
          reason: 'damaged',
          description: 'Item arrived damaged in transit packaging.',
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      assert.equal(fulfilled.length, 1, `Iteration ${i}: expected exactly 1 winner`);

      const finalOrder = await Order.findById(order._id);
      const disputeCount = await Dispute.countDocuments({ order: order._id });
      assert.ok(['released', 'disputed'].includes(finalOrder.escrowStatus));
      if (finalOrder.escrowStatus === 'released') {
        assert.equal(disputeCount, 0);
      } else {
        assert.equal(disputeCount, 1);
      }
    }
  });

  it('TC-CONC-03: auto-release vs dispute raise at deadline (50 iterations) never releases with open dispute', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });

    for (let i = 0; i < 50; i++) {
      const tNow = new Date('2026-12-10T00:00:00Z');
      const { order: funded } = await makeFundedOrder({
        buyer: buyer._id,
        seller: seller._id,
        amountInPaise: 100_000,
      });
      await OrderService.markDelivered({
        orderId: funded._id,
        sellerId: seller._id,
        now: new Date(tNow.getTime() - 8 * 24 * 60 * 60 * 1000),
      });
      // Force disputeDeadline slightly after tNow to trigger race at exact expiry boundary
      await Order.updateOne(
        { _id: funded._id },
        {
          $set: {
            autoReleaseAt: new Date(tNow.getTime() - 1000),
            disputeDeadlineAt: new Date(tNow.getTime() + 60_000),
          },
        }
      );

      await Promise.allSettled([
        EscrowService.releaseDueOrder({ orderId: funded._id, now: tNow }),
        DisputeService.createDispute({
          orderId: funded._id,
          userId: buyer._id,
          reason: 'not_as_described',
          description: 'Item does not match listing description.',
          now: tNow,
        }),
      ]);

      const finalOrder = await Order.findById(funded._id);
      const openDisputes = await Dispute.countDocuments({
        order: funded._id,
        status: { $in: ['open', 'under_review'] },
      });
      if (finalOrder.escrowStatus === 'released') {
        assert.equal(openDisputes, 0);
      } else {
        assert.equal(finalOrder.escrowStatus, 'disputed');
        assert.equal(openDisputes, 1);
      }
    }
  });

  it('TC-CONC-06: cancel vs fundFromCapture (50 iterations) ends in one consistent state', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });

    for (let i = 0; i < 50; i++) {
      const product = await makeProduct({ seller: seller._id, status: 'sold' });
      const order = await makeOrder({
        buyer: buyer._id,
        seller: seller._id,
        product: product._id,
        escrowStatus: 'pending',
        amountInPaise: 100_000,
      });
      const attempt = await makeCapturedAttempt({ order, paymentId: `pay_race_${i}` });

      await Promise.allSettled([
        OrderService.cancelOrder({
          orderId: order._id,
          actorId: seller._id,
          reason: 'Cancel race',
        }),
        runInTransaction((session) =>
          EscrowService.fundFromCapture({ orderId: order._id, attempt }, session)
        ),
      ]);

      const finalOrder = await Order.findById(order._id);
      assert.ok(['funded', 'cancelled'].includes(finalOrder.escrowStatus));
      const fundEntries = await JournalEntry.countDocuments({
        eventType: 'FUND',
        'refs.orderId': order._id,
      });
      assert.equal(fundEntries, finalOrder.escrowStatus === 'funded' ? 1 : 0);
    }
  });
});
