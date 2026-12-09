import mongoose from 'mongoose';

export const DISPUTE_REASONS = [
  'not_received',
  'not_as_described',
  'damaged',
  'counterfeit',
  'seller_unresponsive',
  'buyer_unresponsive',
  'other',
];

const disputeSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
    raisedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    against: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, enum: DISPUTE_REASONS, required: true },
    legacyReason: String,
    description: { type: String, required: true, minLength: 10, maxLength: 2000 },
    evidence: [{ url: String, publicId: String, type: String }],
    status: {
      type: String,
      enum: ['open', 'under_review', 'resolved_buyer', 'resolved_seller'],
      default: 'open',
      required: true,
    },
    reviewStartedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewStartedAt: Date,
    adminNotes: { type: String, maxLength: 2000 },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolvedAt: Date,
    resolution: { type: String, enum: ['buyer', 'seller'] },
    aiAssessment: {
      status: {
        type: String,
        enum: ['pending', 'ready', 'failed'],
        default: 'pending',
      },
      score: { type: Number, min: 0, max: 100 },
      model: String,
      generatedAt: Date,
    },
  },
  { timestamps: true }
);

disputeSchema.index(
  { order: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['open', 'under_review'] } },
  }
);
disputeSchema.index({ status: 1, createdAt: -1 });
disputeSchema.index({ raisedBy: 1 });
disputeSchema.index({ against: 1 });

export default mongoose.model('Dispute', disputeSchema);
