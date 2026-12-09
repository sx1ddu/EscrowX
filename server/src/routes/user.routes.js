import express from 'express';
import { getMe, updateMe, getUserById } from '../controllers/user.controller.js';
import { protect } from '../middlewares/auth.middleware.js';
import { imageUpload } from '../utils/upload.js';
import { validate } from '../middlewares/validate.js';
import { idParams } from '../validators/common.js';
import { updateMeBody } from '../validators/user.schemas.js';

const router = express.Router();

router.get('/me', protect, getMe);
router.put(
  '/me',
  protect,
  imageUpload.single('avatar'),
  validate({ body: updateMeBody }),
  updateMe
);
router.get('/:id', validate({ params: idParams }), getUserById);

export default router;
