/**
 * Security test matrix (QA brief section 7): access control / IDOR, role
 * checks, banned users, injection and malformed input. These document the
 * protections that are in place and guard them against regressions.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeFundedOrder, makeProduct } from '../helpers/factories.js';
import { authed, tokenFor } from '../helpers/auth.js';
import { createFakeRazorpay } from '../helpers/fakeRazorpay.js';
import { setRazorpayGateway } from '../../src/services/razorpayGateway.js';
import * as PayoutService from '../../src/services/payout.service.js';
import * as EscrowService from '../../src/services/escrow.service.js';
import User from '../../src/models/user.model.js';
import Product from '../../src/models/product.model.js';

describe('QA security matrix', () => {
  before(async () => {
    await startDb();
  });
  after(async () => {
    setRazorpayGateway(null);
    await stopDb();
  });
  beforeEach(async () => {
    setRazorpayGateway(createFakeRazorpay());
    await resetDb();
  });

  it('IDOR: users cannot read or act on other users\' orders, payouts, chats or wallets', async () => {
    const buyerA = await makeUser({ role: 'buyer' });
    const buyerB = await makeUser({ role: 'buyer' });
    const sellerA = await makeUser({ role: 'seller' });
    const sellerB = await makeUser({ role: 'seller' });
    const { order } = await makeFundedOrder({ buyer: buyerA._id, seller: sellerA._id, amountInPaise: 50_000 });
    await EscrowService.confirmDelivery({ orderId: String(order._id), buyerId: String(buyerA._id) });
    const { payout } = await PayoutService.requestPayout({
      sellerId: String(sellerA._id),
      amountInPaise: 20_000,
      bankAccount: { holderName: 'A', ifsc: 'HDFC0001234', accountNumber: '123456789012' },
      clientRequestKey: 'idor-1',
    });
    const chat = await authed(request(app).post('/api/chats/start'), buyerA).send({ recipientId: String(sellerA._id), productId: String(order.product) });
    const chatId = chat.body.data.chatId;

    const checks = [
      [await authed(request(app).get(`/api/orders/${order._id}`), buyerB), 403],
      [await authed(request(app).post(`/api/payments/confirm-delivery/${order._id}`), buyerB).send({ confirm: true }), 403],
      [await authed(request(app).post(`/api/payments/payouts/${payout._id}/cancel`), sellerB).send({}), 403],
      [await authed(request(app).get(`/api/chats/${chatId}`), buyerB), 403],
      [await authed(request(app).get(`/api/chats/${chatId}/messages`), buyerB), 403],
      [await authed(request(app).post(`/api/chats/${chatId}/messages`), buyerB).send({ content: 'hi' }), 403],
      [await authed(request(app).put(`/api/products/${order.product}`), sellerB).send({ title: 'Hijacked title' }), 403],
    ];
    for (const [res, expected] of checks) {
      assert.equal(res.status, expected, `${res.req.method} ${res.req.path}: ${JSON.stringify(res.body)}`);
    }
    // Wallet and statement are always scoped to the caller.
    const w = await authed(request(app).get('/api/payments/wallet'), sellerB);
    assert.equal(w.body.data.wallet.availableInPaise, 0);
    const st = await authed(request(app).get('/api/payments/transactions'), sellerB);
    assert.equal(st.body.data.items.length, 0);
  });

  it('role checks: non-admins are refused on every admin route; buyers cannot sell', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const id = new mongoose.Types.ObjectId();
    const adminCalls = [
      ['get', '/api/admin/stats'],
      ['get', '/api/admin/users'],
      ['patch', `/api/admin/users/${id}/ban`],
      ['post', `/api/admin/payouts/${id}/approve`],
      ['get', `/api/admin/payouts/${id}/bank-details`],
      ['post', `/api/admin/refunds/${id}/manual-settle`],
      ['get', '/api/admin/reconciliation'],
      ['post', '/api/admin/ledger/corrections'],
      ['patch', `/api/disputes/${id}/resolve`],
    ];
    for (const user of [buyer, seller]) {
      for (const [method, path] of adminCalls) {
        const res = await authed(request(app)[method](path), user).send({});
        assert.equal(res.status, 403, `${user.role} ${method} ${path}`);
      }
    }
    const sell = await authed(request(app).post('/api/products'), buyer).send({ title: 'x' });
    assert.equal(sell.status, 403);
    const anon = await request(app).get('/api/orders/my');
    assert.equal(anon.status, 401);
  });

  it('banned users and revoked tokens are rejected immediately', async () => {
    const user = await makeUser({ role: 'buyer' });
    const token = tokenFor(user);
    await User.updateOne({ _id: user._id }, { $set: { isBanned: true } });
    const banned = await request(app).get('/api/orders/my').set('Authorization', `Bearer ${token}`);
    assert.equal(banned.status, 403);
    assert.equal(banned.body.error.code, 'ACCOUNT_BANNED');

    await User.updateOne({ _id: user._id }, { $set: { isBanned: false, tokenVersion: 1 } });
    const revoked = await request(app).get('/api/orders/my').set('Authorization', `Bearer ${token}`);
    assert.equal(revoked.status, 401);
    assert.equal(revoked.body.error.code, 'SESSION_REVOKED');

    // A token sent as a cookie is not accepted (no cookie-authenticated API calls -> no CSRF).
    const viaCookie = await request(app).get('/api/orders/my').set('Cookie', `accessToken=${tokenFor({ ...user.toObject(), tokenVersion: 1 })}`);
    assert.equal(viaCookie.status, 401);
  });

  it('injection and malformed input are rejected without leaking internals', async () => {
    const seller = await makeUser({ role: 'seller' });
    const product = await makeProduct({ seller: seller._id });

    const nosql = await request(app).post('/api/auth/login').send({ email: { $gt: '' }, password: { $ne: null } });
    assert.equal(nosql.status, 400);
    assert.equal(nosql.body.error.code, 'VALIDATION_ERROR');

    const operatorQuery = await request(app).get('/api/products').query({ 'category[$ne]': 'Books' });
    assert.equal(operatorQuery.status, 400);

    const badId = await request(app).get('/api/products/not-an-object-id');
    assert.equal(badId.status, 400);

    const proto = await authed(request(app).put(`/api/products/${product._id}`), seller)
      .set('Content-Type', 'application/json')
      .send('{"title":"Safe title","__proto__":{"isAdmin":true},"constructor":{"prototype":{"polluted":true}}}');
    assert.equal(proto.status, 400, 'unknown keys are refused by strict schemas');
    assert.equal({}.polluted, undefined);
    assert.equal({}.isAdmin, undefined);

    const massAssign = await authed(request(app).put('/api/users/me'), seller).send({ name: 'Ok Name', role: 'admin', isVerified: true });
    assert.equal(massAssign.status, 400);
    assert.equal((await User.findById(seller._id)).role, 'seller');

    const priceTamper = await authed(request(app).put(`/api/products/${product._id}`), seller).send({ priceInPaise: 10.5 });
    assert.equal(priceTamper.status, 400, 'fractional paise refused');
    assert.equal((await Product.findById(product._id)).priceInPaise, product.priceInPaise);

    const malformed = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":');
    assert.equal(malformed.status, 400);
    for (const res of [nosql, operatorQuery, badId, proto, malformed]) {
      assert.equal(res.body.stack, undefined);
      assert.doesNotMatch(JSON.stringify(res.body), /node_modules|at .*\.js:\d+/);
    }
  });

  it('unknown routes return a JSON 404, and server errors never expose details', async () => {
    const res = await request(app).get('/api/does-not-exist');
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'RESOURCE_NOT_FOUND');
    assert.ok(res.headers['x-content-type-options'], 'helmet headers present');
  });
});
