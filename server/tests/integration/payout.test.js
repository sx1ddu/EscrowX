import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import { countDbOps } from '../helpers/spyDb.js';
import { failAfter } from '../helpers/fault.js';
import { runInTransaction } from '../../src/db/transaction.js';
import LedgerService, { postJournalEntry } from '../../src/services/ledger.service.js';
import { ACCOUNTS, sellerAvailable } from '../../src/services/ledgerAccounts.js';
import * as PayoutService from '../../src/services/payout.service.js';
import Payout from '../../src/models/payout.model.js';
import AuditLog from '../../src/models/auditLog.model.js';
import JournalEntry from '../../src/models/journalEntry.model.js';

const BANK_SAMPLE = {
  holderName: 'Test Seller',
  ifsc: 'HDFC0001234',
  accountNumber: '123456789012',
  bankName: 'HDFC Bank',
};

async function creditSeller(sellerId, amountInPaise) {
  await runInTransaction((session) =>
    postJournalEntry(
      {
        idempotencyKey: `seed_avail:${sellerId}:${crypto.randomUUID()}`,
        eventType: 'ADJUSTMENT',
        postings: [
          { accountKey: ACCOUNTS.PLATFORM_CASH, side: 'debit', amountInPaise },
          {
            accountKey: sellerAvailable(sellerId),
            side: 'credit',
            amountInPaise,
            userId: String(sellerId),
          },
        ],
        actor: { kind: 'system', job: 'testSeed' },
      },
      session
    )
  );
}

