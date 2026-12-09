import mongoose from 'mongoose';

const outboxEventSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      required: true,
      enum: [
        'NOTIFY',
        'EMAIL',
        'SCHEDULE_AUTO_RELEASE',
        'REFUND_REQUESTED',
        'CAPTURE_PAYMENT',
        'AI_GENERATE_DESCRIPTION',
        'AI_SCORE_DISPUTE',
        'ADMIN_ALERT',
        'INVALIDATE_PRODUCT_CACHE',
      ],
    },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    dedupeKey: { type: String },
    status: {
      type: String,
      enum: ['pending', 'processing', 'done', 'failed'],
      default: 'pending',
      required: true,
    },
    attempts: { type: Number, default: 0 },
    availableAt: { type: Date, default: Date.now, required: true },
    lockedUntil: Date,
    lastError: { type: String, maxLength: 500 },
    doneAt: Date,
  },
  { timestamps: true }
);

outboxEventSchema.index({ status: 1, availableAt: 1 });
outboxEventSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true });
outboxEventSchema.index({ doneAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export default mongoose.model('OutboxEvent', outboxEventSchema);
