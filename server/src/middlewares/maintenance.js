import { Errors } from '../utils/errors.js';

export const financialMaintenance = (_req, _res, next) => {
  if (process.env.FINANCIAL_MAINTENANCE === 'true') {
    return next(
      Errors.unavailable(
        'MAINTENANCE',
        'Financial operations are temporarily paused for scheduled maintenance.'
      )
    );
  }
  return next();
};
