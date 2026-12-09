import '../src/config/loadEnv.js';
import mongoose from 'mongoose';
import Order from '../src/models/order.model.js';
import Product from '../src/models/product.model.js';
import JournalEntry from '../src/models/journalEntry.model.js';
import OutboxEvent from '../src/models/outboxEvent.model.js';

async function main() {
  const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/escrowx';
  await mongoose.connect(uri);

  const checks = [
    {
      name: 'products active catalog query',
      run: () => Product.find({ category: 'Electronics', status: 'active' }).sort({ priceInPaise: 1 }).explain('executionStats'),
    },
    {
      name: 'orders buyer history',
      run: () => Order.find({ buyer: new mongoose.Types.ObjectId(), escrowStatus: 'pending' }).explain('executionStats'),
    },
    {
      name: 'orders due auto-release sweeper',
      run: () => Order.find({ escrowStatus: 'delivered', autoReleaseAt: { $lte: new Date() } }).explain('executionStats'),
    },
    {
      name: 'outbox due events claim',
      run: () => OutboxEvent.find({ status: 'pending', availableAt: { $lte: new Date() } }).sort({ availableAt: 1 }).explain('executionStats'),
    },
    {
      name: 'ledger statement lookup',
      run: () => JournalEntry.find({ 'postings.accountKey': 'liability:seller_available:000000000000000000000000' }).sort({ _id: -1 }).explain('executionStats'),
    },
  ];

  for (const c of checks) {
    const res = await c.run();
    const stage = res?.queryPlanner?.winningPlan?.stage || res?.queryPlanner?.winningPlan?.inputStage?.stage;
    console.log(`${c.name}: winningPlan=${stage}`);
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
