import mongoose from 'mongoose';
import { paiseField } from './_fields.js';

const orderSchema = new mongoose.Schema(
  {
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    amountInPaise: paiseField({ min: 100, required: true }),
    feeInPaise: paiseField({ min: 0, required: true, defaultValue: 0 }),
    sellerAmountInPaise: paiseField({ min: 0, required: true, defaultValue: 0 }),
    feeBps: { type: Number, required: true, default: 200 },

    escrowStatus: {
      type: String,
      enum: ['pending', 'funded', 'delivered', 'released', 'disputed', 'refunded', 'cancelled'],
      default: 'pending',
      required: true,
    },
    stateVersion: { type: Number, default: 0 },

    reservedUntil: Date,
    fundedAt: Date,
    shipByAt: Date,
    deliveredAt: Date,
    autoReleaseAt: Date,
    disputeDeadlineAt: Date,
    releasedAt: Date,
    refundedAt: Date,
    cancelledAt: Date,

    releaseReason: {
      type: String,
      enum: ['buyer_confirmed_early', 'buyer_confirmed', 'auto_release', 'dispute_resolved_seller'],
    },
    refundReason: {
      type: String,
      enum: [
        'dispute_resolved_buyer',
        'seller_no_show_buyer_request',
        'seller_no_show_auto',
        'seller_cancelled_after_payment',
      ],
    },
    cancellationReason: {
      type: String,
      enum: ['buyer_cancelled', 'seller_cancelled', 'reservation_expired'],
    },
    cancellationNote: { type: String, maxLength: 300 },
    fundedPaymentAttempt: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentAttempt' },

    delivery: {
      method: { type: String, enum: ['shipping', 'pickup', 'digital'], default: 'shipping' },
      trackingId: { type: String, maxLength: 100 },
      address: { street: String, city: String, state: String, pincode: String },
    },

    timeline: [
      {
        status: String,
        transitionId: String,
        message: String,
        actorKind: { type: String, enum: ['user', 'system'] },
        actorId: String,
        at: { type: Date, default: Date.now },
      },
    ],

    notes: { type: String, maxLength: 500 },
    legacy: {
      amountRupees: Number,
      migratedAt: Date,
    },
  },
  { timestamps: true, optimisticConcurrency: true }
);

orderSchema.pre('validate', function () {
  if (
    Number.isSafeInteger(this.amountInPaise) &&
    Number.isSafeInteger(this.feeInPaise) &&
    Number.isSafeInteger(this.sellerAmountInPaise)
  ) {
    if (this.feeInPaise + this.sellerAmountInPaise !== this.amountInPaise) {
      this.invalidate(
        'feeInPaise',
        'INV-11 violation: feeInPaise + sellerAmountInPaise must equal amountInPaise'
      );
    }
  }
});

orderSchema.index({ buyer: 1, createdAt: -1 });
orderSchema.index({ seller: 1, createdAt: -1 });
orderSchema.index({ buyer: 1, escrowStatus: 1 });
orderSchema.index({ seller: 1, escrowStatus: 1 });
orderSchema.index({ escrowStatus: 1, reservedUntil: 1 });
orderSchema.index({ escrowStatus: 1, autoReleaseAt: 1 });
orderSchema.index({ escrowStatus: 1, shipByAt: 1 });
orderSchema.index({ product: 1, escrowStatus: 1 });

export default mongoose.model('Order', orderSchema);
