import * as PayoutService from '../services/payout.service.js';
import { successResponse } from '../utils/apiResponse.js';

export const requestPayout = async (req, res) => {
  const result = await PayoutService.requestPayout({
    sellerId: req.user._id,
    amountInPaise: req.valid.body.amountInPaise,
    bankAccount: req.valid.body.bankAccount,
    clientRequestKey: req.valid.headers['idempotency-key'],
    requestIp: req.ip,
  });
  return successResponse(
    res,
    result.idempotentReplay ? 200 : 201,
    'Payout request submitted successfully.',
    { payout: result.payout },
    { idempotentReplay: result.idempotentReplay }
  );
};

export const getPayouts = async (req, res) => {
  const { cursor, limit } = req.valid.query;
  const result = await PayoutService.listPayoutsForSeller({
    sellerId: req.user._id,
    cursor,
    limit,
  });
  return successResponse(res, 200, 'Payout requests fetched.', {
    payouts: result.items,
    nextCursor: result.nextCursor,
  });
};

export const cancelPayout = async (req, res) => {
  const payout = await PayoutService.cancelPayout({
    payoutId: req.valid.params.id,
    actorId: req.user._id,
    actorRole: req.user.role,
    reason: req.valid.body?.reason,
  });
  return successResponse(res, 200, 'Payout cancelled.', { payout });
};
