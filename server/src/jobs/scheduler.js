import {
  expireReservations,
  releaseDue,
  refundNoShow,
  retryPaymentEvents,
  retryRefunds,
  reclaimStuckOutbox,
  nightlyReconciliation,
} from './sweepers.js';
import logger from '../utils/logger.js';

const timers = [];
const running = new Set();

function scheduleSweeper(name, intervalMs, fn) {
  const jitter = 0.9 + Math.random() * 0.2;
  const timer = setInterval(async () => {
    if (running.has(name)) return;
    running.add(name);
    try {
      await fn();
    } catch (err) {
      logger.error(`[Scheduler:${name}] ${err.message}`);
    } finally {
      running.delete(name);
    }
  }, Math.round(intervalMs * jitter));
  timer.unref?.();
  timers.push(timer);
}

export function startScheduler() {
  if (timers.length > 0) return;
  scheduleSweeper('expireReservations', 60 * 1000, () => expireReservations());
  scheduleSweeper('releaseDue', 5 * 60 * 1000, () => releaseDue());
  scheduleSweeper('refundNoShow', 15 * 60 * 1000, () => refundNoShow());
  scheduleSweeper('retryPaymentEvents', 2 * 60 * 1000, () => retryPaymentEvents());
  scheduleSweeper('retryRefunds', 5 * 60 * 1000, () => retryRefunds());
  scheduleSweeper('reclaimStuckOutbox', 60 * 1000, () => reclaimStuckOutbox());
  scheduleSweeper('nightlyReconciliation', 24 * 60 * 60 * 1000, () => nightlyReconciliation());
}

export function stopScheduler() {
  while (timers.length > 0) {
    clearInterval(timers.pop());
  }
}
