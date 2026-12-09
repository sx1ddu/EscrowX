import { Errors } from '../utils/errors.js';

export const sanitizeNoSQL = (req, _res, next) => {
  const sanitize = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
      obj.forEach(sanitize);
      return;
    }
    for (const key of Object.keys(obj)) {
      if (key.startsWith('$') || key.includes('.')) {
        delete obj[key];
      } else if (typeof obj[key] === 'object') {
        sanitize(obj[key]);
      }
    }
  };

  if (req.body) sanitize(req.body);
  if (req.params) sanitize(req.params);

  next();
};

/**
 * Zod request validation middleware.
 * Validates { params, query, body, headers } and attaches parsed outputs to req.valid.
 */
export const validate = (schemas = {}) => (req, _res, next) => {
  const fieldErrors = {};
  const valid = {};

  const targets = [
    ['params', req.params],
    ['query', req.query],
    ['body', req.body],
    ['headers', req.headers],
  ];

  for (const [key, rawValue] of targets) {
    const schema = schemas[key];
    if (!schema) continue;
    const result = schema.safeParse(rawValue ?? {});
    if (!result.success) {
      const flattened = result.error.flatten();
      if (flattened.formErrors.length > 0) {
        fieldErrors[key] = flattened.formErrors;
      }
      for (const [field, msgs] of Object.entries(flattened.fieldErrors)) {
        if (msgs && msgs.length > 0) {
          fieldErrors[`${key}.${field}`] = msgs;
        }
      }
    } else {
      valid[key] = result.data;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return next(Errors.validation({ fieldErrors }));
  }

  req.valid = valid;
  return next();
};
