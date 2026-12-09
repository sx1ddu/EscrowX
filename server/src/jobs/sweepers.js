import * as EscrowService from '../services/escrow.service.js';
import * as OrderService from '../services/order.service.js';
import * as WebhookService from '../services/webhook.service.js';
import * as RefundService from '../services/refund.service.js';
import * as PaymentService from '../services/payment.service.js';
import * as ReconciliationService from '../services/reconciliation.service.js';
import * as OutboxDispatcher from './outboxDispatcher.js';
import { enqueueOutbox } from '../services/outbox.service.js';
import { writeAudit } from '../services/audit.service.js';
import { runInTransaction } from '../db/transaction.js';
import logger from '../utils/logger.js';

export async function expireReservations({ now = new Date(), limit = 100 } = {}) {
  try {
    return await OrderService.expireReservations({ now, limit });
  } catch (err) {
    logger.error(`[Sweeper:expireReservations] ${err.message}`);
    throw err;
  }
}

export async function releaseDue({ now = new Date(), limit = 100 } = {}) {
  try {
    return await EscrowService.releaseDueOrders({ now, limit });
  } catch (err) {
    logger.error(`[Sweeper:releaseDue] ${err.message}`);
    throw err;
  }
}

export async function refundNoShow({ now = new Date(), limit = 100 } = {}) {
  try {
    return await EscrowService.refundNoShowOrders({ now, limit });
  } catch (err) {
    logger.error(`[Sweeper:refundNoShow] ${err.message}`);
    throw err;
  }
}

export async function retryPaymentEvents({ now = new Date(), limit = 50 } = {}) {
  try {
    return await WebhookService.claimDueEvents({ now, limit });
  } catch (err) {
    logger.error(`[Sweeper:retryPaymentEvents] ${err.message}`);
    throw err;
  }
}

export async function captureAuthorized({ now = new Date(), limit = 20 } = {}) {
  try {
    return await PaymentService.captureAuthorizedAttempts({ now, limit });
  } catch (err) {
    logger.error(`[Sweeper:captureAuthorized] ${err.message}`);
    throw err;
  }
}

export async function retryRefunds({ now = new Date(), limit = 50 } = {}) {
  try {
    const pending = await RefundService.retryPendingRefunds({ now, limit });
    const processing = await RefundService.reconcileProcessingRefunds({ now, limit });
    return { pending, processing };
  } catch (err) {
    logger.error(`[Sweeper:retryRefunds] ${err.message}`);
    throw err;
  }
}

export async function reclaimStuckOutbox({ now = new Date(), limit = 100 } = {}) {
  return OutboxDispatcher.reclaimStuckOutbox({ now, limit });
}

export async function nightlyReconciliation({ now = new Date() } = {}) {
  const report = await ReconciliationService.runReconciliation({ includeProvider: true });
  if (!report.ok) {
    const failedChecks = report.checks.filter((c) => !c.ok).map((c) => c.id);
    await runInTransaction(async (session) => {
      await writeAudit(
        {
          action: 'RECONCILIATION_MISMATCH',
          actor: { kind: 'system', job: 'nightlyReconciliation' },
          target: { type: 'journal', id: 'reconciliation' },
          after: { reason: `Failed checks: ${failedChecks.join(', ')}` },
        },
        session
      );
      await enqueueOutbox(
        [
          {
            type: 'ADMIN_ALERT',
            payload: {
              kind: 'RECONCILIATION_MISMATCH',
              refs: { failedChecks },
              message: `Nightly reconciliation failed checks: ${failedChecks.join(', ')}`,
            },
            dedupeKey: `recon_alert:${now.toISOString().slice(0, 10)}`,
          },
        ],
        session
      );
    });
  }
  return report;
}
