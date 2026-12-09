import mongoose from 'mongoose';

const paymentEventSchema = new mongoose.Schema(
  {
    provider: { type: String, enum: ['razorpay'], default: 'razorpay', required: true },
    providerEventId: { type: String, required: true, unique: true },
    eventType: { type: String, required: true },
    razorpayPaymentId: { type: String },
    razorpayOrderId: { type: String },
    razorpayRefundId: { type: String },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ['received', 'processing', 'processed', 'failed', 'retry_pending', 'ignored'],
      default: 'received',
      required: true,
    },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now },
    lockedUntil: Date,
    processedAt: Date,
    lastError: { type: String, maxLength: 500 },
  },
  { timestamps: true }
);

paymentEventSchema.index({ status: 1, nextAttemptAt: 1 });
paymentEventSchema.index({ razorpayPaymentId: 1 }, { sparse: true });

export default mongoose.model('PaymentEvent', paymentEventSchema);
