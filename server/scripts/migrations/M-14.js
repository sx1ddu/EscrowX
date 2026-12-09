export default {
  id: 'M-14',
  description: 'Post-soak contract step: drop deprecated v1 fields after >=7 days of clean reconciliation',
  dependsOn: ['M-13'],

  async dryRun(ctx) {
    const productsWithPrice = await ctx.db.collection('products').countDocuments({ price: { $exists: true } });
    const ordersWithAmount = await ctx.db.collection('orders').countDocuments({ amount: { $exists: true } });
    const usersWithWallet = await ctx.db.collection('users').countDocuments({ wallet: { $exists: true } });
    const chatsWithMsgs = await ctx.db.collection('chats').countDocuments({ messages: { $exists: true } });
    return { productsWithPrice, ordersWithAmount, usersWithWallet, chatsWithMsgs, anomalies: [] };
  },

  async apply(ctx) {
    await ctx.db.collection('products').updateMany({}, { $unset: { price: '' } });
    await ctx.db.collection('orders').updateMany(
      {},
      {
        $unset: {
          amount: '',
          platformFee: '',
          sellerAmount: '',
          payment: '',
          escrowHeldAt: '',
          deliveryConfirmedAt: '',
          fundsReleasedAt: '',
          'delivery.deliveredAt': '',
        },
      }
    );
    await ctx.db.collection('users').updateMany({}, { $unset: { wallet: '' } });
    await ctx.db.collection('payouts').updateMany(
      {},
      { $unset: { amount: '', idempotencyKey: '', transaction: '' } }
    );
    await ctx.db.collection('chats').updateMany({}, { $unset: { messages: '' } });
    return { contracted: true, anomalies: [] };
  },

  async verify(ctx) {
    const rem = await this.dryRun(ctx);
    const total = rem.productsWithPrice + rem.ordersWithAmount + rem.usersWithWallet + rem.chatsWithMsgs;
    return { ok: total === 0, failures: total > 0 ? [rem] : [] };
  },
};
