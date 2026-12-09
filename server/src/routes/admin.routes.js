import { z } from 'zod';
import express from 'express';
import {
  getUsers,
  banUser,
  getProducts,
  getOrders,
  getDashboardStats,
  startDisputeReview,
  listPayouts,
  approvePayout,
  completePayout,
  failPayout,
  rejectPayout,
  getPayoutBankDetails,
  listRefunds,
  retryRefund,
  manualSettleRefund,
  runReconciliation,
  rebuildProjection,
  postLedgerCorrection,
  getAuditLogs,
  getLegacyTransactions,
} from '../controllers/admin.controller.js';
import { protect, authorize } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.js';
import { financialMaintenance as fm } from '../middlewares/maintenance.js';
import { cursorQuery, idParams, objectId } from '../validators/common.js';
import { reconQuery, rebuildBody, correctionBody } from '../validators/ledger.schemas.js';
import {
  banBody,
  adminUsersQuery,
  adminProductsQuery,
  adminOrdersQuery,
} from '../validators/admin.schemas.js';
import {
  adminPayoutsQuery,
  adminRefundsQuery,
  completePayoutBody,
  failPayoutBody,
  rejectPayoutBody,
  manualSettleBody,
} from '../validators/payout.schemas.js';

const auditQuery = cursorQuery
  .extend({
    action: z.string().trim().max(100).optional(),
    targetType: z.string().trim().max(50).optional(),
    targetId: z.string().trim().max(100).optional(),
    actorId: objectId.optional(),
  })
  .strict();

const legacyQuery = cursorQuery
  .extend({
    userId: objectId.optional(),
  })
  .strict();

const router = express.Router();
router.use(protect, authorize('admin'));

router.get('/stats', getDashboardStats);
router.get('/users', validate({ query: adminUsersQuery }), getUsers);
router.patch('/users/:id/ban', validate({ params: idParams, body: banBody }), banUser);
router.get('/products', validate({ query: adminProductsQuery }), getProducts);
router.get('/orders', validate({ query: adminOrdersQuery }), getOrders);

router.post('/disputes/:id/start-review', validate({ params: idParams }), startDisputeReview);

router.get('/payouts', validate({ query: adminPayoutsQuery }), listPayouts);
router.post('/payouts/:id/approve', fm, validate({ params: idParams }), approvePayout);
router.post('/payouts/:id/complete', fm, validate({ params: idParams, body: completePayoutBody }), completePayout);
router.post('/payouts/:id/fail', fm, validate({ params: idParams, body: failPayoutBody }), failPayout);
router.post('/payouts/:id/reject', fm, validate({ params: idParams, body: rejectPayoutBody }), rejectPayout);
router.get('/payouts/:id/bank-details', validate({ params: idParams }), getPayoutBankDetails);

router.get('/refunds', validate({ query: adminRefundsQuery }), listRefunds);
router.post('/refunds/:id/retry', fm, validate({ params: idParams }), retryRefund);
router.post('/refunds/:id/manual-settle', fm, validate({ params: idParams, body: manualSettleBody }), manualSettleRefund);

router.get('/reconciliation', validate({ query: reconQuery }), runReconciliation);
router.post('/reconciliation/rebuild-projection', fm, validate({ body: rebuildBody }), rebuildProjection);
router.post('/ledger/corrections', fm, validate({ body: correctionBody }), postLedgerCorrection);

router.get('/audit-logs', validate({ query: auditQuery }), getAuditLogs);
router.get('/legacy-transactions', validate({ query: legacyQuery }), getLegacyTransactions);

export default router;
