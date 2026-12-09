export function getAvailableOrderActions(order, user, now = Date.now()) {
  if (!order || !user) return [];
  const uid = String(user._id || user.id || '');
  const buyerId = String(order.buyer?._id || order.buyer || '');
  const sellerId = String(order.seller?._id || order.seller || '');
  const isBuyer = uid && buyerId === uid;
  const isSeller = uid && sellerId === uid;
  const isAdmin = user.role === 'admin';
  const status = order.escrowStatus;

  const actions = [];

  if (status === 'pending' && isBuyer) {
    actions.push('PAY');
    actions.push('CANCEL_UNFUNDED');
  }

  if (status === 'funded') {
    if (isSeller || isAdmin) {
      actions.push('MARK_DELIVERED');
    }
    if (isSeller) {
      actions.push('SELLER_CANCEL_FUNDED');
    }
    if (isBuyer && order.shipByAt && new Date(order.shipByAt).getTime() <= now) {
      actions.push('REFUND_UNSHIPPED');
    }
    if (isBuyer || isSeller) {
      actions.push('OPEN_DISPUTE');
    }
  }

  if (status === 'delivered') {
    if (isBuyer) {
      actions.push('CONFIRM_DELIVERY');
    }
    if (isBuyer || isSeller) {
      actions.push('OPEN_DISPUTE');
    }
  }

  return actions;
}
