import * as DisputeService from '../services/dispute.service.js';
import { successResponse } from '../utils/apiResponse.js';

export const raiseDispute = async (req, res) => {
  const { orderId, reason, description } = req.valid.body;
  const { dispute, order } = await DisputeService.createDispute({
    orderId,
    userId: req.user._id,
    reason,
    description,
  });
  return successResponse(
    res,
    201,
    'Dispute raised. Our team will review within 48 hours.',
    { dispute, order }
  );
};

export const getDisputes = async (req, res) => {
  const { status, cursor, limit } = req.valid.query;
  const result = await DisputeService.listDisputes({
    userId: req.user._id,
    role: req.user.role,
    status,
    cursor,
    limit,
  });
  return successResponse(res, 200, 'Disputes fetched.', {
    disputes: result.items,
    nextCursor: result.nextCursor,
  });
};

export const resolveDispute = async (req, res) => {
  const { resolution, adminNotes } = req.valid.body;
  const { dispute, order } = await DisputeService.resolveDispute({
    disputeId: req.valid.params.id,
    adminId: req.user._id,
    resolution,
    adminNotes,
  });
  return successResponse(res, 200, 'Dispute resolved.', { dispute, order });
};
