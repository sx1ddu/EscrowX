import logger from '../utils/logger.js';
import { AppError, Errors } from '../utils/errors.js';
import { getRequestContext } from './requestId.js';

export const notFound = (req, _res, next) => {
  next(new AppError(404, 'RESOURCE_NOT_FOUND', `Route not found: ${req.originalUrl}`));
};

export const globalErrorHandler = (err, req, res, _next) => {
  const ctx = getRequestContext();
  const requestId = req.requestId || ctx.requestId || null;

  let statusCode = 500;
  let code = 'INTERNAL_SERVER_ERROR';
  let message = 'Internal server error';
  let details;

  if (err instanceof AppError || err?.isOperational) {
    statusCode = err.status || err.statusCode || 500;
    code = err.code || (statusCode >= 500 ? 'INTERNAL_SERVER_ERROR' : 'BAD_REQUEST');
    message = statusCode >= 500 ? 'Internal server error' : err.message;
    details = err.details;
  } else if (err?.name === 'ValidationError') {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = 'Validation failed';
    if (err.errors) {
      details = {
        fieldErrors: Object.fromEntries(
          Object.entries(err.errors).map(([k, v]) => [k, [v.message]])
        ),
      };
    }
  } else if (err?.name === 'CastError') {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = `Invalid ${err.path || 'identifier'} format`;
  } else if (err?.code === 11000) {
    statusCode = 409;
    code = 'DUPLICATE_REQUEST';
    const field = err.keyValue ? Object.keys(err.keyValue)[0] : 'resource';
    message = `${field} already exists`;
  } else if (err?.name === 'TokenExpiredError') {
    statusCode = 401;
    code = 'TOKEN_EXPIRED';
    message = 'Token expired';
  } else if (err?.name === 'JsonWebTokenError') {
    statusCode = 401;
    code = 'UNAUTHORIZED';
    message = 'Invalid token';
  } else if (err?.name === 'MulterError') {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = err.code === 'LIMIT_FILE_SIZE' ? 'File too large (max 5 MB)' : err.message;
  } else if (err?.statusCode && err.statusCode < 500) {
    statusCode = err.statusCode;
    code = err.code || 'VALIDATION_ERROR';
    message = err.message;
    details = err.details;
  }

  if (statusCode >= 500) {
    logger.error(`[${requestId}] ${err?.stack || err?.message || err}`);
    message = 'Internal server error';
  } else if (statusCode === 403 || statusCode === 429) {
    logger.warn(`[${requestId}] ${code}: ${message}`);
  } else {
    logger.info(`[${requestId}] ${code}: ${message}`);
  }

  const errorPayload = { code, requestId };
  if (details !== undefined) errorPayload.details = details;

  const body = {
    success: false,
    message,
    error: errorPayload,
  };

  if (statusCode >= 500 && process.env.NODE_ENV === 'development' && err?.stack) {
    body.stack = err.stack;
  }

  return res.status(statusCode).json(body);
};

export { Errors };
