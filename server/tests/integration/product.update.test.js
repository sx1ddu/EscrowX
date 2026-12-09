import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeProduct, makeOrder } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import Product from '../../src/models/product.model.js';

describe('T1.6 Product Update Allow-List & Seller Status (TC-SEC-04, TC-CAT-03)', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    await stopDb();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it('TC-SEC-04: rejects mass assignment keys on PUT /products/:id with 400 and leaves product unchanged', async () => {
    const seller = await makeUser({ role: 'seller' });
    const otherUser = await makeUser({ role: 'seller' });
    const product = await makeProduct({ seller: seller._id, status: 'sold', priceInPaise: 150_000 });

    const res = await authed(
      request(app).put(`/api/products/${product._id}`).send({
        status: 'active',
        seller: otherUser._id.toString(),
        isFeatured: true,
        views: 999,
      }),
      seller
    );
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');

    const reloaded = await Product.findById(product._id);
    assert.equal(reloaded.status, 'sold');
    assert.equal(String(reloaded.seller), String(seller._id));
    assert.equal(reloaded.isFeatured, false);
    assert.equal(reloaded.views, 0);
  });

  it('TC-CAT-03: allows title update, rejects price change while order active, and toggles active<->paused unless order active', async () => {
    const seller = await makeUser({ role: 'seller' });
    const buyer = await makeUser({ role: 'buyer' });
    const product = await makeProduct({ seller: seller._id, status: 'active', priceInPaise: 150_000 });

    const okUpdate = await authed(
      request(app).put(`/api/products/${product._id}`).send({ title: 'Updated Laptop Title' }),
      seller
    );
    assert.equal(okUpdate.status, 200);
    assert.equal(okUpdate.body.data.product.title, 'Updated Laptop Title');

    const pauseRes = await authed(
      request(app).patch(`/api/products/${product._id}/status`).send({ status: 'paused' }),
      seller
    );
    assert.equal(pauseRes.status, 200);
    assert.equal(pauseRes.body.data.product.status, 'paused');

    const activateRes = await authed(
      request(app).patch(`/api/products/${product._id}/status`).send({ status: 'active' }),
      seller
    );
    assert.equal(activateRes.status, 200);
    assert.equal(activateRes.body.data.product.status, 'active');

    await makeOrder({
      buyer: buyer._id,
      seller: seller._id,
      product: product._id,
      escrowStatus: 'funded',
    });

    const priceConflict = await authed(
      request(app).put(`/api/products/${product._id}`).send({ priceInPaise: 200_000 }),
      seller
    );
    assert.equal(priceConflict.status, 409);

    const statusConflict = await authed(
      request(app).patch(`/api/products/${product._id}/status`).send({ status: 'paused' }),
      seller
    );
    assert.equal(statusConflict.status, 409);
  });
});
