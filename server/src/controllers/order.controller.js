import * as OrderService from '../services/order.service.js';
import * as EscrowService from '../services/escrow.service.js';
import { successResponse } from '../utils/apiResponse.js';

export const placeOrder = async (req, res) => {
  const { productId, deliveryMethod, address, notes } = req.valid.body;
  const order = await OrderService.createOrder({
    buyerId: req.user._id,
    productId,
    deliveryMethod,
    address,
    notes,
  });
  return successResponse(res, 201, 'Order placed. Proceed to payment.', { order });
};

export const getMyOrders = async (req, res) => {
  const { role, status, cursor, limit } = req.valid.query;
  const result = await OrderService.listOrders({
    userId: req.user._id,
    role,
    status,
    cursor,
    limit,
  });
  return successResponse(res, 200, 'Orders fetched.', {
    orders: result.items,
    nextCursor: result.nextCursor,
  });
};

export const getOrderById = async (req, res) => {
  const order = await OrderService.getOrderForParticipant({
    orderId: req.valid.params.id,
    userId: req.user._id,
    role: req.user.role,
  });
  return successResponse(res, 200, 'Order fetched.', { order });
};

export const markDelivered = async (req, res) => {
  const { trackingId } = req.valid.body;
  const order = await OrderService.markDelivered({
    orderId: req.valid.params.id,
    sellerId: req.user._id,
    trackingId,
  });
  return successResponse(res, 200, 'Order marked as delivered.', { order });
};

export const cancelOrder = async (req, res) => {
  const { reason } = req.valid.body || {};
  const order = await OrderService.cancelOrder({
    orderId: req.valid.params.id,
    actorId: req.user._id,
    reason,
  });
  return successResponse(res, 200, 'Order cancelled.', { order });
};

export const refundUnshipped = async (req, res) => {
  const { order, refund } = await EscrowService.refundUnshipped({
    orderId: req.valid.params.id,
    buyerId: req.user._id,
  });
  return successResponse(res, 200, 'Refund initiated for unshipped order.', { order, refund });
};

export const sellerCancelFunded = async (req, res) => {
  const { reason } = req.valid.body;
  const { order, refund } = await EscrowService.sellerCancelFunded({
    orderId: req.valid.params.id,
    sellerId: req.user._id,
    reason,
  });
  return successResponse(res, 200, 'Order cancelled and full buyer refund initiated.', {
    order,
    refund,
  });
};
