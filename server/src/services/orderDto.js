export function toOrderDto(orderDoc, extras = {}) {
  const o = orderDoc?.toObject ? orderDoc.toObject() : orderDoc;
  if (!o) return null;

  const sanitizeUser = (u) => {
    if (!u || typeof u !== 'object' || !u.name) return u;
    return {
      _id: u._id,
      name: u.name,
      avatar: u.avatar,
      rating: u.rating,
      email: u.email,
    };
  };

  return {
    _id: o._id,
    buyer: sanitizeUser(o.buyer),
    seller: sanitizeUser(o.seller),
    product: o.product,
    amountInPaise: o.amountInPaise,
    feeInPaise: o.feeInPaise,
    sellerAmountInPaise: o.sellerAmountInPaise,
    feeBps: o.feeBps,
    escrowStatus: o.escrowStatus,
    stateVersion: o.stateVersion,
    reservedUntil: o.reservedUntil,
    fundedAt: o.fundedAt,
    shipByAt: o.shipByAt,
    deliveredAt: o.deliveredAt,
    autoReleaseAt: o.autoReleaseAt,
    disputeDeadlineAt: o.disputeDeadlineAt,
    releasedAt: o.releasedAt,
    refundedAt: o.refundedAt,
    cancelledAt: o.cancelledAt,
    releaseReason: o.releaseReason,
    refundReason: o.refundReason,
    cancellationReason: o.cancellationReason,
    cancellationNote: o.cancellationNote,
    delivery: o.delivery,
    timeline: o.timeline,
    notes: o.notes,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    ...(extras.latestPaymentAttempt !== undefined
      ? { latestPaymentAttempt: extras.latestPaymentAttempt }
      : {}),
    ...(extras.refund !== undefined ? { refund: extras.refund } : {}),
    ...(extras.dispute !== undefined ? { dispute: extras.dispute } : {}),
  };
}
