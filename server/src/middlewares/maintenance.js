import { Errors } from '../utils/errors.js';

/**
 * FINANCIAL_MAINTENANCE=true freezes every operation that can post a journal
 * entry or call the payment gateway (used while migrations run). Read-only
 * endpoints, chat and catalog browsing keep working.
 */
export function isFinancialMaintenance() {
  return process.env.FINANCIAL_MAINTENANCE === 'true';
}

export const financialMaintenance = (_req, _res, next) => {
  if (isFinancialMaintenance()) {
    return next(
      Errors.unavailable(
        'MAINTENANCE',
        'Financial operations are temporarily paused for scheduled maintenance.'
      )
    );
  }
  return next();
};
