import { getQueue } from './queue.js';
import * as RefundService from '../services/refund.service.js';
import logger from '../utils/logger.js';

export function registerRefundConsumer() {
  const queue = getQueue('refunds');
  if (!queue) return false;
  queue.process(async (job) => {
    const { refundId } = job.data || {};
    if (!refundId) return { skipped: true };
    return RefundService.submitRefund(refundId);
  });
  logger.info('[Worker] Refund Bull consumer registered');
  return true;
}
