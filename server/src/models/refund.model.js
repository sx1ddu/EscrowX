import mongoose from 'mongoose';
import { paiseField } from './_fields.js';

const refundSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
    paymentAttempt: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentAttempt' },
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    razorpayPaymentId: { type: String },
    amountInPaise: paiseField({ min: 1, required: true }),
    reason: {
      type: String,
      required: true,
      enum: [
        'dispute_resolved_buyer',
        'seller_no_show_buyer_request',
        'seller_no_show_auto',
        'seller_cancelled_after_payment',
        'orphan_capture',
        'legacy_wallet_credit',
      ],
    },
    status: {
      type: String,
      required: true,
      enum: ['pending', 'processing', 'processed', 'failed', 'manual_settled'],
      default: 'pending',
    },
    idempotencyKey: { type: String, required: true, unique: true },
    razorpayRefundId: { type: String },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: Date,
    lockedUntil: Date,
    submittedAt: Date,
    processedAt: Date,
    failureReason: { type: String, maxLength: 300 },
    manualReference: { type: String, maxLength: 100 },
    settledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

refundSchema.index({ razorpayRefundId: 1 }, { unique: true, sparse: true });
refundSchema.index({ status: 1, nextAttemptAt: 1 });
refundSchema.index({ order: 1 });
refundSchema.index({ buyer: 1, createdAt: -1 });

export default mongoose.model('Refund', refundSchema);
