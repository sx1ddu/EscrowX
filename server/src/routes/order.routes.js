import express from 'express';
import {
  placeOrder,
  getMyOrders,
  getOrderById,
  markDelivered,
  cancelOrder,
  refundUnshipped,
  sellerCancelFunded,
} from '../controllers/order.controller.js';
import { protect, authorize } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.js';
import { financialMaintenance } from '../middlewares/maintenance.js';
import { idParams } from '../validators/common.js';
import {
  placeOrderBody,
  listOrdersQuery,
  markDeliveredBody,
  cancelOrderBody,
  sellerCancelBody,
} from '../validators/order.schemas.js';

const router = express.Router();

router.post('/', protect, financialMaintenance, validate({ body: placeOrderBody }), placeOrder);
router.get('/my', protect, validate({ query: listOrdersQuery }), getMyOrders);
router.get('/:id', protect, validate({ params: idParams }), getOrderById);
router.patch(
  '/:id/mark-delivered',
  protect,
  financialMaintenance,
  authorize('seller'),
  validate({ params: idParams, body: markDeliveredBody }),
  markDelivered
);
router.patch(
  '/:id/cancel',
  protect,
  financialMaintenance,
  validate({ params: idParams, body: cancelOrderBody }),
  cancelOrder
);
router.post(
  '/:id/refund-unshipped',
  protect,
  financialMaintenance,
  authorize('buyer'),
  validate({ params: idParams }),
  refundUnshipped
);
router.post(
  '/:id/seller-cancel',
  protect,
  financialMaintenance,
  authorize('seller'),
  validate({ params: idParams, body: sellerCancelBody }),
  sellerCancelFunded
);

export default router;
