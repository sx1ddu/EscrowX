import { Errors } from './errors.js';

const RUPEE_STRING_RE = /^\d{1,8}(?:\.\d{1,2})?$/;

/**
 * Parses a decimal rupee string (e.g. "1,234.50" or "0.1") into integer paise.
 * Rejects negative numbers, > 2 decimal places, and non-numeric strings.
 */
export function toPaiseFromRupeeString(input) {
  if (typeof input !== 'string' && typeof input !== 'number') {
    throw Errors.validation({ fieldErrors: { amount: ['Amount must be a valid rupee value'] } });
  }
  const normalized = String(input).trim().replace(/,/g, '');
  if (!RUPEE_STRING_RE.test(normalized)) {
    throw Errors.validation({
      fieldErrors: { amount: ['Invalid rupee amount (max 2 decimal places, non-negative)'] },
    });
  }
  const [whole, frac = ''] = normalized.split('.');
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise <= 0) {
    throw Errors.validation({ fieldErrors: { amount: ['Amount must be positive'] } });
  }
  return paise;
}

/**
 * Formats integer paise as Indian Rupee display string for server emails/reports.
 */
export function formatPaise(amountInPaise) {
  if (!Number.isSafeInteger(amountInPaise)) {
    throw new TypeError('amountInPaise must be a safe integer');
  }
  const sign = amountInPaise < 0 ? '-' : '';
  const abs = Math.abs(amountInPaise);
  const rupees = Math.floor(abs / 100);
  const paise = String(abs % 100).padStart(2, '0');
  return `${sign}₹${rupees.toLocaleString('en-IN')}.${paise}`;
}

/**
 * Integer-only platform fee calculation with deterministic floor rounding (DEC-06).
 * @param {number} amountInPaise
 * @param {number} [feeBps=200]
 * @returns {{ feeInPaise: number, sellerAmountInPaise: number }}
 */
export function calculateFee(amountInPaise, feeBps = 200) {
  if (!Number.isSafeInteger(amountInPaise) || amountInPaise <= 0) {
    throw new TypeError('amountInPaise must be a positive safe integer');
  }
  if (!Number.isSafeInteger(feeBps) || feeBps < 0 || feeBps > 10_000) {
    throw new TypeError('feeBps must be an integer between 0 and 10000');
  }
  const feeInPaise = Math.floor((amountInPaise * feeBps) / 10_000);
  return {
    feeInPaise,
    sellerAmountInPaise: amountInPaise - feeInPaise,
  };
}

/**
 * Legacy migration helper only: converts v1 floating-point rupees to integer paise.
 */
export function rupeesToPaise(rupees, { acceptSubpaise = false } = {}) {
  if (typeof rupees !== 'number' || !Number.isFinite(rupees)) {
    const err = new Error('NOT_A_NUMBER');
    err.code = 'NOT_A_NUMBER';
    throw err;
  }
  const scaled = rupees * 100;
  const rounded = Math.round(scaled);
  if (!acceptSubpaise && Math.abs(scaled - rounded) > 1e-6) {
    const err = new Error(`SUB_PAISE_PRECISION: ${rupees}`);
    err.code = 'SUB_PAISE_PRECISION';
    err.rupees = rupees;
    throw err;
  }
  return rounded;
}
