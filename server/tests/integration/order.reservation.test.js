import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeProduct } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import { expireReservations } from '../../src/jobs/sweepers.js';
import * as OrderService from '../../src/services/order.service.js';
import Order from '../../src/models/order.model.js';
import Product from '../../src/models/product.model.js';

describe('T2.8 Reservation Expiry, Pending Cap & Order Placement Races (TC-ESC-04/20, TC-ORD-01/02, TC-CONC-09)', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    await stopDb();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it('TC-ORD-02 & TC-ESC-20: rejects own-product purchase (422) and caps pending orders at 3 (429)', async () => {
    const seller = await makeUser({ role: 'seller' });
    const buyer = await makeUser({ role: 'buyer' });

    const ownProd = await makeProduct({ seller: buyer._id, priceInPaise: 50_000 });
    const ownRes = await authed(
      request(app).post('/api/orders').send({ productId: ownProd._id.toString(), deliveryMethod: 'pickup' }),
      buyer
    );
    assert.equal(ownRes.status, 422);
    assert.equal(ownRes.body.error.code, 'CANNOT_BUY_OWN_PRODUCT');

    for (let i = 0; i < 3; i += 1) {
      const p = await makeProduct({ seller: seller._id, priceInPaise: 50_000 });
      const res = await authed(
        request(app).post('/api/orders').send({ productId: p._id.toString(), deliveryMethod: 'digital' }),
        buyer
      );
      assert.equal(res.status, 201);
      assert.ok(res.body.data.order.reservedUntil);
    }

    const p4 = await makeProduct({ seller: seller._id, priceInPaise: 50_000 });
    const capRes = await authed(
      request(app).post('/api/orders').send({ productId: p4._id.toString(), deliveryMethod: 'digital' }),
      buyer
    );
    assert.equal(capRes.status, 429);
    assert.equal(capRes.body.error.code, 'TOO_MANY_PENDING_ORDERS');
    assert.equal((await Product.findById(p4._id)).status, 'active');
  });

  it('TC-ESC-04: expireReservations cancels unpaid pending order after TTL and restores product active', async () => {
    const seller = await makeUser({ role: 'seller' });
    const buyer = await makeUser({ role: 'buyer' });
    const prod = await makeProduct({ seller: seller._id, priceInPaise: 75_000 });

    const t0 = new Date('2026-12-01T10:00:00Z');
    const created = await OrderService.createOrder({
      buyerId: buyer._id,
      productId: prod._id,
      deliveryMethod: 'pickup',
      now: t0,
    });
    assert.equal((await Product.findById(prod._id)).status, 'sold');

    // Before TTL (+10 min)
    const beforeExpiry = await expireReservations({ now: new Date(t0.getTime() + 10 * 60_000) });
    assert.equal(beforeExpiry.expired, 0);

    // After TTL (+35 min)
    const afterExpiry = await expireReservations({ now: new Date(t0.getTime() + 35 * 60_000) });
    assert.equal(afterExpiry.expired, 1);

    const reloadedOrder = await Order.findById(created._id);
    assert.equal(reloadedOrder.escrowStatus, 'cancelled');
    assert.equal(reloadedOrder.cancellationReason, 'reservation_expired');
    assert.equal((await Product.findById(prod._id)).status, 'active');
  });

  it('TC-CONC-09: two concurrent buyers ordering the same product yields one 201 and one 409', async () => {
    const seller = await makeUser({ role: 'seller' });
    const b1 = await makeUser({ role: 'buyer' });
    const b2 = await makeUser({ role: 'buyer' });
    const prod = await makeProduct({ seller: seller._id, priceInPaise: 120_000 });

    const [r1, r2] = await Promise.all([
      authed(request(app).post('/api/orders').send({ productId: prod._id.toString(), deliveryMethod: 'pickup' }), b1),
      authed(request(app).post('/api/orders').send({ productId: prod._id.toString(), deliveryMethod: 'pickup' }), b2),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 409]);
    assert.equal(await Order.countDocuments({ product: prod._id }), 1);
  });
});
