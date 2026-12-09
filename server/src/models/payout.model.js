import mongoose from 'mongoose';
import { paiseField } from './_fields.js';

const encryptedFieldSchema = new mongoose.Schema(
  {
    v: { type: Number, required: true },
    iv: { type: String, required: true },
    tag: { type: String, required: true },
    ct: { type: String, required: true },
  },
  { _id: false }
);

const payoutSchema = new mongoose.Schema(
  {
    payoutId: { type: String, required: true, unique: true },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    amountInPaise: paiseField({ min: 1, required: true }),
    currency: { type: String, enum: ['INR'], default: 'INR', uppercase: true },
    status: {
      type: String,
      enum: ['requested', 'processing', 'completed', 'failed', 'cancelled'],
      default: 'requested',
      required: true,
    },
    bankAccount: {
      holderName: { type: String, required: true, trim: true },
      ifsc: { type: String, required: true, uppercase: true, trim: true },
      bankName: { type: String, trim: true },
      accountNumberEnc: { type: encryptedFieldSchema, required: true },
      accountNumberLast4: { type: String, required: true },
    },
    clientRequestKey: { type: String, required: true },
    requestHash: { type: String, required: true },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    approvedAt: Date,
    completedAt: Date,
    bankReference: { type: String, trim: true, maxLength: 40 },
    failedAt: Date,
    failureReason: { type: String, maxLength: 300 },
    cancelledAt: Date,
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    cancelReason: { type: String, maxLength: 300 },
    adminNotes: { type: String, maxLength: 500 },
    providerReference: String,
    journal: {
      requestEntryId: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry' },
      settleEntryId: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry' },
      reversalEntryId: { type: mongoose.Schema.Types.ObjectId, ref: 'JournalEntry' },
    },
  },
  { timestamps: true }
);

payoutSchema.index({ seller: 1, createdAt: -1 });
payoutSchema.index({ seller: 1, clientRequestKey: 1 }, { unique: true });
payoutSchema.index(
  { seller: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['requested', 'processing'] } } }
);
payoutSchema.index({ status: 1, createdAt: 1 });

export default mongoose.model('Payout', payoutSchema);
