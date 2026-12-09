import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser, makeFundedOrder } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import * as OrderService from '../../src/services/order.service.js';
import * as EscrowService from '../../src/services/escrow.service.js';
import * as ReconciliationService from '../../src/services/reconciliation.service.js';
import { nightlyReconciliation } from '../../src/jobs/sweepers.js';
import { sellerAvailable } from '../../src/services/ledgerAccounts.js';
import LedgerAccount from '../../src/models/ledgerAccount.model.js';
import AuditLog from '../../src/models/auditLog.model.js';
import OutboxEvent from '../../src/models/outboxEvent.model.js';

describe('T2.5 Financial Reconciliation & Projection Rebuild (TC-REC-01..03, TC-ADM-03)', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    await stopDb();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it('TC-REC-01..03 & TC-ADM-03: R1-R9 pass on valid lifecycle, detect tampering, and rebuild projection cleanly', async () => {
    const admin = await makeUser({ role: 'admin' });
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });

    const { order } = await makeFundedOrder({
      buyer: buyer._id,
      seller: seller._id,
      amountInPaise: 100_000,
    });
    await OrderService.markDelivered({ orderId: order._id, sellerId: seller._id });
    await EscrowService.confirmDelivery({ orderId: order._id, buyerId: buyer._id });

    const reconRes = await authed(request(app).get('/api/admin/reconciliation'), admin);
    assert.equal(reconRes.status, 200);
    assert.equal(reconRes.body.data.report.ok, true);
    assert.equal(reconRes.body.data.report.checks.length, 8);

    // Tamper with projection balance
    const sKey = sellerAvailable(seller._id);
    await LedgerAccount.updateOne({ key: sKey }, { $set: { balanceInPaise: 12345 } });

    const badReport = await nightlyReconciliation({ now: new Date('2026-12-02T00:00:00Z') });
    assert.equal(badReport.ok, false);
    const r3 = badReport.checks.find((c) => c.id === 'R3');
    assert.equal(r3.ok, false);
    assert.equal(r3.mismatches[0].projected, 12345);
    assert.equal(r3.mismatches[0].computed, 98_000);

    // Not auto-fixed; admin alert + audit emitted
    assert.equal(
      await AuditLog.countDocuments({ action: 'RECONCILIATION_MISMATCH' }),
      1
    );
    assert.equal(
      await OutboxEvent.countDocuments({ type: 'ADMIN_ALERT' }),
      1
    );

    // Admin rebuild restores value and logs audit
    const rebuildRes = await authed(
      request(app)
        .post('/api/admin/reconciliation/rebuild-projection')
        .send({ accountKey: sKey }),
      admin
    );
    assert.equal(rebuildRes.status, 200);
    assert.equal(rebuildRes.body.data.beforeBalance, 12345);
    assert.equal(rebuildRes.body.data.afterBalance, 98_000);

    const fixedReport = await ReconciliationService.runReconciliation();
    assert.equal(fixedReport.ok, true);
  });
});
