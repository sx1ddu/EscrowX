import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeOrder } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import Order from '../../src/models/order.model.js';

describe('TC-SEC-01 Removed Unauthenticated Escrow Release Endpoint', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    await stopDb();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it('returns 404 for anonymous, buyer, and seller calls and keeps order funded', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const order = await makeOrder({
      buyer: buyer._id,
      seller: seller._id,
      escrowStatus: 'funded',
    });

    const anonRes = await request(app).post(`/api/payments/release-auto/${order._id}`);
    assert.equal(anonRes.status, 404);

    const buyerRes = await authed(
      request(app).post(`/api/payments/release-auto/${order._id}`),
      buyer
    );
    assert.equal(buyerRes.status, 404);

    const sellerRes = await authed(
      request(app).post(`/api/payments/release-auto/${order._id}`),
      seller
    );
    assert.equal(sellerRes.status, 404);

    const reloaded = await Order.findById(order._id);
    assert.equal(reloaded.escrowStatus, 'funded');
  });
});
