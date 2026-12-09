import mongoose from 'mongoose';

const legacyTransactionSchema = new mongoose.Schema(
  {},
  { strict: false, collection: 'legacy_transactions' }
);

export default mongoose.model('LegacyTransaction', legacyTransactionSchema);
