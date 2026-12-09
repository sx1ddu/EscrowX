import Razorpay from 'razorpay';
import { ProviderError } from '../utils/errors.js';
import { hmacHex, timingSafeEqualHex } from '../utils/crypto.js';

let customGateway = null;

export function setRazorpayGateway(gw) {
  customGateway = gw;
}

function getClient() {
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
}

function mapProviderError(err) {
  if (err instanceof ProviderError) return err;
  const statusCode = err?.statusCode || err?.response?.status || 502;
  const providerCode = err?.error?.code || err?.code || 'GATEWAY_ERROR';
  const msg = err?.error?.description || err?.message || 'Razorpay gateway error';
  const retryable = statusCode >= 500 || statusCode === 429 || err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT';
  return new ProviderError(msg, { retryable, statusCode, providerCode });
}

export async function createOrder({ amount, currency = 'INR', receipt, notes = {} }) {
  if (customGateway) return customGateway.createOrder({ amount, currency, receipt, notes });
  try {
    return await getClient().orders.create({ amount, currency, receipt, notes });
  } catch (err) {
    throw mapProviderError(err);
  }
}

export async function fetchPayment(paymentId) {
  if (customGateway) return customGateway.fetchPayment(paymentId);
  try {
    return await getClient().payments.fetch(paymentId);
  } catch (err) {
    throw mapProviderError(err);
  }
}

export async function capturePayment(paymentId, amount, currency = 'INR') {
  if (customGateway) return customGateway.capturePayment(paymentId, amount, currency);
  try {
    return await getClient().payments.capture(paymentId, amount, currency);
  } catch (err) {
    const mapped = mapProviderError(err);
    if (mapped.statusCode === 400 && /already\s+been\s+captured/i.test(mapped.message)) {
      return { id: paymentId, status: 'captured', amount, currency };
    }
    throw mapped;
  }
}

export async function createRefund(paymentId, { amount, notes = {}, receipt } = {}) {
  if (customGateway) return customGateway.createRefund(paymentId, { amount, notes, receipt });
  try {
    return await getClient().payments.refund(paymentId, { amount, notes, receipt });
  } catch (err) {
    throw mapProviderError(err);
  }
}

export async function listRefunds(paymentId) {
  if (customGateway) return customGateway.listRefunds(paymentId);
  try {
    return await getClient().payments.fetchMultipleRefund(paymentId);
  } catch (err) {
    throw mapProviderError(err);
  }
}

export async function fetchRefund(refundId) {
  if (customGateway) return customGateway.fetchRefund(refundId);
  try {
    return await getClient().refunds.fetch(refundId);
  } catch (err) {
    throw mapProviderError(err);
  }
}

export function verifyCheckoutSignature({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
  if (customGateway) {
    return customGateway.verifyCheckoutSignature({
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    });
  }
  const secret = process.env.RAZORPAY_KEY_SECRET;
  const expected = hmacHex(secret, `${razorpay_order_id}|${razorpay_payment_id}`);
  return timingSafeEqualHex(razorpay_signature, expected);
}

export function verifyWebhookSignature(rawBody, signature) {
  if (customGateway) {
    return customGateway.verifyWebhookSignature(rawBody, signature);
  }
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  const expected = hmacHex(secret, rawBody);
  return timingSafeEqualHex(signature, expected);
}
