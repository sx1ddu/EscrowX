import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeFundedOrder } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import { countDbOps } from '../helpers/spyDb.js';
import { runInTransaction } from '../../src/db/transaction.js';
import LedgerService, { entries, postJournalEntry } from '../../src/services/ledger.service.js';
import { ACCOUNTS, sellerAvailable, sellerReserved } from '../../src/services/ledgerAccounts.js';
import * as OrderService from '../../src/services/order.service.js';
import * as EscrowService from '../../src/services/escrow.service.js';
import JournalEntry from '../../src/models/journalEntry.model.js';
import LedgerAccount from '../../src/models/ledgerAccount.model.js';

describe('T2.2 & T2.5 Double-Entry Ledger & Wallet Statement (TC-LED-01..10)', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    await stopDb();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it('TC-LED-01 & TC-LED-02: rejects unbalanced entries and validates every builder is balanced', async () => {
    const sellerId = new mongoose.Types.ObjectId();
    const buyerId = new mongoose.Types.ObjectId();
    const orderId = new mongoose.Types.ObjectId();
    const refundId = new mongoose.Types.ObjectId();
    const payoutId = new mongoose.Types.ObjectId();

    const sampleOrder = {
      _id: orderId,
      seller: sellerId,
      buyer: buyerId,
      amountInPaise: 100_000,
      feeInPaise: 2_000,
      sellerAmountInPaise: 98_000,
    };
    const built = [
      entries.fund({ order: sampleOrder }),
      entries.release({ order: sampleOrder }),
      entries.refundDecision({ order: sampleOrder, refund: { _id: refundId } }),
      entries.orphanCapture({
        attempt: { _id: new mongoose.Types.ObjectId(), order: orderId },
        refund: { _id: refundId, razorpayPaymentId: 'pay_orphan_1' },
        amountInPaise: 50_000,
      }),
      entries.refundSettled({ refund: { _id: refundId, order: orderId, amountInPaise: 50_000 } }),
      entries.payoutRequested({ payout: { _id: payoutId, payoutId: 'PO-1', seller: sellerId, amountInPaise: 30_000 } }),
      entries.payoutCompleted({ payout: { _id: payoutId, payoutId: 'PO-1', seller: sellerId, amountInPaise: 30_000, bankReference: 'UTR123456' }, actor: { kind: 'user', userId: String(sellerId) } }),
      entries.payoutReversed({ payout: { _id: payoutId, payoutId: 'PO-1', seller: sellerId, amountInPaise: 30_000 }, actor: { kind: 'user', userId: String(sellerId) } }),
    ];

    for (const entry of built) {
      let dr = 0;
      let cr = 0;
      for (const p of entry.postings) {
        assert.ok(Number.isSafeInteger(p.amountInPaise) && p.amountInPaise > 0);
        if (p.side === 'debit') dr += p.amountInPaise;
        else cr += p.amountInPaise;
      }
      assert.equal(dr, cr, `Expected balanced entry for ${entry.eventType}`);
    }

    await assert.rejects(
      () =>
        runInTransaction((session) =>
          postJournalEntry(
            {
              idempotencyKey: 'unbalanced:1',
              eventType: 'ADJUSTMENT',
              postings: [
                { accountKey: ACCOUNTS.PLATFORM_CASH, side: 'debit', amountInPaise: 1000 },
                { accountKey: ACCOUNTS.ESCROW, side: 'credit', amountInPaise: 999 },
              ],
              actor: { kind: 'system', job: 'test' },
            },
            session
          )
        ),
      /balance|VALIDATION_ERROR/i
    );
    assert.equal(await JournalEntry.countDocuments(), 0);
  });

  it('TC-LED-03 & TC-LED-04 & TC-LED-05: idempotency, credit creates projection, debit below zero aborts', async () => {
    const seller = await makeUser({ role: 'seller' });
    const sKey = sellerAvailable(seller._id);

    const e = await runInTransaction((session) =>
      postJournalEntry(
        {
          idempotencyKey: 'credit:test:1',
          eventType: 'ADJUSTMENT',
          postings: [
            { accountKey: ACCOUNTS.PLATFORM_CASH, side: 'debit', amountInPaise: 50_000 },
            { accountKey: sKey, side: 'credit', amountInPaise: 50_000, userId: String(seller._id) },
          ],
          actor: { kind: 'system', job: 'test' },
        },
        session
      )
    );
    assert.ok(e._id);
    const proj = await LedgerAccount.findOne({ key: sKey }).lean();
    assert.equal(proj.balanceInPaise, 50_000);

    // Duplicate idempotencyKey rejects cleanly with DUPLICATE_REQUEST
    await assert.rejects(
      () =>
        runInTransaction((session) =>
          postJournalEntry(
            {
              idempotencyKey: 'credit:test:1',
              eventType: 'ADJUSTMENT',
              postings: [
                { accountKey: ACCOUNTS.PLATFORM_CASH, side: 'debit', amountInPaise: 50_000 },
                { accountKey: sKey, side: 'credit', amountInPaise: 50_000, userId: String(seller._id) },
              ],
              actor: { kind: 'system', job: 'test' },
            },
            session
          )
        ),
      (err) => err.code === 'DUPLICATE_REQUEST'
    );
    assert.equal(await JournalEntry.countDocuments(), 1);

    // Overdraft attempt rejects with INSUFFICIENT_BALANCE and aborts transaction
    await assert.rejects(
      () =>
        runInTransaction((session) =>
          postJournalEntry(
            {
              idempotencyKey: 'overdraft:test:1',
              eventType: 'PAYOUT_REQUESTED',
              postings: [
                { accountKey: sKey, side: 'debit', amountInPaise: 60_000, userId: String(seller._id) },
                {
                  accountKey: sellerReserved(seller._id),
                  side: 'credit',
                  amountInPaise: 60_000,
                  userId: String(seller._id),
                },
              ],
              actor: { kind: 'user', userId: String(seller._id) },
            },
            session
          )
        ),
      (err) => err.code === 'INSUFFICIENT_BALANCE'
    );
    assert.equal((await LedgerAccount.findOne({ key: sKey }).lean()).balanceInPaise, 50_000);
  });

  it('TC-LED-06: JournalEntry is immutable across save/updateOne/deleteOne', async () => {
    const seller = await makeUser({ role: 'seller' });
    const entry = await runInTransaction((session) =>
      postJournalEntry(
        {
          idempotencyKey: 'immut:1',
          eventType: 'ADJUSTMENT',
          postings: [
            { accountKey: ACCOUNTS.PLATFORM_CASH, side: 'debit', amountInPaise: 1000 },
            {
              accountKey: sellerAvailable(seller._id),
              side: 'credit',
              amountInPaise: 1000,
              userId: String(seller._id),
            },
          ],
          actor: { kind: 'system', job: 'test' },
        },
        session
      )
    );

    entry.memo = 'Tampered';
    await assert.rejects(() => entry.save(), /immutable/i);
    await assert.rejects(() => JournalEntry.updateOne({ _id: entry._id }, { $set: { memo: 'x' } }), /immutable/i);
    await assert.rejects(() => JournalEntry.deleteOne({ _id: entry._id }), /immutable/i);
  });

  it('TC-LED-07: postCorrection reverses entry once, rejects duplicate reversal, restores projection', async () => {
    const seller = await makeUser({ role: 'seller' });
    const admin = await makeUser({ role: 'admin' });
    const sKey = sellerAvailable(seller._id);

    const entry = await runInTransaction((session) =>
      postJournalEntry(
        {
          idempotencyKey: 'corr:orig:1',
          eventType: 'ADJUSTMENT',
          postings: [
            { accountKey: ACCOUNTS.PLATFORM_CASH, side: 'debit', amountInPaise: 25_000 },
            { accountKey: sKey, side: 'credit', amountInPaise: 25_000, userId: String(seller._id) },
          ],
          actor: { kind: 'system', job: 'test' },
        },
        session
      )
    );

    const { reversalEntry } = await LedgerService.postCorrection({
      originalEntryId: entry._id.toString(),
      adminId: admin._id.toString(),
      reason: 'Erroneous credit adjustment during manual test verification',
    });
    assert.equal(reversalEntry.eventType, 'REVERSAL');
    assert.equal((await LedgerAccount.findOne({ key: sKey }).lean()).balanceInPaise, 0);

    await assert.rejects(
      () =>
        LedgerService.postCorrection({
          originalEntryId: entry._id.toString(),
          adminId: admin._id.toString(),
          reason: 'Attempting duplicate reversal should be rejected with 409',
        }),
      (err) => err.code === 'DUPLICATE_REQUEST'
    );
  });

  it('TC-LED-09: undefined account ids throw synchronously with zero DB operations', async () => {
    const { ops } = await countDbOps(async () => {
      assert.throws(() => sellerAvailable(undefined), /sellerId/);
      assert.throws(() => sellerReserved(null), /sellerId/);
    });
    assert.equal(ops, 0);
  });

  it('TC-LED-08 & TC-LED-10: wallet summary and cursor statement reflect escrow lifecycle', async () => {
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
      amountInPaise: 50_000,
    });

    await OrderService.markDelivered({ orderId: o1._id, sellerId: seller._id });
    await EscrowService.confirmDelivery({ orderId: o1._id, buyerId: buyer._id });

    const walletRes = await authed(request(app).get('/api/payments/wallet'), seller);
    assert.equal(walletRes.status, 200);
    assert.deepEqual(walletRes.body.data.wallet, {
      availableInPaise: 98_000,
      reservedInPaise: 0,
      inEscrowInPaise: 49_000,
      currency: 'INR',
    });

    const stmtRes = await authed(request(app).get('/api/payments/transactions?limit=10'), seller);
    assert.equal(stmtRes.status, 200);
    assert.equal(stmtRes.body.data.items.length, 1);
    assert.equal(stmtRes.body.data.items[0].eventType, 'RELEASE');
    assert.equal(stmtRes.body.data.items[0].amountInPaise, 98_000);
    assert.ok(String(o2._id));
  });
});
