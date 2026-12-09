import { getQueue } from './queue.js';
import * as WebhookService from '../services/webhook.service.js';
import logger from '../utils/logger.js';

export function registerPaymentEventConsumer() {
  const queue = getQueue('payment-event');
  if (!queue) return false;
  queue.process(async (job) => {
    const { eventId } = job.data || {};
    if (!eventId) return { skipped: true };
    return WebhookService.processEvent(eventId);
  });
  logger.info('[Worker] PaymentEvent Bull consumer registered');
  return true;
}
