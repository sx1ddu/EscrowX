import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeOrder } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';

function hasKeyDeep(obj, targetKey) {
  if (!obj || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) return obj.some((item) => hasKeyDeep(item, targetKey));
  for (const [k, v] of Object.entries(obj)) {
    if (k === targetKey) return true;
    if (hasKeyDeep(v, targetKey)) return true;
  }
  return false;
}

describe('TC-SEC-03 Order Detail Counterparty Wallet Exposure', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    await stopDb();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it('never includes wallet anywhere in GET /orders/:id response', async () => {
    const buyer = await makeUser({ role: 'buyer', wallet: { balance: 1500, currency: 'INR' } });
    const seller = await makeUser({ role: 'seller', wallet: { balance: 99000, currency: 'INR' } });
    const order = await makeOrder({ buyer: buyer._id, seller: seller._id });

    const res = await authed(request(app).get(`/api/orders/${order._id}`), buyer);
    assert.equal(res.status, 200);
    assert.equal(hasKeyDeep(res.body, 'wallet'), false);
    assert.deepEqual(
      Object.keys(res.body.data.order.seller).sort(),
      ['_id', 'avatar', 'email', 'name', 'rating'].sort()
    );
  });
});
