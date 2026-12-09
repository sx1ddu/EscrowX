import { Errors } from '../utils/errors.js';

export const requireFlag = (flagName, message = 'This feature is currently unavailable.') =>
  (_req, _res, next) => {
    if (process.env[flagName] !== 'true') {
      return next(Errors.unavailable('FEATURE_DISABLED', message));
    }
    return next();
  };
