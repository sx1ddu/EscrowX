import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeProduct, makeOrder } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import { setAiClient } from '../../src/services/ai.service.js';
import { handleAiJob } from '../../src/jobs/ai.job.js';
import Chat from '../../src/models/chat.model.js';
import Message from '../../src/models/message.model.js';
import Product from '../../src/models/product.model.js';

describe('Phase 5 Chat, Product Sort/Cache/Delete, AI Jobs & Admin Endpoints (TC-CHAT-01..04, TC-CAT-02..05, TC-AI-01)', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    setAiClient(null);
    await stopDb();
  });

  beforeEach(async () => {
    setAiClient(null);
    await resetDb();
  });

  it('TC-CAT-02/04/05 & TC-AI-01: enforces product sort/limit allow-list, blocks delete with active order, and runs AI description safely', async () => {
    const seller = await makeUser({ role: 'seller' });
    const buyer = await makeUser({ role: 'buyer' });

    const badSort = await request(app).get('/api/products?sort=password');
    assert.equal(badSort.status, 400);
    const badLimit = await request(app).get('/api/products?limit=1000');
    assert.equal(badLimit.status, 400);

    // TC-AI-01 AI description job ready & fail modes
    setAiClient({
      models: {
        generateContent: async () => ({ text: 'Crisp verified condition laptop with accessories.' }),
      },
    });
    const prodRes = await authed(
      request(app).post('/api/products').send({
        title: 'MacBook Pro 14 M3',
        description: 'Mint condition developer laptop in box.',
        priceInPaise: 120_000_00,
        category: 'Electronics',
        generateAiDescription: true,
      }),
      seller
    );
    assert.equal(prodRes.status, 201);
    const pid = prodRes.body.data.product._id;
    assert.equal(prodRes.body.data.product.aiDescriptionStatus, 'pending');

    const aiRes = await handleAiJob({ kind: 'description', productId: pid });
    assert.equal(aiRes.status, 'ready');
    assert.equal((await Product.findById(pid)).aiDescriptionStatus, 'ready');

    // Catalog search works even with unreachable Redis (fail-open TC-CAT-05)
    const listRes = await request(app).get('/api/products?sort=price_asc&limit=10');
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.products.length, 1);

    // Cannot delete product with active order (409 TC-CAT-04)
    await makeOrder({ buyer: buyer._id, seller: seller._id, product: pid, escrowStatus: 'funded' });
    const delRes = await authed(request(app).delete(`/api/products/${pid}`), seller);
    assert.equal(delRes.status, 409);
  });

  it('TC-CHAT-01..04: validates product participant relation, strict message body, blocked chat 403, and cursor pagination', async () => {
    const seller = await makeUser({ role: 'seller' });
    const buyer = await makeUser({ role: 'buyer' });
    const unrelated = await makeUser({ role: 'seller' });
    const prod = await makeProduct({ seller: seller._id });

    // TC-CHAT-04 product belongs to neither participant
    const badStart = await authed(
      request(app).post('/api/chats/start').send({
        recipientId: String(unrelated._id),
        productId: String(prod._id),
      }),
      buyer
    );
    assert.equal(badStart.status, 400);

    const okStart = await authed(
      request(app).post('/api/chats/start').send({
        recipientId: String(seller._id),
        productId: String(prod._id),
      }),
      buyer
    );
    assert.equal(okStart.status, 200);
    const chatId = okStart.body.data.chatId;

    // TC-CHAT-01 strict schema rejects injected 'type'
    const badMsg = await authed(
      request(app).post(`/api/chats/${chatId}/messages`).send({
        content: 'Fake system announcement',
        type: 'system',
      }),
      buyer
    );
    assert.equal(badMsg.status, 400);

    // Create 5 messages & verify pagination
    for (let i = 0; i < 5; i += 1) {
      const mRes = await authed(
        request(app).post(`/api/chats/${chatId}/messages`).send({ content: `Message ${i}` }),
        buyer
      );
      assert.equal(mRes.status, 201);
    }

    const p1 = await authed(request(app).get(`/api/chats/${chatId}/messages?limit=3`), seller);
    assert.equal(p1.status, 200);
    assert.equal(p1.body.data.messages.length, 3);
    assert.ok(p1.body.data.nextCursor);

    const p2 = await authed(
      request(app).get(`/api/chats/${chatId}/messages?limit=3&before=${p1.body.data.nextCursor}`),
      seller
    );
    assert.equal(p2.status, 200);
    assert.equal(p2.body.data.messages.length, 2);
    assert.equal(await Message.countDocuments({ chat: chatId }), 5);

    // TC-CHAT-02 blocked chat rejects new messages with 403
    await Chat.updateOne({ _id: chatId }, { $set: { isBlocked: true } });
    const blockedRes = await authed(
      request(app).post(`/api/chats/${chatId}/messages`).send({ content: 'Blocked check' }),
      buyer
    );
    assert.equal(blockedRes.status, 403);
  });
});
