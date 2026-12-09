import mongoose from 'mongoose';
import { paiseField } from './_fields.js';

const paymentAttemptSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    razorpayOrderId: { type: String, required: true, unique: true },
    razorpayPaymentId: { type: String },
    amountInPaise: paiseField({ min: 1, required: true }),
    currency: { type: String, enum: ['INR'], default: 'INR', required: true },
    status: {
      type: String,
      enum: ['created', 'authorized', 'captured', 'failed', 'cancelled'],
      default: 'created',
      required: true,
    },
    capturedAt: Date,
    captureSource: {
      type: String,
      enum: ['verify', 'webhook', 'capture_job', 'reconcile', 'migration'],
    },
    failureCode: { type: String, maxLength: 100 },
    failureDescription: { type: String, maxLength: 300 },
  },
  { timestamps: true }
);

paymentAttemptSchema.index({ razorpayPaymentId: 1 }, { unique: true, sparse: true });
paymentAttemptSchema.index(
  { order: 1 },
  { unique: true, partialFilterExpression: { status: 'created' } }
);
paymentAttemptSchema.index({ order: 1, createdAt: -1 });

export default mongoose.model('PaymentAttempt', paymentAttemptSchema);
