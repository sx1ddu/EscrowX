import express from 'express';
import { raiseDispute, getDisputes, resolveDispute } from '../controllers/dispute.controller.js';
import { protect, authorize } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.js';
import { financialMaintenance } from '../middlewares/maintenance.js';
import { idParams } from '../validators/common.js';
import {
  raiseDisputeBody,
  listDisputesQuery,
  resolveDisputeBody,
} from '../validators/dispute.schemas.js';

const router = express.Router();

router.post('/', protect, financialMaintenance, validate({ body: raiseDisputeBody }), raiseDispute);
router.get('/', protect, validate({ query: listDisputesQuery }), getDisputes);
router.patch(
  '/:id/resolve',
  protect,
  authorize('admin'),
  financialMaintenance,
  validate({ params: idParams, body: resolveDisputeBody }),
  resolveDispute
);

export default router;
