import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { failAfter } from '../helpers/fault.js';
import { makeUser, makeOrder } from '../helpers/factories.js';
import { createFakeRazorpay } from '../helpers/fakeRazorpay.js';
import { createFakeQueueAdapter } from '../helpers/fakeQueue.js';
import { setRazorpayGateway } from '../../src/services/razorpayGateway.js';
import { setQueueAdapter } from '../../src/jobs/queue.js';
import * as PaymentService from '../../src/services/payment.service.js';
import * as WebhookService from '../../src/services/webhook.service.js';
import { retryPaymentEvents } from '../../src/jobs/sweepers.js';
import Order from '../../src/models/order.model.js';
import PaymentEvent from '../../src/models/paymentEvent.model.js';
import JournalEntry from '../../src/models/journalEntry.model.js';

describe('T3.2 Durable Webhook Inbox (TC-WH-01..06)', () => {
  let rzp;
  let fakeQueue;

  before(async () => {
    await startDb();
  });

  after(async () => {
    setRazorpayGateway(null);
    setQueueAdapter(null);
    delete process.env.FINANCIAL_MAINTENANCE;
    await stopDb();
  });

  beforeEach(async () => {
    delete process.env.FINANCIAL_MAINTENANCE;
    rzp = createFakeRazorpay();
    fakeQueue = createFakeQueueAdapter();
    setRazorpayGateway(rzp);
    setQueueAdapter(fakeQueue);
    await resetDb();
  });

  it('TC-WH-01 & TC-WH-02 & TC-WH-04: rejects bad signature, deduplicates events, ignores unknown event types', async () => {
    const body = JSON.stringify({ event: 'order.paid', created_at: 1700000000, payload: { order: { entity: { id: 'o1' } } } });

    const badRes = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'invalid_sig')
      .send(body);
    assert.equal(badRes.status, 400);
    assert.equal(await PaymentEvent.countDocuments(), 0);

    const sig = rzp.signWebhook(body);
    const r1 = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sig)
      .set('x-razorpay-event-id', 'evt_1')
      .send(body);
    assert.equal(r1.status, 200);
    assert.equal(r1.body.duplicate, false);

    const r2 = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sig)
      .set('x-razorpay-event-id', 'evt_1')
      .send(body);
    assert.equal(r2.status, 200);
    assert.equal(r2.body.duplicate, true);
    assert.equal(await PaymentEvent.countDocuments(), 1);

    const ev = await PaymentEvent.findOne({ providerEventId: 'evt_1' });
    const procRes = await WebhookService.processEvent(ev._id);
    assert.equal(procRes.status, 'ignored');
    assert.equal((await PaymentEvent.findById(ev._id)).status, 'ignored');
  });

  it('TC-WH-03 & TC-WH-05 & TC-WH-06: retries transient handler failures without dropping event, pauses on maintenance, reclaims stuck events', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const order = await makeOrder({ buyer: buyer._id, amountInPaise: 100_000 });
    const { razorpayOrderId } = await PaymentService.createPaymentAttempt({
      orderId: order._id,
      buyerId: buyer._id,
    });

    const payload = JSON.stringify({
      event: 'payment.captured',
      created_at: 1700000100,
      payload: {
        payment: {
          entity: {
            id: 'pay_wh_retry_1',
            order_id: razorpayOrderId,
            amount: 100_000,
            currency: 'INR',
          },
        },
      },
    });
    const sig = rzp.signWebhook(payload);

    // TC-WH-05 maintenance mode stores as received without processing
    process.env.FINANCIAL_MAINTENANCE = 'true';
    const maintRes = await request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sig)
      .set('x-razorpay-event-id', 'evt_retry_1')
      .send(payload);
    assert.equal(maintRes.status, 200);
    assert.equal(fakeQueue.jobs.length, 0);
    delete process.env.FINANCIAL_MAINTENANCE;

    const ev = await PaymentEvent.findOne({ providerEventId: 'evt_retry_1' });
    const t0 = new Date();
    const restore = failAfter(JournalEntry, 'create', 1, () => new Error('Transient Mongo blip'));
    try {
      const failRes = await WebhookService.processEvent(ev._id, { now: t0 });
      assert.equal(failRes.status, 'retry_pending');
    } finally {
      restore();
    }

    assert.equal((await Order.findById(order._id)).escrowStatus, 'pending');
    assert.equal((await PaymentEvent.findById(ev._id)).status, 'retry_pending');

    // Retry after backoff completes funding cleanly
    const tRetry = new Date(t0.getTime() + 120_000);
    const sweepRes = await retryPaymentEvents({ now: tRetry });
    assert.equal(sweepRes.processed, 1);
    assert.equal((await PaymentEvent.findById(ev._id)).status, 'processed');
    assert.equal((await Order.findById(order._id)).escrowStatus, 'funded');
    assert.equal(await JournalEntry.countDocuments({ eventType: 'FUND', 'refs.orderId': order._id }), 1);

    // TC-WH-06 reclaim stuck processing event
    const stuckEv = await PaymentEvent.create({
      providerEventId: 'evt_stuck_1',
      eventType: 'order.paid',
      payload: { event: 'order.paid', payload: {} },
      status: 'processing',
      attempts: 1,
      lockedUntil: new Date(tRetry.getTime() - 60_000),
      nextAttemptAt: new Date(tRetry.getTime() - 60_000),
    });
    const reclaimRes = await retryPaymentEvents({ now: tRetry });
    assert.equal(reclaimRes.processed, 1);
    assert.equal((await PaymentEvent.findById(stuckEv._id)).status, 'ignored');
  });
});
