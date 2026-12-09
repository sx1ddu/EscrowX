export function getBusinessConfig(env = process.env) {
  const shipByDays = Number(env.SHIP_BY_DAYS || 5);
  const noShowGraceDays = Number(env.NO_SHOW_GRACE_DAYS || 3);
  const reviewWindowDays = Number(env.REVIEW_WINDOW_DAYS || 7);
  const reservationTtlMinutes = Number(env.RESERVATION_TTL_MINUTES || 30);
  const maxPendingOrdersPerBuyer = Number(env.MAX_PENDING_ORDERS_PER_BUYER || 3);
  const platformFeeBps = Number(env.PLATFORM_FEE_BPS || 200);
  const payoutMinPaise = Number(env.PAYOUT_MIN_PAISE || 10_000);
  const payoutMaxPaise = Number(env.PAYOUT_MAX_PAISE || 20_000_000);
  const maxOpenPayouts = Number(env.MAX_OPEN_PAYOUTS || 1);
  const postRefundProductStatus = env.POST_REFUND_PRODUCT_STATUS || 'paused';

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
