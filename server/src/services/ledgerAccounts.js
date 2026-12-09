import { assertObjectId } from '../utils/ids.js';

export const ACCOUNTS = Object.freeze({
  PLATFORM_CASH: 'asset:platform_cash',
  ESCROW: 'liability:escrow',
  REFUND_PAYABLE: 'liability:refund_payable',
  PLATFORM_FEES: 'revenue:platform_fees',
  OPENING_BALANCE: 'equity:opening_balance',
});

export const ACCOUNT_PATTERNS = Object.freeze([
  /^asset:platform_cash$/,
  /^liability:escrow$/,
  /^liability:refund_payable$/,
  /^revenue:platform_fees$/,
  /^equity:opening_balance$/,
  /^liability:seller_available:[a-f\d]{24}$/i,
  /^liability:seller_payout_reserved:[a-f\d]{24}$/i,
]);

export function sellerAvailable(sellerId) {
  return `liability:seller_available:${assertObjectId(sellerId, 'sellerId')}`;
}

export function sellerReserved(sellerId) {
  return `liability:seller_payout_reserved:${assertObjectId(sellerId, 'sellerId')}`;
}

export function isValidAccountKey(key) {
  return typeof key === 'string' && ACCOUNT_PATTERNS.some((re) => re.test(key));
}

export function isProjectedAccount(key) {
  return (
    key.startsWith('liability:seller_available:') ||
    key.startsWith('liability:seller_payout_reserved:')
  );
}

export function describeAccount(key) {
  if (key === ACCOUNTS.PLATFORM_CASH) {
    return { key, type: 'asset', normalSide: 'debit', projected: false };
  }
  if (key === ACCOUNTS.ESCROW || key === ACCOUNTS.REFUND_PAYABLE) {
    return { key, type: 'liability', normalSide: 'credit', projected: false };
  }
  if (key === ACCOUNTS.PLATFORM_FEES) {
    return { key, type: 'revenue', normalSide: 'credit', projected: false };
  }
  if (key === ACCOUNTS.OPENING_BALANCE) {
    return { key, type: 'equity', normalSide: 'credit', projected: false };
  }
  if (
    key.startsWith('liability:seller_available:') ||
    key.startsWith('liability:seller_payout_reserved:')
  ) {
    const ownerUser = key.split(':')[2];
    assertObjectId(ownerUser, 'ownerUser');
    return { key, type: 'liability', normalSide: 'credit', projected: true, ownerUser };
  }
  throw new Error(`Unknown ledger account key: ${key}`);
}
