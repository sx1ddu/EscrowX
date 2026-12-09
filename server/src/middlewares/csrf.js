import { Errors } from '../utils/errors.js';

export const requireCsrf = (req, _res, next) => {
  const csrfHeader = req.headers['x-escrowx-csrf'];
  if (csrfHeader !== '1') {
    return next(Errors.forbidden('Missing required CSRF header'));
  }
  const origin = req.headers.origin;
  const allowedOrigin = process.env.CLIENT_URL || 'http://localhost:5173';
  if (origin && origin !== allowedOrigin) {
    return next(Errors.forbidden('Invalid request origin'));
  }
  return next();
};