describe('T3.6 Payout Lifecycle, Encryption & Concurrency (TC-PO-01..15, TC-CONC-05, TC-FAULT-04/05)', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    await stopDb();
  });

  beforeEach(async () => {
    process.env.PAYOUTS_ENABLED = 'true';
    await resetDb();
  });

  it('TC-PO-02: missing/invalid sellerId throws synchronously with zero DB operations', async () => {
    const { ops } = await countDbOps(async () => {
      await assert.rejects(
        () =>
          PayoutService.requestPayout({
            sellerId: undefined,
            amountInPaise: 50_000,
            bankAccount: BANK_SAMPLE,
            clientRequestKey: crypto.randomUUID(),
          }),
        /sellerId/
      );
    });
    assert.equal(ops, 0);
  });

  it('TC-PO-03, TC-PO-07, TC-PO-08, TC-PO-15: enforces role, flag, min/max bounds, and insufficient balance', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    await creditSeller(seller._id, 50_000);

    // TC-PO-07 buyer 403
    const buyerRes = await authed(
      request(app)
        .post('/api/payments/payout')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ amountInPaise: 20_000, bankAccount: BANK_SAMPLE }),
      buyer
    );
    assert.equal(buyerRes.status, 403);

    // TC-PO-08 feature flag disabled -> 503
    process.env.PAYOUTS_ENABLED = 'false';
    const flagRes = await authed(
      request(app)
        .post('/api/payments/payout')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ amountInPaise: 20_000, bankAccount: BANK_SAMPLE }),
      seller
    );
    assert.equal(flagRes.status, 503);
    assert.equal(flagRes.body.error.code, 'FEATURE_DISABLED');
    process.env.PAYOUTS_ENABLED = 'true';

    // TC-PO-15 out of bounds -> 422
    const minRes = await authed(
      request(app)
        .post('/api/payments/payout')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ amountInPaise: 5_000, bankAccount: BANK_SAMPLE }),
      seller
    );
    assert.equal(minRes.status, 422);

    // TC-PO-03 insufficient balance -> 409 and no payout created
    const overRes = await authed(
      request(app)
        .post('/api/payments/payout')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ amountInPaise: 90_000, bankAccount: BANK_SAMPLE }),
      seller
    );
    assert.equal(overRes.status, 409);
    assert.equal(overRes.body.error.code, 'INSUFFICIENT_BALANCE');
    assert.equal(await Payout.countDocuments({ seller: seller._id }), 0);
  });

  it('TC-PO-01, TC-PO-04, TC-PO-05, TC-PO-09, TC-PO-13, TC-PO-14: idempotent request, encrypted bank storage, approve->complete & audited decrypt', async () => {
    const otherSeller = await makeUser({ role: 'seller' });
    const seller = await makeUser({ role: 'seller' });
    const admin = await makeUser({ role: 'admin' });
    await creditSeller(otherSeller._id, 200_000);
    await creditSeller(seller._id, 98_000);

    const idemKey = crypto.randomUUID();
    const res1 = await authed(
      request(app)
        .post('/api/payments/payout')
        .set('Idempotency-Key', idemKey)
        .send({ amountInPaise: 50_000, bankAccount: BANK_SAMPLE }),
      seller
    );
    assert.equal(res1.status, 201);
    const payoutId = res1.body.data.payout._id;

    // Masks account number in API response
    assert.equal(res1.body.data.payout.bankAccount.accountNumberLast4, '9012');
    assert.equal(res1.body.data.payout.bankAccount.accountNumber, undefined);
    assert.equal(res1.body.data.payout.bankAccount.accountNumberEnc, undefined);

    // Encrypted at rest
    const dbDoc = await Payout.findById(payoutId).lean();
    assert.ok(dbDoc.bankAccount.accountNumberEnc.ct);
    assert.notEqual(dbDoc.bankAccount.accountNumberEnc.ct, BANK_SAMPLE.accountNumber);

    // Same key + same body -> 200 replay
    const res2 = await authed(
      request(app)
        .post('/api/payments/payout')
        .set('Idempotency-Key', idemKey)
        .send({ amountInPaise: 50_000, bankAccount: BANK_SAMPLE }),
      seller
    );
    assert.equal(res2.status, 200);
    assert.equal(res2.body.meta.idempotentReplay, true);

    // Same key + different body -> 422
    const resConflict = await authed(
      request(app)
        .post('/api/payments/payout')
        .set('Idempotency-Key', idemKey)
        .send({ amountInPaise: 40_000, bankAccount: BANK_SAMPLE }),
      seller
    );
    assert.equal(resConflict.status, 422);

    // Balances isolated: otherSeller untouched, seller has 48_000 available & 50_000 reserved
    assert.equal((await LedgerService.getWallet(otherSeller._id)).availableInPaise, 200_000);
    assert.deepEqual(await LedgerService.getWallet(seller._id), {
      availableInPaise: 48_000,
      reservedInPaise: 50_000,
      inEscrowInPaise: 0,
      currency: 'INR',
    });

    // TC-PO-14 audited decrypt bank details
    const bankRes = await authed(request(app).get(`/api/admin/payouts/${payoutId}/bank-details`), admin);
    assert.equal(bankRes.status, 200);
    assert.equal(bankRes.body.data.bankDetails.accountNumber, BANK_SAMPLE.accountNumber);
    assert.equal(await AuditLog.countDocuments({ action: 'BANK_DETAILS_VIEWED' }), 1);

    // TC-PO-12 two concurrent admin approvals -> one wins
    const [app1, app2] = await Promise.all([
      authed(request(app).post(`/api/admin/payouts/${payoutId}/approve`).send({}), admin),
      authed(request(app).post(`/api/admin/payouts/${payoutId}/approve`).send({}), admin),
    ]);
    assert.deepEqual([app1.status, app2.status].sort(), [200, 409]);

    // TC-PO-09 complete with UTR -> clears reserved balance
    const compRes = await authed(
      request(app)
        .post(`/api/admin/payouts/${payoutId}/complete`)
        .send({ bankReference: 'UTR20261207001', note: 'NEFT settled' }),
      admin
    );
    assert.equal(compRes.status, 200);
    assert.equal((await LedgerService.getWallet(seller._id)).reservedInPaise, 0);
  });

  it('TC-PO-10, TC-PO-11, TC-CONC-05, TC-FAULT-04: fail/cancel reverse balance cleanly, concurrent payout overdraft impossible, faults rollback', async () => {
    const seller = await makeUser({ role: 'seller' });
    const admin = await makeUser({ role: 'admin' });
    await creditSeller(seller._id, 98_000);

    // TC-CONC-05: 2 concurrent payouts of 60_000 from 98_000 available -> max 1 wins
    const [p1, p2] = await Promise.all([
      authed(
        request(app)
          .post('/api/payments/payout')
          .set('Idempotency-Key', crypto.randomUUID())
          .send({ amountInPaise: 60_000, bankAccount: BANK_SAMPLE }),
        seller
      ),
      authed(
        request(app)
          .post('/api/payments/payout')
          .set('Idempotency-Key', crypto.randomUUID())
          .send({ amountInPaise: 60_000, bankAccount: BANK_SAMPLE }),
        seller
      ),
    ]);
    const okPayout = p1.status === 201 ? p1.body.data.payout : p2.body.data.payout;
    assert.equal([p1.status, p2.status].filter((s) => s === 201).length, 1);
    assert.deepEqual(await LedgerService.getWallet(seller._id), {
      availableInPaise: 38_000,
      reservedInPaise: 60_000,
      inEscrowInPaise: 0,
      currency: 'INR',
    });

    // TC-PO-11 seller cancels -> balance restored to 98_000 available, 0 reserved
    const cancelRes = await authed(
      request(app).post(`/api/payments/payouts/${okPayout._id}/cancel`).send({ reason: 'Wrong bank' }),
      seller
    );
    assert.equal(cancelRes.status, 200);
    assert.equal((await LedgerService.getWallet(seller._id)).availableInPaise, 98_000);

    // TC-PO-10 request -> approve -> fail restores balance
    const req2 = await authed(
      request(app)
        .post('/api/payments/payout')
        .set('Idempotency-Key', crypto.randomUUID())
        .send({ amountInPaise: 50_000, bankAccount: BANK_SAMPLE }),
      seller
    );
    const pid2 = req2.body.data.payout._id;
    await authed(request(app).post(`/api/admin/payouts/${pid2}/approve`).send({}), admin);
    const failRes = await authed(
      request(app)
        .post(`/api/admin/payouts/${pid2}/fail`)
        .send({ failureReason: 'Beneficiary bank rejected IMPS transfer' }),
      admin
    );
    assert.equal(failRes.status, 200);
    assert.deepEqual(await LedgerService.getWallet(seller._id), {
      availableInPaise: 98_000,
      reservedInPaise: 0,
      inEscrowInPaise: 0,
      currency: 'INR',
    });

    // TC-FAULT-04 fault during payout request rolls back everything cleanly
    const countBefore = await Payout.countDocuments();
    const journalBefore = await JournalEntry.countDocuments();
    const restore = failAfter(AuditLog, 'create', 1);
    try {
      await assert.rejects(() =>
        PayoutService.requestPayout({
          sellerId: seller._id,
          amountInPaise: 25_000,
          bankAccount: BANK_SAMPLE,
          clientRequestKey: crypto.randomUUID(),
        })
      );
    } finally {
      restore();
    }
    assert.equal(await Payout.countDocuments(), countBefore);
    assert.equal(await JournalEntry.countDocuments(), journalBefore);
    assert.equal((await LedgerService.getWallet(seller._id)).availableInPaise, 98_000);
  });
});
