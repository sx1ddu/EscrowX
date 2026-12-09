import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeFundedOrder } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import { refundNoShow } from '../../src/jobs/sweepers.js';
import Order from '../../src/models/order.model.js';
import Product from '../../src/models/product.model.js';
import Refund from '../../src/models/refund.model.js';
import JournalEntry from '../../src/models/journalEntry.model.js';

describe('T2.7 Ship-By Deadline, No-Show Auto-Refund & Seller Cancel Funded (TC-ESC-14/16/17/18)', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    await stopDb();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it('TC-ESC-16 & TC-ESC-17: buyer refund-unshipped fails with 409 PRECONDITION_FAILED before shipByAt and refunds after', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const t0 = new Date();
    const { order } = await makeFundedOrder({
      buyer: buyer._id,
      seller: seller._id,
      amountInPaise: 100_000,
      fundedAt: t0,
    });
    assert.ok(order.shipByAt);

    // Before shipByAt
    const earlyRes = await authed(
      request(app).post(`/api/orders/${order._id}/refund-unshipped`).send({}),
      buyer
    );
    assert.equal(earlyRes.status, 409);
    assert.equal(earlyRes.body.error.code, 'PRECONDITION_FAILED');
    assert.equal((await Order.findById(order._id)).escrowStatus, 'funded');

    // Move shipByAt into the past
    await Order.updateOne(
      { _id: order._id },
      { $set: { shipByAt: new Date(Date.now() - 60_000) } }
    );

    const okRes = await authed(
      request(app).post(`/api/orders/${order._id}/refund-unshipped`).send({}),
      buyer
    );
    assert.equal(okRes.status, 200);

    const finalOrder = await Order.findById(order._id);
    assert.equal(finalOrder.escrowStatus, 'refunded');
    assert.equal(finalOrder.refundReason, 'seller_no_show_buyer_request');
    assert.equal((await Product.findById(finalOrder.product)).status, 'paused');
    assert.equal(
      await JournalEntry.countDocuments({ eventType: 'REFUND_DECISION', 'refs.orderId': order._id }),
      1
    );
    assert.equal(await Refund.countDocuments({ order: order._id, status: 'pending' }), 1);
  });

  it('TC-ESC-14: refundNoShow sweeper refunds funded order at shipByAt + grace', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const t0 = new Date();
    const { order } = await makeFundedOrder({
      buyer: buyer._id,
      seller: seller._id,
      amountInPaise: 100_000,
      fundedAt: t0,
    });

    // At +6 days (shipByAt = +5d, grace = 3d -> +8d cutoff): should NOT refund yet
    const plus6Days = new Date(t0.getTime() + 6 * 24 * 60 * 60 * 1000);
    const earlySweep = await refundNoShow({ now: plus6Days });
    assert.equal(earlySweep.refunded, 0);
    assert.equal((await Order.findById(order._id)).escrowStatus, 'funded');

    // At +9 days: past shipByAt + grace -> E-13 triggers
    const plus9Days = new Date(t0.getTime() + 9 * 24 * 60 * 60 * 1000);
    const lateSweep = await refundNoShow({ now: plus9Days });
    assert.equal(lateSweep.refunded, 1);

    const finalOrder = await Order.findById(order._id);
    assert.equal(finalOrder.escrowStatus, 'refunded');
    assert.equal(finalOrder.refundReason, 'seller_no_show_auto');
    assert.equal(
      await JournalEntry.countDocuments({ eventType: 'REFUND_DECISION', 'refs.orderId': order._id }),
      1
    );
  });

  it('TC-ESC-18: seller-cancel on funded order refunds buyer in full via E-14', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const { order } = await makeFundedOrder({
      buyer: buyer._id,
      seller: seller._id,
      amountInPaise: 100_000,
    });

    const res = await authed(
      request(app)
        .post(`/api/orders/${order._id}/seller-cancel`)
        .send({ reason: 'Item damaged in storage prior to shipping' }),
      seller
    );
    assert.equal(res.status, 200);

    const finalOrder = await Order.findById(order._id);
    assert.equal(finalOrder.escrowStatus, 'refunded');
    assert.equal(finalOrder.refundReason, 'seller_cancelled_after_payment');
    const ref = await Refund.findOne({ order: order._id }).lean();
    assert.equal(ref.amountInPaise, 100_000);
  });
});
