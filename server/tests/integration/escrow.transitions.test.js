import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeProduct, makeOrder, makeFundedOrder } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import { createFakeQueueAdapter } from '../helpers/fakeQueue.js';
import { setQueueAdapter } from '../../src/jobs/queue.js';
import Order from '../../src/models/order.model.js';
import Product from '../../src/models/product.model.js';
import Dispute from '../../src/models/dispute.model.js';
import JournalEntry from '../../src/models/journalEntry.model.js';

describe('T1.5 / T2.4 Central Escrow Transitions (TC-ESC-02..13, TC-DSP-03)', () => {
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

  it('TC-ESC-02 & TC-ESC-03: buyer or seller cancels pending order and restores product to active', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const p1 = await makeProduct({ seller: seller._id, status: 'sold' });
    const o1 = await makeOrder({
      buyer: buyer._id,
      seller: seller._id,
      product: p1._id,
      escrowStatus: 'pending',
    });

    const r1 = await authed(
      request(app).patch(`/api/orders/${o1._id}/cancel`).send({ reason: 'Changed mind' }),
      buyer
    );
    assert.equal(r1.status, 200);
    assert.equal((await Order.findById(o1._id)).escrowStatus, 'cancelled');
    assert.equal((await Product.findById(p1._id)).status, 'active');

    const p2 = await makeProduct({ seller: seller._id, status: 'sold' });
    const o2 = await makeOrder({
      buyer: buyer._id,
      seller: seller._id,
      product: p2._id,
      escrowStatus: 'pending',
    });
    const r2 = await authed(
      request(app).patch(`/api/orders/${o2._id}/cancel`).send({ reason: 'Out of stock' }),
      seller
    );
    assert.equal(r2.status, 200);
    assert.equal((await Order.findById(o2._id)).escrowStatus, 'cancelled');
  });

  it('TC-ESC-05 & TC-ESC-06: only seller can mark delivered', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const { order } = await makeFundedOrder({ buyer: buyer._id, seller: seller._id });

    const buyerRes = await authed(
      request(app).patch(`/api/orders/${order._id}/mark-delivered`).send({}),
      buyer
    );
    assert.equal(buyerRes.status, 403);

    const sellerRes = await authed(
      request(app).patch(`/api/orders/${order._id}/mark-delivered`).send({ trackingId: 'AWB1' }),
      seller
    );
    assert.equal(sellerRes.status, 200);
    assert.equal((await Order.findById(order._id)).escrowStatus, 'delivered');
  });

  it('TC-ESC-07, TC-ESC-08, TC-ESC-11, TC-ESC-12: confirm-delivery requires {confirm:true}, posts RELEASE once, and replays idempotently', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const { order: o1 } = await makeFundedOrder({
      buyer: buyer._id,
      seller: seller._id,
      amountInPaise: 100_000,
    });
    const { order: o2 } = await makeFundedOrder({
      buyer: buyer._id,
      seller: seller._id,
      amountInPaise: 100_000,
    });
    await authed(
      request(app).patch(`/api/orders/${o2._id}/mark-delivered`).send({ trackingId: 'AWB2' }),
      seller
    );

    const missingConfirm = await authed(
      request(app).post(`/api/payments/confirm-delivery/${o2._id}`).send({}),
      buyer
    );
    assert.equal(missingConfirm.status, 400);

    const earlyRes = await authed(
      request(app).post(`/api/payments/confirm-delivery/${o1._id}`).send({ confirm: true }),
      buyer
    );
    assert.equal(earlyRes.status, 200);
    assert.equal(earlyRes.body.meta.idempotentReplay, false);
    assert.equal((await Order.findById(o1._id)).escrowStatus, 'released');

    const delRes = await authed(
      request(app).post(`/api/payments/confirm-delivery/${o2._id}`).send({ confirm: true }),
      buyer
    );
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.meta.idempotentReplay, false);
    assert.equal((await Order.findById(o2._id)).escrowStatus, 'released');

    // Duplicate confirm returns 200 idempotentReplay with only 1 RELEASE entry
    const replayRes = await authed(
      request(app).post(`/api/payments/confirm-delivery/${o2._id}`).send({ confirm: true }),
      buyer
    );
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.body.meta.idempotentReplay, true);
    const releaseCount = await JournalEntry.countDocuments({
      eventType: 'RELEASE',
      'refs.orderId': o2._id,
    });
    assert.equal(releaseCount, 1);
  });

  it('TC-ESC-13: invalid transitions from terminal states return 409 INVALID_STATE_TRANSITION with currentStatus', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const released = await makeOrder({
      buyer: buyer._id,
      seller: seller._id,
      escrowStatus: 'released',
    });

    const r1 = await authed(
      request(app).patch(`/api/orders/${released._id}/cancel`).send({ reason: 'x' }),
      buyer
    );
    assert.equal(r1.status, 409);
    assert.equal(r1.body.error.code, 'INVALID_STATE_TRANSITION');
    assert.equal(r1.body.error.details.currentStatus, 'released');

    const r2 = await authed(
      request(app).patch(`/api/orders/${released._id}/mark-delivered`).send({}),
      seller
    );
    assert.equal(r2.status, 409);
    assert.equal(r2.body.error.code, 'INVALID_STATE_TRANSITION');
  });

  it('TC-DSP-03: duplicate open dispute returns 409 DISPUTE_ALREADY_OPEN and is atomic', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const order = await makeOrder({
      buyer: buyer._id,
      seller: seller._id,
      escrowStatus: 'funded',
    });

    const d1 = await authed(
      request(app).post('/api/disputes').send({
        orderId: order._id.toString(),
        reason: 'not_received',
        description: 'Seller has not shipped the item yet.',
      }),
      buyer
    );
    assert.equal(d1.status, 201);

    const d2 = await authed(
      request(app).post('/api/disputes').send({
        orderId: order._id.toString(),
        reason: 'not_received',
        description: 'Duplicate dispute attempt here.',
      }),
      seller
    );
    assert.equal(d2.status, 409);
    assert.equal(await Dispute.countDocuments({ order: order._id }), 1);
  });
});
