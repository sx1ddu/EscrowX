import mongoose from 'mongoose';
import { paiseField } from './_fields.js';

const postingSchema = new mongoose.Schema(
  {
    accountKey: { type: String, required: true },
    side: { type: String, enum: ['debit', 'credit'], required: true },
    amountInPaise: paiseField({ min: 1, required: true }),
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
    refundId: { type: mongoose.Schema.Types.ObjectId, ref: 'Refund' },
    payoutId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payout' },
  },
  { _id: false }
);

const journalEntrySchema = new mongoose.Schema(
  {
    idempotencyKey: { type: String, required: true, unique: true },
    eventType: {
      type: String,
      required: true,
      enum: [
        'FUND',
        'RELEASE',
        'REFUND_DECISION',
        'ORPHAN_CAPTURE',
        'REFUND_SETTLED',
        'PAYOUT_REQUESTED',
        'PAYOUT_COMPLETED',
        'PAYOUT_REVERSED',
        'OPENING_BALANCE',
        'REVERSAL',
        'ADJUSTMENT',
      ],
    },
    postings: {
      type: [postingSchema],
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length >= 2,
        message: 'JournalEntry must have at least 2 postings',
      },
    },
    totalInPaise: paiseField({ min: 1, required: true }),
    currency: { type: String, enum: ['INR'], default: 'INR', required: true },
    refs: {
      orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
      paymentAttemptId: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentAttempt' },
      refundId: { type: mongoose.Schema.Types.ObjectId, ref: 'Refund' },
      payoutId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payout' },
      disputeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dispute' },
      paymentEventId: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentEvent' },
      reversalOf: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry' },
    },
    actor: {
      kind: { type: String, enum: ['user', 'system'], required: true },
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      job: String,
    },
    memo: { type: String, maxLength: 200 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

journalEntrySchema.index({ 'postings.accountKey': 1, createdAt: -1 });
journalEntrySchema.index({ 'postings.orderId': 1 }, { sparse: true });
journalEntrySchema.index({ 'postings.refundId': 1 }, { sparse: true });
journalEntrySchema.index({ 'refs.paymentAttemptId': 1 }, { sparse: true });
journalEntrySchema.index({ eventType: 1, createdAt: -1 });

function rejectMutation() {
  throw new Error('JournalEntry is immutable');
}

journalEntrySchema.pre('save', function () {
  if (!this.isNew) {
    rejectMutation();
  }
});

for (const hook of [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
]) {
  journalEntrySchema.pre(hook, rejectMutation);
}

export default mongoose.model('JournalEntry', journalEntrySchema);
