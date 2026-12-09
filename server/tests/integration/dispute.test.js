import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeFundedOrder } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import * as OrderService from '../../src/services/order.service.js';
import * as DisputeService from '../../src/services/dispute.service.js';
import LedgerService from '../../src/services/ledger.service.js';
import Order from '../../src/models/order.model.js';
import Dispute from '../../src/models/dispute.model.js';
import Refund from '../../src/models/refund.model.js';
import JournalEntry from '../../src/models/journalEntry.model.js';
import OutboxEvent from '../../src/models/outboxEvent.model.js';

describe('T3.5 Dispute Lifecycle & Admin Resolution (TC-DSP-01..09, TC-CONC-07)', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    await stopDb();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it('TC-DSP-01..05: enforces party check, dispute deadline, startReview, buyer refund and seller release', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const stranger = await makeUser({ role: 'buyer' });
    const admin = await makeUser({ role: 'admin' });

    const { order: o1 } = await makeFundedOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 100_000 });
    await OrderService.markDelivered({ orderId: o1._id, sellerId: seller._id });

    // Non-party cannot dispute (403); zero AI outbox written
    const strangerRes = await authed(
      request(app).post('/api/disputes').send({
        orderId: String(o1._id),
        reason: 'damaged',
        description: 'Stranger trying to raise dispute on order.',
      }),
      stranger
    );
    assert.equal(strangerRes.status, 403);
    assert.equal(await OutboxEvent.countDocuments({ type: 'AI_SCORE_DISPUTE' }), 0);

    // Closed dispute window returns 409 DISPUTE_WINDOW_CLOSED
    const { order: expiredOrder } = await makeFundedOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 50_000 });
    await OrderService.markDelivered({ orderId: expiredOrder._id, sellerId: seller._id });
    await Order.updateOne(
      { _id: expiredOrder._id },
      { $set: { disputeDeadlineAt: new Date(Date.now() - 10_000) } }
    );
    const lateDispute = await authed(
      request(app).post('/api/disputes').send({
        orderId: String(expiredOrder._id),
        reason: 'damaged',
        description: 'Raised after review deadline closed.',
      }),
      buyer
    );
    assert.equal(lateDispute.status, 409);
    assert.equal(lateDispute.body.error.code, 'DISPUTE_WINDOW_CLOSED');

    // Valid dispute on o1
    const okRes = await authed(
      request(app).post('/api/disputes').send({
        orderId: String(o1._id),
        reason: 'not_as_described',
        description: 'Device screen is cracked and does not boot properly.',
      }),
      buyer
    );
    assert.equal(okRes.status, 201);
    const d1Id = okRes.body.data.dispute._id;

    // Admin moves to under_review and resolves in buyer favor -> REFUND_DECISION
    const revRes = await authed(request(app).post(`/api/admin/disputes/${d1Id}/start-review`).send({}), admin);
    assert.equal(revRes.status, 200);
    assert.equal(revRes.body.data.dispute.status, 'under_review');

    const buyerWin = await authed(
      request(app).patch(`/api/disputes/${d1Id}/resolve`).send({
        resolution: 'buyer',
        adminNotes: 'Verified clear video evidence of cracked screen on arrival.',
      }),
      admin
    );
    assert.equal(buyerWin.status, 200);
    assert.equal((await Order.findById(o1._id)).escrowStatus, 'refunded');
    assert.equal(await Refund.countDocuments({ order: o1._id }), 1);
    assert.equal(await JournalEntry.countDocuments({ eventType: 'REFUND_DECISION', 'refs.orderId': o1._id }), 1);

    // Seller-favor resolution -> RELEASE
    const { order: o2 } = await makeFundedOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 100_000 });
    const d2Res = await authed(
      request(app).post('/api/disputes').send({
        orderId: String(o2._id),
        reason: 'not_received',
        description: 'Buyer claims non-receipt while tracking shows delivery.',
      }),
      buyer
    );
    const sellerWin = await authed(
      request(app).patch(`/api/disputes/${d2Res.body.data.dispute._id}/resolve`).send({
        resolution: 'seller',
        adminNotes: 'Carrier signature proof matches buyer address and phone.',
      }),
      admin
    );
    assert.equal(sellerWin.status, 200);
    assert.equal((await Order.findById(o2._id)).escrowStatus, 'released');
    const wallet = await LedgerService.getWallet(seller._id);
    assert.equal(wallet.availableInPaise, 98_000);
  });

  it('TC-CONC-07: concurrent opposing dispute resolutions allow only one winner', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const admin1 = await makeUser({ role: 'admin' });
    const admin2 = await makeUser({ role: 'admin' });

    const { order } = await makeFundedOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 100_000 });
    const { dispute } = await DisputeService.createDispute({
      orderId: order._id,
      userId: buyer._id,
      reason: 'damaged',
      description: 'Concurrent resolution conflict test description.',
    });

    const [r1, r2] = await Promise.all([
      authed(
        request(app).patch(`/api/disputes/${dispute._id}/resolve`).send({
          resolution: 'buyer',
          adminNotes: 'Resolving in favor of buyer first.',
        }),
        admin1
      ),
      authed(
        request(app).patch(`/api/disputes/${dispute._id}/resolve`).send({
          resolution: 'seller',
          adminNotes: 'Resolving in favor of seller simultaneously.',
        }),
        admin2
      ),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [200, 409]);
    const finalDispute = await Dispute.findById(dispute._id);
    const finalOrder = await Order.findById(order._id);
    if (finalDispute.status === 'resolved_buyer') {
      assert.equal(finalOrder.escrowStatus, 'refunded');
    } else {
      assert.equal(finalDispute.status, 'resolved_seller');
      assert.equal(finalOrder.escrowStatus, 'released');
    }
  });
});
