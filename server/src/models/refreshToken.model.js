import mongoose from 'mongoose';

const refreshTokenSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    tokenHash: { type: String, required: true, unique: true },
    familyId: { type: String, required: true },
    status: {
      type: String,
      enum: ['active', 'rotated', 'revoked'],
      default: 'active',
      required: true,
    },
    replacedBy: String,
    rotatedAt: Date,
    expiresAt: { type: Date, required: true },
    createdByIp: { type: String, maxLength: 200 },
    userAgent: { type: String, maxLength: 200 },
  },
  { timestamps: true }
);

refreshTokenSchema.index({ user: 1, familyId: 1 });
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('RefreshToken', refreshTokenSchema);
