export class AppError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} message
   * @param {object} [details]
   */
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.isOperational = true;
  }
}

export const Errors = {
  validation: (details) =>
    new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', details),
  unauthorized: (msg = 'Authentication required') =>
    new AppError(401, 'UNAUTHORIZED', msg),
  forbidden: (msg = 'You do not have access to this resource') =>
    new AppError(403, 'FORBIDDEN', msg),
  notFound: (resource) =>
    new AppError(404, 'RESOURCE_NOT_FOUND', `${resource} not found`),
  invalidTransition: (currentStatus) =>
    new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      'This action is not allowed in the current state',
      { currentStatus }
    ),
  conflict: (code, msg, details) => new AppError(409, code, msg, details),
  unprocessable: (code, msg, details) => new AppError(422, code, msg, details),
  provider: (msg, details) => new AppError(502, 'PAYMENT_PROVIDER_ERROR', msg, details),
  unavailable: (code, msg) => new AppError(503, code, msg),
};

export class ProviderError extends Error {
  constructor(message, { retryable = false, statusCode, providerCode } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.retryable = retryable;
    this.statusCode = statusCode;
    this.providerCode = providerCode;
  }
}
