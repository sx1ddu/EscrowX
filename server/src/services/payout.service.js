import crypto from 'node:crypto';
import Payout from '../models/payout.model.js';
import { getBusinessConfig } from '../config/business.js';
import LedgerService from './ledger.service.js';
import { writeAudit } from './audit.service.js';
import { enqueueOutbox } from './outbox.service.js';
import { runInTransaction } from '../db/transaction.js';
import { Errors } from '../utils/errors.js';
import { assertObjectId } from '../utils/ids.js';
import { encryptField, decryptField, sha256Hex } from '../utils/crypto.js';
import { cursorQuery, toPage } from '../utils/pagination.js';

/**
 * Strips encrypted ciphertexts from payout DTOs (TC-PO-13).
 */
export function toSafePayout(doc) {
  const p = doc?.toObject ? doc.toObject() : doc;
  if (!p) return null;
  const bank = p.bankAccount
    ? {
        holderName: p.bankAccount.holderName,
        ifsc: p.bankAccount.ifsc,
        bankName: p.bankAccount.bankName,
        accountNumberLast4: p.bankAccount.accountNumberLast4,
      }
    : undefined;
  return {
    _id: p._id,
    payoutId: p.payoutId,
    seller: p.seller,
    amountInPaise: p.amountInPaise,
    currency: p.currency,
    status: p.status,
    bankAccount: bank,
    clientRequestKey: p.clientRequestKey,
    approvedBy: p.approvedBy,
    approvedAt: p.approvedAt,
    completedAt: p.completedAt,
    bankReference: p.bankReference,
    failedAt: p.failedAt,
    failureReason: p.failureReason,
    cancelledAt: p.cancelledAt,
    cancelReason: p.cancelReason,
    adminNotes: p.adminNotes,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function computeRequestHash({ amountInPaise, bankAccount }) {
  return sha256Hex(
    JSON.stringify({
      amountInPaise,
      holderName: String(bankAccount.holderName || '').trim(),
      ifsc: String(bankAccount.ifsc || '').trim().toUpperCase(),
      accountNumber: String(bankAccount.accountNumber || '').trim(),
      bankName: String(bankAccount.bankName || '').trim(),
    })
  );
}

/**
 * Seller requests a payout. Moves funds from seller_available -> seller_payout_reserved atomically.
 */
export async function requestPayout({
  sellerId,
  amountInPaise,
  bankAccount,
  clientRequestKey,
  requestIp,
  now = new Date(),
}) {
  assertObjectId(sellerId, 'sellerId');
  const cfg = getBusinessConfig();

  if (
    !Number.isSafeInteger(amountInPaise) ||
    amountInPaise < cfg.payoutMinPaise ||
    amountInPaise > cfg.payoutMaxPaise
  ) {
    throw Errors.unprocessable(
      'PAYOUT_OUT_OF_RANGE',
      `Payout amount must be between ${cfg.payoutMinPaise} and ${cfg.payoutMaxPaise} paise.`
    );
  }

  const requestHash = computeRequestHash({ amountInPaise, bankAccount });
  const existing = await Payout.findOne({ seller: sellerId, clientRequestKey }).lean();
  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw Errors.unprocessable(
        'IDEMPOTENCY_KEY_CONFLICT',
        'Idempotency-Key was reused with different payout parameters.'
      );
    }
    return { payout: toSafePayout(existing), idempotentReplay: true };
  }

  const encryptedAccount = encryptField(String(bankAccount.accountNumber).trim());
  const accountNumberLast4 = String(bankAccount.accountNumber).trim().slice(-4);
  const payoutCode = `PO_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

  try {
    const payout = await runInTransaction(async (session) => {
      const [created] = await Payout.create(
        [
          {
            payoutId: payoutCode,
            seller: sellerId,
            amountInPaise,
            currency: 'INR',
            status: 'requested',
            bankAccount: {
              holderName: String(bankAccount.holderName).trim(),
              ifsc: String(bankAccount.ifsc).trim().toUpperCase(),
              bankName: bankAccount.bankName ? String(bankAccount.bankName).trim() : undefined,
              accountNumberEnc: encryptedAccount,
              accountNumberLast4,
            },
            clientRequestKey,
            requestHash,
            createdAt: now,
          },
        ],
        { session }
      );

      const actor = { kind: 'user', userId: String(sellerId), role: 'seller' };
      const entry = await LedgerService.postJournalEntry(
        LedgerService.entries.payoutRequested({ payout: created, actor }),
        session
      );

      created.journal.requestEntryId = entry._id;
      await created.save({ session });

      await writeAudit(
        {
          action: 'PAYOUT_REQUESTED',
          actor,
          target: { type: 'payout', id: String(created._id) },
          after: {
            status: 'requested',
            amountInPaise: created.amountInPaise,
            payoutId: created.payoutId,
          },
          ip: requestIp,
        },
        session
      );

      await enqueueOutbox(
        [
          {
            type: 'NOTIFY',
            payload: {
              userIds: [String(sellerId)],
              event: 'PAYOUT_REQUESTED',
              data: {
                payoutId: String(created._id),
                code: created.payoutId,
                amountInPaise: created.amountInPaise,
              },
            },
            dedupeKey: `notify:payout_req:${created._id}`,
          },
        ],
        session
      );

      return created;
    });

    return { payout: toSafePayout(payout), idempotentReplay: false };
  } catch (err) {
    if (err?.code === 11000) {
      const replay = await Payout.findOne({ seller: sellerId, clientRequestKey }).lean();
      if (replay) {
        if (replay.requestHash !== requestHash) {
          throw Errors.unprocessable(
            'IDEMPOTENCY_KEY_CONFLICT',
            'Idempotency-Key was reused with different payout parameters.'
          );
        }
        return { payout: toSafePayout(replay), idempotentReplay: true };
      }
      throw Errors.conflict(
        'PAYOUT_IN_PROGRESS',
        'You already have an active payout request in progress.'
      );
    }
    throw err;
  }
}

/**
 * Admin approves a requested payout -> processing.
 */
export async function approvePayout({ payoutId, adminId, now = new Date() }) {
  assertObjectId(payoutId, 'payoutId');
  assertObjectId(adminId, 'adminId');

  const updated = await runInTransaction(async (session) => {
    const doc = await Payout.findOneAndUpdate(
      { _id: payoutId, status: 'requested' },
      { $set: { status: 'processing', approvedBy: adminId, approvedAt: now } },
      { returnDocument: 'after', session }
    );

    if (!doc) {
      const existing = await Payout.findById(payoutId).session(session).lean();
      if (!existing) throw Errors.notFound('Payout');
      throw Errors.invalidTransition(existing.status);
    }

    await writeAudit(
      {
        action: 'PAYOUT_APPROVED',
        actor: { kind: 'user', userId: String(adminId), role: 'admin' },
        target: { type: 'payout', id: String(doc._id) },
        before: { status: 'requested' },
        after: { status: 'processing', payoutId: doc.payoutId },
      },
      session
    );

    return doc;
  });

  return toSafePayout(updated);
}

/**
 * Admin completes a processing payout after manual bank transfer with UTR reference.
 */
export async function completePayout({ payoutId, adminId, bankReference, note, now = new Date() }) {
  assertObjectId(payoutId, 'payoutId');
  assertObjectId(adminId, 'adminId');

  const updated = await runInTransaction(async (session) => {
    const doc = await Payout.findOneAndUpdate(
      { _id: payoutId, status: 'processing' },
      {
        $set: {
          status: 'completed',
          completedAt: now,
          bankReference,
          ...(note ? { adminNotes: note } : {}),
        },
      },
      { returnDocument: 'after', session }
    );

    if (!doc) {
      const existing = await Payout.findById(payoutId).session(session).lean();
      if (!existing) throw Errors.notFound('Payout');
      throw Errors.invalidTransition(existing.status);
    }

    const actor = { kind: 'user', userId: String(adminId), role: 'admin' };
    const entry = await LedgerService.postJournalEntry(
      LedgerService.entries.payoutCompleted({ payout: doc, actor }),
      session
    );
    doc.journal.settleEntryId = entry._id;
    await doc.save({ session });

    await writeAudit(
      {
        action: 'PAYOUT_COMPLETED',
        actor,
        target: { type: 'payout', id: String(doc._id) },
        before: { status: 'processing' },
        after: { status: 'completed', bankReference, amountInPaise: doc.amountInPaise },
      },
      session
    );

    await enqueueOutbox(
      [
        {
          type: 'NOTIFY',
          payload: {
            userIds: [String(doc.seller)],
            event: 'PAYOUT_COMPLETED',
            data: {
              payoutId: String(doc._id),
              amountInPaise: doc.amountInPaise,
              bankReference,
            },
          },
          dedupeKey: `notify:payout_done:${doc._id}`,
        },
        {
          type: 'EMAIL',
          payload: {
            toUserId: String(doc.seller),
            template: 'payoutCompleted',
            data: { amountInPaise: doc.amountInPaise, bankReference },
          },
          dedupeKey: `email:payout_done:${doc._id}`,
        },
      ],
      session
    );

    return doc;
  });

  return toSafePayout(updated);
}

/**
 * Admin marks a processing payout failed and reverses reserved funds back to available.
 */
export async function failPayout({ payoutId, adminId, failureReason, now = new Date() }) {
  assertObjectId(payoutId, 'payoutId');
  assertObjectId(adminId, 'adminId');

  const updated = await runInTransaction(async (session) => {
    const doc = await Payout.findOneAndUpdate(
      { _id: payoutId, status: 'processing' },
      { $set: { status: 'failed', failedAt: now, failureReason } },
      { returnDocument: 'after', session }
    );

    if (!doc) {
      const existing = await Payout.findById(payoutId).session(session).lean();
      if (!existing) throw Errors.notFound('Payout');
      throw Errors.invalidTransition(existing.status);
    }

    const actor = { kind: 'user', userId: String(adminId), role: 'admin' };
    const entry = await LedgerService.postJournalEntry(
      LedgerService.entries.payoutReversed({ payout: doc, actor, memo: failureReason }),
      session
    );
    doc.journal.reversalEntryId = entry._id;
    await doc.save({ session });

    await writeAudit(
      {
        action: 'PAYOUT_FAILED',
        actor,
        target: { type: 'payout', id: String(doc._id) },
        before: { status: 'processing' },
        after: { status: 'failed', failureReason },
      },
      session
    );

    await enqueueOutbox(
      [
        {
          type: 'NOTIFY',
          payload: {
            userIds: [String(doc.seller)],
            event: 'PAYOUT_FAILED',
            data: {
              payoutId: String(doc._id),
              amountInPaise: doc.amountInPaise,
              failureReason,
            },
          },
          dedupeKey: `notify:payout_fail:${doc._id}`,
        },
        {
          type: 'EMAIL',
          payload: {
            toUserId: String(doc.seller),
            template: 'payoutFailed',
            data: { amountInPaise: doc.amountInPaise, failureReason },
          },
          dedupeKey: `email:payout_fail:${doc._id}`,
        },
      ],
      session
    );

    return doc;
  });

  return toSafePayout(updated);
}

/**
 * Seller cancels a requested payout (or admin rejects requested/processing), releasing reserved funds.
 */
export async function cancelPayout({ payoutId, actorId, actorRole, reason, now = new Date() }) {
  assertObjectId(payoutId, 'payoutId');
  assertObjectId(actorId, 'actorId');

  const updated = await runInTransaction(async (session) => {
    const existing = await Payout.findById(payoutId).session(session);
    if (!existing) throw Errors.notFound('Payout');

    if (actorRole !== 'admin' && String(existing.seller) !== String(actorId)) {
      throw Errors.forbidden('Not your payout request.');
    }

    const allowedStatuses = actorRole === 'admin' ? ['requested', 'processing'] : ['requested'];
    const doc = await Payout.findOneAndUpdate(
      { _id: payoutId, status: { $in: allowedStatuses } },
      {
        $set: {
          status: 'cancelled',
          cancelledAt: now,
          cancelledBy: actorId,
          cancelReason: reason || 'Cancelled',
        },
      },
      { returnDocument: 'after', session }
    );

    if (!doc) {
      throw Errors.invalidTransition(existing.status);
    }

    const actor = { kind: 'user', userId: String(actorId), role: actorRole || 'seller' };
    const entry = await LedgerService.postJournalEntry(
      LedgerService.entries.payoutReversed({ payout: doc, actor, memo: reason || 'Payout cancelled' }),
      session
    );
    doc.journal.reversalEntryId = entry._id;
    await doc.save({ session });

    await writeAudit(
      {
        action: 'PAYOUT_CANCELLED',
        actor,
        target: { type: 'payout', id: String(doc._id) },
        before: { status: existing.status },
        after: { status: 'cancelled', reason: doc.cancelReason },
      },
      session
    );

    await enqueueOutbox(
      [
        {
          type: 'NOTIFY',
          payload: {
            userIds: [String(doc.seller)],
            event: 'PAYOUT_CANCELLED',
            data: { payoutId: String(doc._id), amountInPaise: doc.amountInPaise },
          },
          dedupeKey: `notify:payout_cancel:${doc._id}`,
        },
      ],
      session
    );

    return doc;
  });

  return toSafePayout(updated);
}

/**
 * Decrypts payout bank account details for an admin and audits access (TC-PO-14).
 */
export async function getDecryptedBankDetails({ payoutId, adminId }) {
  assertObjectId(payoutId, 'payoutId');
  assertObjectId(adminId, 'adminId');

  return runInTransaction(async (session) => {
    const doc = await Payout.findById(payoutId).session(session).lean();
    if (!doc) throw Errors.notFound('Payout');

    const accountNumber = decryptField(doc.bankAccount.accountNumberEnc);
    await writeAudit(
      {
        action: 'BANK_DETAILS_VIEWED',
        actor: { kind: 'user', userId: String(adminId), role: 'admin' },
        target: { type: 'payout', id: String(doc._id) },
        after: { payoutId: doc.payoutId },
      },
      session
    );

    return {
      payoutId: doc.payoutId,
      holderName: doc.bankAccount.holderName,
      ifsc: doc.bankAccount.ifsc,
      bankName: doc.bankAccount.bankName,
      accountNumber,
    };
  });
}

export async function listPayoutsForSeller({ sellerId, cursor, limit = 20 }) {
  assertObjectId(sellerId, 'sellerId');
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const rows = await Payout.find(cursorQuery({ seller: sellerId }, cursor))
    .sort({ _id: -1 })
    .limit(safeLimit + 1)
    .lean();
  const page = toPage(rows, safeLimit);
  return { items: page.items.map(toSafePayout), nextCursor: page.nextCursor };
}

export async function listPayoutsForAdmin({ status, cursor, limit = 20 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const base = status ? { status } : {};
  const rows = await Payout.find(cursorQuery(base, cursor))
    .populate('seller', 'name email')
    .sort({ _id: -1 })
    .limit(safeLimit + 1)
    .lean();
  const page = toPage(rows, safeLimit);
  return { items: page.items.map(toSafePayout), nextCursor: page.nextCursor };
}
