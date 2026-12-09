export const ESCROW_STATES = Object.freeze({
  PENDING: 'pending',
  FUNDED: 'funded',
  DELIVERED: 'delivered',
  DISPUTED: 'disputed',
  RELEASED: 'released',
  REFUNDED: 'refunded',
  CANCELLED: 'cancelled',
});

export const TERMINAL_STATES = Object.freeze([
  ESCROW_STATES.RELEASED,
  ESCROW_STATES.REFUNDED,
  ESCROW_STATES.CANCELLED,
]);

/**
 * @typedef {'E-01'|'E-02'|'E-03'|'E-04'|'E-05'|'E-06'|'E-07'|'E-08'|'E-09'|'E-10'|'E-11'|'E-12'|'E-13'|'E-14'} TransitionId
 */
export const TRANSITIONS = Object.freeze({
  'E-01': { from: ESCROW_STATES.PENDING, to: ESCROW_STATES.FUNDED, actors: ['system'] },
  'E-02': { from: ESCROW_STATES.PENDING, to: ESCROW_STATES.CANCELLED, actors: ['buyer', 'seller'] },
  'E-03': {
    from: ESCROW_STATES.PENDING,
    to: ESCROW_STATES.CANCELLED,
    actors: ['system'],
    guard: (now) => ({ reservedUntil: { $lte: now } }),
  },
  'E-04': { from: ESCROW_STATES.FUNDED, to: ESCROW_STATES.DELIVERED, actors: ['seller'] },
  'E-05': { from: ESCROW_STATES.FUNDED, to: ESCROW_STATES.RELEASED, actors: ['buyer'] },
  'E-06': { from: ESCROW_STATES.DELIVERED, to: ESCROW_STATES.RELEASED, actors: ['buyer'] },
  'E-07': {
    from: ESCROW_STATES.DELIVERED,
    to: ESCROW_STATES.RELEASED,
    actors: ['system'],
    guard: (now) => ({ autoReleaseAt: { $lte: now } }),
  },
  'E-08': { from: ESCROW_STATES.FUNDED, to: ESCROW_STATES.DISPUTED, actors: ['buyer', 'seller'] },
  'E-09': {
    from: ESCROW_STATES.DELIVERED,
    to: ESCROW_STATES.DISPUTED,
    actors: ['buyer', 'seller'],
    guard: (now) => ({ disputeDeadlineAt: { $gt: now } }),
  },
  'E-10': { from: ESCROW_STATES.DISPUTED, to: ESCROW_STATES.RELEASED, actors: ['admin'] },
  'E-11': { from: ESCROW_STATES.DISPUTED, to: ESCROW_STATES.REFUNDED, actors: ['admin'] },
  'E-12': {
    from: ESCROW_STATES.FUNDED,
    to: ESCROW_STATES.REFUNDED,
    actors: ['buyer'],
    guard: (now) => ({ shipByAt: { $lte: now } }),
  },
  'E-13': {
    from: ESCROW_STATES.FUNDED,
    to: ESCROW_STATES.REFUNDED,
    actors: ['system'],
    guard: (now, cfg) => ({
      shipByAt: { $lte: new Date(now.getTime() - cfg.noShowGraceMs) },
    }),
  },
  'E-14': { from: ESCROW_STATES.FUNDED, to: ESCROW_STATES.REFUNDED, actors: ['seller'] },
});

export const ALLOWED_SET_FIELDS = Object.freeze({
  'E-01': new Set([
    'fundedAt',
    'escrowHeldAt',
    'shipByAt',
    'fundedPaymentAttempt',
    'payment.razorpayPaymentId',
    'payment.method',
    'payment.status',
  ]),
  'E-02': new Set(['cancelledAt', 'cancellationReason', 'cancellationNote']),
  'E-03': new Set(['cancelledAt', 'cancellationReason']),
  'E-04': new Set([
    'deliveredAt',
    'autoReleaseAt',
    'disputeDeadlineAt',
    'delivery.deliveredAt',
    'delivery.trackingId',
  ]),
  'E-05': new Set(['releasedAt', 'fundsReleasedAt', 'releaseReason', 'deliveryConfirmedAt']),
  'E-06': new Set(['releasedAt', 'fundsReleasedAt', 'releaseReason', 'deliveryConfirmedAt']),
  'E-07': new Set(['releasedAt', 'fundsReleasedAt', 'releaseReason']),
  'E-08': new Set(['disputedAt']),
  'E-09': new Set(['disputedAt']),
  'E-10': new Set(['releasedAt', 'fundsReleasedAt', 'releaseReason']),
  'E-11': new Set(['refundedAt', 'refundReason']),
  'E-12': new Set(['refundedAt', 'refundReason']),
  'E-13': new Set(['refundedAt', 'refundReason']),
  'E-14': new Set(['refundedAt', 'refundReason']),
});
