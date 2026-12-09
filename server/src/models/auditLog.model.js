import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    actor: {
      kind: { type: String, enum: ['user', 'system'], required: true },
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      role: String,
      job: String,
    },
    target: {
      type: {
        type: String,
        enum: ['order', 'payout', 'refund', 'dispute', 'user', 'journal', 'product', 'payment'],
        required: true,
      },
      id: { type: String, required: true },
    },
    before: { type: mongoose.Schema.Types.Mixed },
    after: { type: mongoose.Schema.Types.Mixed },
    requestId: String,
    ip: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditLogSchema.index({ 'target.type': 1, 'target.id': 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ 'actor.userId': 1, createdAt: -1 });

function rejectMutation() {
  throw new Error('AuditLog is immutable');
}

auditLogSchema.pre('save', function () {
  if (!this.isNew) rejectMutation();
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
  auditLogSchema.pre(hook, rejectMutation);
}

export default mongoose.model('AuditLog', auditLogSchema);
