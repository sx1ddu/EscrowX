import LedgerService from '../services/ledger.service.js';
import * as RefundService from '../services/refund.service.js';
import { successResponse } from '../utils/apiResponse.js';

export const getWallet = async (req, res) => {
  const wallet = await LedgerService.getWallet(req.user._id);
  return successResponse(res, 200, 'Wallet fetched.', { wallet });
};

export const getStatement = async (req, res) => {
  const { cursor, limit } = req.valid.query;
  const result = await LedgerService.getStatement({
    userId: req.user._id,
    cursor,
    limit,
  });
  return successResponse(res, 200, 'Statement fetched.', {
    items: result.items,
    nextCursor: result.nextCursor,
  });
};

export const getMyRefunds = async (req, res) => {
  const { cursor, limit } = req.valid.query;
  const result = await RefundService.listForBuyer({
    buyerId: req.user._id,
    cursor,
    limit,
  });
  return successResponse(res, 200, 'Refunds fetched.', {
    items: result.items,
    nextCursor: result.nextCursor,
  });
};
