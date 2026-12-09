import winston from 'winston';
import crypto from 'node:crypto';
import { getRequestContext } from '../middlewares/requestId.js';

export const REDACTED_KEYS = new Set([
  'password',
  'newpassword',
  'otp',
  'code',
  'codehash',
  'accesstoken',
  'refreshtoken',
  'authorization',
  'cookie',
  'accountnumber',
  'accountnumberenc',
  'ifsc',
  'ifsccode',
  'holdername',
  'accountholdername',
  'razorpay_signature',
  'x-razorpay-signature',
  'keysecret',
  'secret',
]);

export function hashEmail(email) {
  if (!email) return undefined;
  return crypto
    .createHash('sha256')
    .update(String(email).trim().toLowerCase())
    .digest('hex')
    .slice(0, 16);
}

export function redact(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redact(item, seen));
  }

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    const lower = k.toLowerCase();
    if (REDACTED_KEYS.has(lower)) {
      out[k] = '[REDACTED]';
    } else if (lower === 'email' && typeof v === 'string') {
      out.emailHash = hashEmail(v);
    } else {
      out[k] = redact(v, seen);
    }
  }
  return out;
}

const injectContextAndRedact = winston.format((info) => {
  const ctx = getRequestContext();
  const redacted = redact(info);
  // redact() builds a plain copy from Object.entries(), which skips symbol keys.
  // Winston stores the level and the formatted message under Symbol.for('level')
  // and Symbol.for('message'); without them every transport drops the record,
  // which silently disabled all logging. Copy the symbols across.
  for (const sym of Object.getOwnPropertySymbols(info)) {
    redacted[sym] = info[sym];
  }
  if (ctx.requestId && !redacted.requestId) redacted.requestId = ctx.requestId;
  if (ctx.actorId && !redacted.actorId) redacted.actorId = ctx.actorId;
  return redacted;
});

const isProd = process.env.NODE_ENV === 'production';

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || (isProd ? 'info' : 'debug'),
  format: winston.format.combine(
    winston.format.timestamp(),
    injectContextAndRedact(),
    isProd
      ? winston.format.json()
      : winston.format.printf(({ timestamp, level, message, requestId, ...meta }) => {
          const reqPart = requestId ? `[${requestId}] ` : '';
          const metaStr = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
          return `[${timestamp}] ${level}:${reqPart}${message}${metaStr}`;
        })
  ),
  transports: [new winston.transports.Console({ silent: process.env.NODE_ENV === 'test' && !process.env.DEBUG_LOGS })],
});

export default logger;
