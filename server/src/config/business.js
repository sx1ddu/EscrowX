/**
 * Reads a positive integer setting, falling back to the default when unset.
 * A malformed value (e.g. PLATFORM_FEE_BPS=abc) throws at startup instead of
 * turning into NaN inside fee or deadline arithmetic.
 */
function intSetting(env, name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`Invalid business setting ${name}=${raw} (expected integer ${min}..${max})`);
  }
  return value;
}

export function getBusinessConfig(env = process.env) {
  const shipByDays = intSetting(env, 'SHIP_BY_DAYS', 5, { min: 1, max: 60 });
  const noShowGraceDays = intSetting(env, 'NO_SHOW_GRACE_DAYS', 3, { min: 0, max: 60 });
  const reviewWindowDays = intSetting(env, 'REVIEW_WINDOW_DAYS', 7, { min: 1, max: 60 });
  const reservationTtlMinutes = intSetting(env, 'RESERVATION_TTL_MINUTES', 30, { min: 5, max: 1440 });
  const maxPendingOrdersPerBuyer = intSetting(env, 'MAX_PENDING_ORDERS_PER_BUYER', 3, { min: 1, max: 50 });
  const platformFeeBps = intSetting(env, 'PLATFORM_FEE_BPS', 200, { min: 0, max: 10_000 });
  const payoutMinPaise = intSetting(env, 'PAYOUT_MIN_PAISE', 10_000, { min: 100 });
  const payoutMaxPaise = intSetting(env, 'PAYOUT_MAX_PAISE', 20_000_000, { min: 100 });
  const maxOpenPayouts = intSetting(env, 'MAX_OPEN_PAYOUTS', 1, { min: 1, max: 10 });
  const postRefundProductStatus = env.POST_REFUND_PRODUCT_STATUS || 'paused';
  if (!['paused', 'active'].includes(postRefundProductStatus)) {
    throw new Error('POST_REFUND_PRODUCT_STATUS must be "paused" or "active"');
  }
  if (payoutMinPaise > payoutMaxPaise) {
    throw new Error('PAYOUT_MIN_PAISE must not exceed PAYOUT_MAX_PAISE');
  }

  return Object.freeze({
    shipByDays,
    shipByMs: shipByDays * 24 * 60 * 60 * 1000,
    noShowGraceDays,
    noShowGraceMs: noShowGraceDays * 24 * 60 * 60 * 1000,
    reviewWindowDays,
    reviewWindowMs: reviewWindowDays * 24 * 60 * 60 * 1000,
    reservationTtlMinutes,
    reservationTtlMs: reservationTtlMinutes * 60 * 1000,
    maxPendingOrdersPerBuyer,
    platformFeeBps,
    payoutMinPaise,
    payoutMaxPaise,
    maxOpenPayouts,
    postRefundProductStatus,
  });
}

export const BUSINESS = getBusinessConfig();
export default BUSINESS;
