import express from 'express';
import {
  createPaymentOrder,
  verifyPayment,
  confirmDelivery,
} from '../controllers/payment.controller.js';
import {
  requestPayout,
  getPayouts,
  cancelPayout,
} from '../controllers/payout.controller.js';
import {
  getWallet,
  getStatement,
  getMyRefunds,
} from '../controllers/wallet.controller.js';
import { protect, authorize } from '../middlewares/auth.middleware.js';
import { paymentRateLimiter } from '../middlewares/rateLimiter.js';
import { validate } from '../middlewares/validate.js';
import { requireFlag } from '../middlewares/featureFlag.js';
import { financialMaintenance } from '../middlewares/maintenance.js';
import { idParams, orderIdParams, cursorQuery } from '../validators/common.js';
import { confirmBody } from '../validators/order.schemas.js';
import { createOrderBody, verifyBody } from '../validators/payment.schemas.js';
import {
  idempotencyHeader,
  payoutRequestBody,
  cancelPayoutBody,
} from '../validators/payout.schemas.js';

const router = express.Router();

router.post(
  '/create-order',
  protect,
  financialMaintenance,
  paymentRateLimiter,
  validate({ body: createOrderBody }),
  createPaymentOrder
);
router.post(
  '/verify',
  protect,
  financialMaintenance,
  paymentRateLimiter,
  validate({ body: verifyBody }),
  verifyPayment
);
router.post(
  '/confirm-delivery/:orderId',
  protect,
  financialMaintenance,
  validate({ params: orderIdParams, body: confirmBody }),
  confirmDelivery
);
router.get('/wallet', protect, getWallet);
router.post(
  '/payout',
  protect,
  financialMaintenance,
  authorize('seller'),
  requireFlag('PAYOUTS_ENABLED', 'Withdrawals are temporarily unavailable while we upgrade payouts.'),
  validate({ headers: idempotencyHeader, body: payoutRequestBody }),
  requestPayout
);
router.get('/transactions', protect, validate({ query: cursorQuery }), getStatement);
router.get(
  '/payouts',
  protect,
  authorize('seller'),
  validate({ query: cursorQuery }),
  getPayouts
);
router.post(
  '/payouts/:id/cancel',
  protect,
  financialMaintenance,
  authorize('seller'),
  validate({ params: idParams, body: cancelPayoutBody }),
  cancelPayout
);
router.get('/refunds', protect, validate({ query: cursorQuery }), getMyRefunds);

export default router;
