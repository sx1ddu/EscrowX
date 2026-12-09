import * as PaymentService from '../services/payment.service.js';
import * as WebhookService from '../services/webhook.service.js';
import * as EscrowService from '../services/escrow.service.js';
import { successResponse } from '../utils/apiResponse.js';
import logger from '../utils/logger.js';

export const createPaymentOrder = async (req, res) => {
  const data = await PaymentService.createPaymentAttempt({
    orderId: req.valid.body.orderId,
    buyerId: req.user._id,
  });
  return successResponse(res, 200, 'Payment order created.', data);
};

export const verifyPayment = async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.valid.body;
  const result = await PaymentService.verifyCheckoutPayment({
    razorpayOrderId: razorpay_order_id,
    razorpayPaymentId: razorpay_payment_id,
    signature: razorpay_signature,
    buyerId: req.user._id,
  });

  if (result.status === 'pending_confirmation' || result.status === 'awaiting_capture') {
    return successResponse(res, 202, 'Payment received — confirming with the gateway.', result);
  }

  return successResponse(
    res,
    200,
    result.status === 'refund_initiated'
      ? 'Order was already closed; automatic refund initiated.'
      : 'Payment verified. Funds held in escrow.',
    result,
    result.idempotentReplay ? { idempotentReplay: true } : undefined
  );
};

export const razorpayWebhook = async (req, res) => {
  const result = await WebhookService.receiveWebhook({
    rawBody: req.body,
    signature: req.headers['x-razorpay-signature'],
    eventIdHeader: req.headers['x-razorpay-event-id'],
  });
  res.status(200).json({
    received: true,
    duplicate: result.duplicate,
  });
  // Without a queue, process the stored event right after acknowledging Razorpay
  // instead of waiting for the retryPaymentEvents sweeper. processEvent claims
  // the event atomically, so a concurrent sweeper run cannot double-process it,
  // and any failure leaves it retry_pending for the sweeper.
  if (result.stored && !result.queued && process.env.FINANCIAL_MAINTENANCE !== 'true') {
    setImmediate(() => {
      WebhookService.processEvent(result.eventId).catch((err) =>
        logger.error(`[Webhook] In-process handling of ${result.eventId} failed: ${err.message}`)
      );
    });
  }
  return undefined;
};

export const confirmDelivery = async (req, res) => {
  const { idempotentReplay, order } = await EscrowService.confirmDelivery({
    orderId: req.valid.params.orderId,
    buyerId: req.user._id,
  });
  return successResponse(
    res,
    200,
    'Delivery confirmed. Funds released to seller.',
    { order },
    { idempotentReplay }
  );
};
