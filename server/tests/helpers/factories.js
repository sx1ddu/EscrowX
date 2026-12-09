import crypto from 'node:crypto';
import User from '../../src/models/user.model.js';
import Product from '../../src/models/product.model.js';
import Order from '../../src/models/order.model.js';
import PaymentAttempt from '../../src/models/paymentAttempt.model.js';
import { calculateFee } from '../../src/utils/money.js';
import { runInTransaction } from '../../src/db/transaction.js';
import * as EscrowService from '../../src/services/escrow.service.js';

let seq = 0;
function nextSeq() {
  seq += 1;
  return seq;
}

export async function makeUser(overrides = {}) {
  const n = nextSeq();
  const role = overrides.role || 'buyer';
  const data = {
    name: `Test ${role} ${n}`,
    email: `${role}${n}.${crypto.randomBytes(3).toString('hex')}@example.com`,
    password: 'Password123!',
    role,
    isVerified: true,
    ...overrides,
  };
  return User.create(data);
}

export async function makeProduct(overrides = {}) {
  const n = nextSeq();
  const seller = overrides.seller || (await makeUser({ role: 'seller' }))._id;
  const { price, ...rest } = overrides;
  const priceInPaise = overrides.priceInPaise ?? (price !== undefined ? price * 100 : 100_000);
  const data = {
    seller,
    title: `Test Product ${n}`,
    description: 'High quality test product for EscrowX automated tests.',
    priceInPaise,
    category: 'Electronics',
    condition: 'good',
    status: 'active',
    ...rest,
  };
  return Product.create(data);
}

export async function makeOrder(overrides = {}) {
  const buyer = overrides.buyer || (await makeUser({ role: 'buyer' }))._id;
  const seller = overrides.seller || (await makeUser({ role: 'seller' }))._id;
  const { amount, platformFee: _platformFee, sellerAmount: _sellerAmount, ...rest } = overrides;
  const amountInPaise =
    overrides.amountInPaise ?? (amount !== undefined ? amount * 100 : 100_000);
  const feeBps = overrides.feeBps ?? 200;
  const split = calculateFee(amountInPaise, feeBps);
  const feeInPaise = overrides.feeInPaise ?? split.feeInPaise;
  const sellerAmountInPaise = overrides.sellerAmountInPaise ?? amountInPaise - feeInPaise;
  const product =
    overrides.product || (await makeProduct({ seller, priceInPaise: amountInPaise }))._id;

  return Order.create({
    buyer,
    seller,
    product,
    amountInPaise,
    feeInPaise,
    sellerAmountInPaise,
    feeBps,
    escrowStatus: 'pending',
    ...rest,
  });
}

export async function makeCapturedAttempt({ order, paymentId } = {}) {
  const rzpOrderId = `order_rzp_${crypto.randomBytes(6).toString('hex')}`;
  const rzpPaymentId = paymentId || `pay_rzp_${crypto.randomBytes(6).toString('hex')}`;
  return PaymentAttempt.create({
    order: order._id,
    buyer: order.buyer,
    razorpayOrderId: rzpOrderId,
    razorpayPaymentId: rzpPaymentId,
    amountInPaise: order.amountInPaise,
    currency: 'INR',
    status: 'captured',
    capturedAt: new Date(),
    captureSource: 'verify',
  });
}

export async function makeFundedOrder(overrides = {}) {
  const order = await makeOrder({ ...overrides, escrowStatus: 'pending' });
  await Product.updateOne({ _id: order.product, status: 'active' }, { $set: { status: 'sold' } });
  const attempt = await makeCapturedAttempt({ order });
  const funded = await runInTransaction((session) =>
    EscrowService.fundFromCapture(
      { orderId: order._id, attempt, now: overrides.fundedAt || new Date() },
      session
    )
  );
  return { order: funded, attempt };
}
