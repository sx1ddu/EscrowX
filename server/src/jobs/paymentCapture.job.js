import { getQueue } from './queue.js';
import * as PaymentService from '../services/payment.service.js';
import logger from '../utils/logger.js';

export const PAYMENT_CAPTURE_QUEUE = 'payment-capture';

/**
 * Bull consumer for manual-capture mode (RAZORPAY_AUTO_CAPTURE=false).
 * Jobs are added by the CAPTURE_PAYMENT outbox handler.
 */
export function registerPaymentCaptureConsumer() {
  const queue = getQueue(PAYMENT_CAPTURE_QUEUE);
  if (!queue) return false;
  queue.process(async (job) => {
    const { attemptId } = job.data || {};
    if (!attemptId) return { skipped: true };
    return PaymentService.captureAuthorizedAttempt({ attemptId });
  });
  queue.on('failed', (job, err) => {
    logger.error(`[Worker] Payment capture job ${job?.id} failed: ${err.message}`);
  });
  logger.info('[Worker] Payment capture Bull consumer registered');
  return true;
}
