import mongoose from 'mongoose';
import { paiseField } from './_fields.js';

const ledgerAccountSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    type: {
      type: String,
      enum: ['asset', 'liability', 'revenue', 'equity'],
      required: true,
    },
    normalSide: { type: String, enum: ['debit', 'credit'], required: true },
    projected: { type: Boolean, default: false, required: true },
    ownerUser: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    balanceInPaise: paiseField({ min: 0, required: true, defaultValue: 0 }),
    version: { type: Number, default: 0 },
  },
  { timestamps: true }
);

ledgerAccountSchema.index({ ownerUser: 1 }, { sparse: true });

export default mongoose.model('LedgerAccount', ledgerAccountSchema);
