import { describe, it, expect } from 'vitest';
import { getAvailableOrderActions } from './orderActions.js';

const buyer = { _id: 'b1', role: 'buyer' };
const seller = { _id: 's1', role: 'seller' };
const admin = { _id: 'a1', role: 'admin' };

describe('getAvailableOrderActions', () => {
  it('allows PAY and CANCEL_UNFUNDED only for buyer on pending orders', () => {
    const order = { _id: 'o1', buyer: 'b1', seller: 's1', escrowStatus: 'pending' };
    expect(getAvailableOrderActions(order, buyer)).toEqual(['PAY', 'CANCEL_UNFUNDED']);
    expect(getAvailableOrderActions(order, seller)).toEqual([]);
  });

  it('allows MARK_DELIVERED, SELLER_CANCEL_FUNDED for seller and REFUND_UNSHIPPED for buyer only after shipByAt', () => {
    const future = new Date(Date.now() + 60_000).toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();

    const orderBeforeDeadline = { _id: 'o1', buyer: 'b1', seller: 's1', escrowStatus: 'funded', shipByAt: future };
    expect(getAvailableOrderActions(orderBeforeDeadline, buyer)).toEqual(['OPEN_DISPUTE']);
    expect(getAvailableOrderActions(orderBeforeDeadline, seller)).toEqual([
      'MARK_DELIVERED',
      'SELLER_CANCEL_FUNDED',
      'OPEN_DISPUTE',
    ]);

    const orderPastDeadline = { _id: 'o1', buyer: 'b1', seller: 's1', escrowStatus: 'funded', shipByAt: past };
    expect(getAvailableOrderActions(orderPastDeadline, buyer)).toEqual(['REFUND_UNSHIPPED', 'OPEN_DISPUTE']);
    expect(getAvailableOrderActions(orderPastDeadline, admin)).toEqual(['MARK_DELIVERED']);
  });

  it('allows CONFIRM_DELIVERY and OPEN_DISPUTE on delivered orders', () => {
    const order = { _id: 'o1', buyer: 'b1', seller: 's1', escrowStatus: 'delivered' };
    expect(getAvailableOrderActions(order, buyer)).toEqual(['CONFIRM_DELIVERY', 'OPEN_DISPUTE']);
    expect(getAvailableOrderActions(order, seller)).toEqual(['OPEN_DISPUTE']);
  });

  it('returns empty actions for terminal states', () => {
    for (const escrowStatus of ['released', 'refunded', 'cancelled']) {
      const order = { _id: 'o1', buyer: 'b1', seller: 's1', escrowStatus };
      expect(getAvailableOrderActions(order, buyer)).toEqual([]);
      expect(getAvailableOrderActions(order, seller)).toEqual([]);
    }
  });
});
