/**
 * Additional concurrency tests requested by the QA brief (section 5.4). Each
 * scenario fires competing operations with Promise.allSettled over several
 * iterations and then checks the financial invariants: one winner, no
 * duplicate journal entries, no double refund/payout, balanced ledger.
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import '../helpers/setup.js';
import { makeUser, makeFundedOrder } from '../helpers/factories.js';
import { createFakeRazorpay } from '../helpers/fakeRazorpay.js';
import { setRazorpayGateway } from '../../src/services/razorpayGateway.js';
import { setQueueAdapter } from '../../src/jobs/queue.js';
import { setNotificationOverrides } from '../../src/services/notification.service.js';
import * as EscrowService from '../../src/services/escrow.service.js';
import * as RefundService from '../../src/services/refund.service.js';
import * as PayoutService from '../../src/services/payout.service.js';
import * as WebhookService from '../../src/services/webhook.service.js';
import * as PaymentService from '../../src/services/payment.service.js';
import * as ReconciliationService from '../../src/services/reconciliation.service.js';
import { dispatchBatch } from '../../src/jobs/outboxDispatcher.js';
import { runInTransaction } from '../../src/db/transaction.js';
import { enqueueOutbox } from '../../src/services/outbox.service.js';
import Order from '../../src/models/order.model.js';
import Refund from '../../src/models/refund.model.js';
import JournalEntry from '../../src/models/journalEntry.model.js';
import OutboxEvent from '../../src/models/outboxEvent.model.js';
import PaymentEvent from '../../src/models/paymentEvent.model.js';
import LedgerAccount from '../../src/models/ledgerAccount.model.js';
import { sellerAvailable } from '../../src/services/ledgerAccounts.js';

const ITERATIONS = 15;

async function ledgerChecksOk() {
  const report = await ReconciliationService.runReconciliation({ checks: ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'] });
  assert.equal(report.ok, true, JSON.stringify(report.checks.filter((c) => !c.ok)));
}

describe('QA concurrency: competing financial operations', () => {
  let rzp;

  before(async () => {
    await startDb();
  });
  after(async () => {
    setRazorpayGateway(null);
    setNotificationOverrides({});
    await stopDb();
  });
  beforeEach(async () => {
    rzp = createFakeRazorpay();
    setRazorpayGateway(rzp);
    setQueueAdapter(null);
    setNotificationOverrides({ notifyUser: () => {}, sendEmail: async () => true });
    await resetDb();
  });

  it('release vs refund on the same funded order: exactly one wins, escrow is emptied once', async () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const buyer = await makeUser({ role: 'buyer' });
      const seller = await makeUser({ role: 'seller' });
      const { order } = await makeFundedOrder({ buyer: buyer._id, seller: seller._id, amountInPaise: 10_000 });
      await Order.updateOne({ _id: order._id }, { $set: { shipByAt: new Date(Date.now() - 1000) } });

      const results = await Promise.allSettled([
        EscrowService.confirmDelivery({ orderId: String(order._id), buyerId: String(buyer._id) }),
        EscrowService.sellerCancelFunded({ orderId: String(order._id), sellerId: String(seller._id), reason: 'race' }),
        EscrowService.refundUnshipped({ orderId: String(order._id), buyerId: String(buyer._id) }),
      ]);
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, `iteration ${i}`);

      const final = await Order.findById(order._id).lean();
      const releases = await JournalEntry.countDocuments({ eventType: 'RELEASE', 'refs.orderId': order._id });
      const decisions = await JournalEntry.countDocuments({ eventType: 'REFUND_DECISION', 'refs.orderId': order._id });
      assert.equal(releases + decisions, 1);
      assert.equal(final.escrowStatus === 'released' ? releases : decisions, 1);
      assert.equal(await Refund.countDocuments({ order: order._id }), decisions);
    }
    await ledgerChecksOk();
  });

  it('two refund decisions (buyer claim vs no-show sweeper) create one refund', async () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const buyer = await makeUser({ role: 'buyer' });
      const { order } = await makeFundedOrder({ buyer: buyer._id, amountInPaise: 10_000 });
      await Order.updateOne({ _id: order._id }, { $set: { shipByAt: new Date(Date.now() - 10 * 24 * 3600 * 1000) } });

      await Promise.allSettled([
        EscrowService.refundUnshipped({ orderId: String(order._id), buyerId: String(buyer._id) }),
        EscrowService.refundNoShowOrders({}),
      ]);
      assert.equal((await Order.findById(order._id)).escrowStatus, 'refunded');
      assert.equal(await Refund.countDocuments({ order: order._id }), 1);
      assert.equal(await JournalEntry.countDocuments({ eventType: 'REFUND_DECISION', 'refs.orderId': order._id }), 1);
    }
    await ledgerChecksOk();
  });

  it('duplicate payment.captured webhooks (same and different event ids) fund once', async () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const buyer = await makeUser({ role: 'buyer' });
      const { order } = await (async () => {
        const { makeOrder } = await import('../helpers/factories.js');
        return { order: await makeOrder({ buyer: buyer._id, amountInPaise: 12_345, reservedUntil: new Date(Date.now() + 600_000) }) };
      })();
      const attempt = await PaymentService.createPaymentAttempt({ orderId: String(order._id), buyerId: String(buyer._id) });
      const payment = rzp.simulateCapture(attempt.razorpayOrderId);
      const body = (n) =>
        Buffer.from(JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: payment } }, created_at: n }));

      // Razorpay redelivers the same event id, and can also send a second event for the same payment.
      const deliveries = [
        { raw: body(1), id: `evt_${i}_a` },
        { raw: body(1), id: `evt_${i}_a` },
        { raw: body(2), id: `evt_${i}_b` },
        { raw: body(2), id: `evt_${i}_b` },
      ];
      const received = await Promise.all(
        deliveries.map((d) => WebhookService.receiveWebhook({ rawBody: d.raw, signature: rzp.signWebhook(d.raw), eventIdHeader: d.id }))
      );
      assert.equal(received.filter((r) => r.stored).length, 2, 'duplicate event ids stored once');

      // Several workers process the stored events at the same time.
      const ids = received.filter((r) => r.stored).map((r) => r.eventId);
      await Promise.allSettled([...ids, ...ids, ...ids].map((id) => WebhookService.processEvent(id)));

      assert.equal((await Order.findById(order._id)).escrowStatus, 'funded');
      assert.equal(await JournalEntry.countDocuments({ eventType: 'FUND', 'refs.orderId': order._id }), 1);
      assert.equal(await JournalEntry.countDocuments({ eventType: 'ORPHAN_CAPTURE', 'refs.orderId': order._id }), 0);
      assert.equal(await PaymentEvent.countDocuments({ status: 'processed', _id: { $in: ids } }), 2);
    }
    await ledgerChecksOk();
  });

  it('multiple completion requests for one payout settle it once', async () => {
    const admin = await makeUser({ role: 'admin' });
    for (let i = 0; i < ITERATIONS; i += 1) {
      const seller = await makeUser({ role: 'seller' });
      const { order } = await makeFundedOrder({ seller: seller._id, amountInPaise: 50_000 });
      await EscrowService.confirmDelivery({ orderId: String(order._id), buyerId: String(order.buyer) });
      const { payout } = await PayoutService.requestPayout({
        sellerId: String(seller._id),
        amountInPaise: 20_000,
        bankAccount: { holderName: 'S', ifsc: 'HDFC0001234', accountNumber: '123456789012' },
        clientRequestKey: `race-${i}`,
      });
      await PayoutService.approvePayout({ payoutId: String(payout._id), adminId: String(admin._id) });

      const results = await Promise.allSettled([
        PayoutService.completePayout({ payoutId: String(payout._id), adminId: String(admin._id), bankReference: `UTR${i}A` }),
        PayoutService.completePayout({ payoutId: String(payout._id), adminId: String(admin._id), bankReference: `UTR${i}B` }),
        PayoutService.failPayout({ payoutId: String(payout._id), adminId: String(admin._id), failureReason: 'race failure test' }),
        PayoutService.cancelPayout({ payoutId: String(payout._id), actorId: String(admin._id), actorRole: 'admin', reason: 'race' }),
      ]);
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, `iteration ${i}`);
      const settlements = await JournalEntry.countDocuments({
        eventType: { $in: ['PAYOUT_COMPLETED', 'PAYOUT_REVERSED'] },
        'refs.payoutId': payout._id,
      });
      assert.equal(settlements, 1);
      const available = await LedgerAccount.findOne({ key: sellerAvailable(String(seller._id)) }).lean();
      assert.ok(available.balanceInPaise >= 0);
    }
    await ledgerChecksOk();
  });

  it('two outbox dispatchers never run the same event twice', async () => {
    const delivered = [];
    setNotificationOverrides({ notifyUser: (_u, _e, data) => delivered.push(data.n) });
    await runInTransaction((session) =>
      enqueueOutbox(
        Array.from({ length: 40 }, (_, n) => ({ type: 'NOTIFY', payload: { userIds: ['u'], event: 'X', data: { n } } })),
        session
      )
    );
    await Promise.all([dispatchBatch({ batch: 50 }), dispatchBatch({ batch: 50 }), dispatchBatch({ batch: 50 })]);
    assert.equal(delivered.length, 40);
    assert.equal(new Set(delivered).size, 40);
    assert.equal(await OutboxEvent.countDocuments({ status: 'done' }), 40);
  });

  it('concurrent refund submissions call the gateway once per refund', async () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const buyer = await makeUser({ role: 'buyer' });
      const { order } = await makeFundedOrder({ buyer: buyer._id, amountInPaise: 9_000 });
      await Order.updateOne({ _id: order._id }, { $set: { shipByAt: new Date(Date.now() - 1000) } });
      const { refund } = await EscrowService.refundUnshipped({ orderId: String(order._id), buyerId: String(buyer._id) });
      const before = rzp.calls.filter((c) => c.method === 'createRefund').length;
      await Promise.allSettled([
        RefundService.submitRefund(String(refund._id)),
        RefundService.submitRefund(String(refund._id)),
        RefundService.retryPendingRefunds({}),
      ]);
      assert.equal(rzp.calls.filter((c) => c.method === 'createRefund').length - before, 1);
      assert.equal((await Refund.findById(refund._id)).status, 'processing');
    }
  });
});
