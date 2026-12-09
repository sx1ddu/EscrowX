import * as AdminService from '../services/admin.service.js';
import * as AuthService from '../services/auth.service.js';
import * as DisputeService from '../services/dispute.service.js';
import * as PayoutService from '../services/payout.service.js';
import * as RefundService from '../services/refund.service.js';
import * as ReconciliationService from '../services/reconciliation.service.js';
import * as AuditService from '../services/audit.service.js';
import LedgerService from '../services/ledger.service.js';
import { successResponse } from '../utils/apiResponse.js';

export const getUsers = async (req, res) => {
  const { search, role, cursor, limit } = req.valid.query;
  const result = await AdminService.listUsers({ search, role, cursor, limit });
  return successResponse(res, 200, 'Users fetched.', {
    users: result.items,
    nextCursor: result.nextCursor,
  });
};

export const banUser = async (req, res) => {
  const user = await AuthService.banUser({
    targetUserId: req.valid.params.id,
    adminId: req.user._id,
    banned: req.valid.body.banned,
    reason: req.valid.body.reason,
  });
  return successResponse(res, 200, 'User updated.', { user });
};

export const getProducts = async (req, res) => {
  const { status, cursor, limit } = req.valid.query;
  const result = await AdminService.listProductsForAdmin({ status, cursor, limit });
  return successResponse(res, 200, 'Products fetched.', {
    products: result.items,
    nextCursor: result.nextCursor,
  });
};

export const getOrders = async (req, res) => {
  const { status, cursor, limit } = req.valid.query;
  const result = await AdminService.listOrdersForAdmin({ status, cursor, limit });
  return successResponse(res, 200, 'Orders fetched.', {
    orders: result.items,
    nextCursor: result.nextCursor,
  });
};

export const getDashboardStats = async (_req, res) => {
  const stats = await AdminService.getDashboardStats();
  return successResponse(res, 200, 'Stats fetched.', stats);
};

export const startDisputeReview = async (req, res) => {
  const dispute = await DisputeService.startReview({
    disputeId: req.valid.params.id,
    adminId: req.user._id,
  });
  return successResponse(res, 200, 'Dispute moved to under review.', { dispute });
};

export const listPayouts = async (req, res) => {
  const { status, cursor, limit } = req.valid.query;
  const result = await PayoutService.listPayoutsForAdmin({ status, cursor, limit });
  return successResponse(res, 200, 'Payouts fetched.', result);
};

export const approvePayout = async (req, res) => {
  const payout = await PayoutService.approvePayout({
    payoutId: req.valid.params.id,
    adminId: req.user._id,
  });
  return successResponse(res, 200, 'Payout approved for transfer.', { payout });
};

export const completePayout = async (req, res) => {
  const payout = await PayoutService.completePayout({
    payoutId: req.valid.params.id,
    adminId: req.user._id,
    bankReference: req.valid.body.bankReference,
    note: req.valid.body.note,
  });
  return successResponse(res, 200, 'Payout marked completed.', { payout });
};

export const failPayout = async (req, res) => {
  const payout = await PayoutService.failPayout({
    payoutId: req.valid.params.id,
    adminId: req.user._id,
    failureReason: req.valid.body.failureReason,
  });
  return successResponse(res, 200, 'Payout marked failed and funds reversed.', { payout });
};

export const rejectPayout = async (req, res) => {
  const payout = await PayoutService.cancelPayout({
    payoutId: req.valid.params.id,
    actorId: req.user._id,
    actorRole: 'admin',
    reason: req.valid.body.reason,
  });
  return successResponse(res, 200, 'Payout rejected and funds reversed.', { payout });
};

export const getPayoutBankDetails = async (req, res) => {
  const bankDetails = await PayoutService.getDecryptedBankDetails({
    payoutId: req.valid.params.id,
    adminId: req.user._id,
  });
  return successResponse(res, 200, 'Decrypted bank details fetched.', { bankDetails });
};

export const listRefunds = async (req, res) => {
  const { status, cursor, limit } = req.valid.query;
  const result = await RefundService.listForAdmin({ status, cursor, limit });
  return successResponse(res, 200, 'Refunds fetched.', result);
};

export const retryRefund = async (req, res) => {
  const refund = await RefundService.retry({
    refundId: req.valid.params.id,
    adminId: req.user._id,
  });
  return successResponse(res, 200, 'Refund queued for retry.', { refund });
};

export const manualSettleRefund = async (req, res) => {
  const refund = await RefundService.markManualSettled({
    refundId: req.valid.params.id,
    adminId: req.user._id,
    reference: req.valid.body.reference,
    note: req.valid.body.note,
  });
  return successResponse(res, 200, 'Refund marked manually settled.', { refund });
};

export const runReconciliation = async (req, res) => {
  const checksParam = req.valid.query.checks;
  const checks = checksParam
    ? checksParam.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined;
  const report = await ReconciliationService.runReconciliation({ checks });
  return successResponse(res, 200, 'Reconciliation complete.', { report });
};

export const rebuildProjection = async (req, res) => {
  const result = await ReconciliationService.rebuildProjection({
    accountKey: req.valid.body.accountKey,
    adminId: req.user._id,
  });
  return successResponse(res, 200, 'Projection rebuilt.', result);
};

export const postLedgerCorrection = async (req, res) => {
  const { originalEntryId, adjustment, reason } = req.valid.body;
  const result = await LedgerService.postCorrection({
    originalEntryId,
    adjustment,
    adminId: req.user._id,
    reason,
  });
  return successResponse(res, 201, 'Ledger correction posted.', result);
};

export const getAuditLogs = async (req, res) => {
  const { action, targetType, targetId, actorId, cursor, limit } = req.valid.query;
  const result = await AuditService.listAuditLogs({
    action,
    targetType,
    targetId,
    actorId,
    cursor,
    limit,
  });
  return successResponse(res, 200, 'Audit logs fetched.', result);
};

export const getLegacyTransactions = async (req, res) => {
  const { userId, cursor, limit } = req.valid.query;
  const result = await AdminService.listLegacyTransactions({ userId, cursor, limit });
  return successResponse(res, 200, 'Legacy transactions fetched.', result);
};
