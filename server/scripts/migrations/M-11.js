export default {
  id: 'M-11',
  description: 'Clear legacy refreshTokens and pending OTPs, bump tokenVersion across users',
  dependsOn: ['M-10'],

  async dryRun(ctx) {
    const count = await ctx.db.collection('users').countDocuments();
    return { usersToUpdate: count, anomalies: [] };
  },

  async apply(ctx) {
    const res = await ctx.db.collection('users').updateMany(
      {},
      {
        $set: { refreshTokens: [] },
        $unset: { otp: '' },
        $inc: { tokenVersion: 1 },
      }
    );
    return { modifiedCount: res.modifiedCount, anomalies: [] };
  },

  async verify(ctx) {
    const withOtp = await ctx.db.collection('users').countDocuments({ otp: { $exists: true } });
    const withLegacyTokens = await ctx.db
      .collection('users')
      .countDocuments({ refreshTokens: { $exists: true, $ne: [] } });
    const failures = [];
    if (withOtp > 0) failures.push({ code: 'OTP_NOT_UNSET', count: withOtp });
    if (withLegacyTokens > 0) failures.push({ code: 'LEGACY_REFRESH_TOKENS_REMAIN', count: withLegacyTokens });
    return { ok: failures.length === 0, failures };
  },
};
