import mongoose from 'mongoose';

const chatSchema = new mongoose.Schema(
  {
    participants: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length === 2,
        message: 'Chat must have exactly 2 participants',
      },
    },
    participantsKey: { type: String, required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
    lastMessage: {
      content: { type: String, maxLength: 200 },
      sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      at: Date,
    },
    isBlocked: { type: Boolean, default: false },
    blockedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

chatSchema.index({ participants: 1, updatedAt: -1 });
chatSchema.index({ participantsKey: 1, product: 1 }, { unique: true });

export default mongoose.model('Chat', chatSchema);
