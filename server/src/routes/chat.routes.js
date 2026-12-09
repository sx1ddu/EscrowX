import express from 'express';
import {
  getMyChats,
  getChatById,
  getChatMessages,
  startChat,
  sendMessage,
} from '../controllers/chat.controller.js';
import { protect } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.js';
import { cursorQuery, idParams } from '../validators/common.js';
import { startChatBody, sendMessageBody, messagesQuery } from '../validators/chat.schemas.js';

const router = express.Router();
router.get('/', protect, validate({ query: cursorQuery }), getMyChats);
router.get('/:id', protect, validate({ params: idParams }), getChatById);
router.get(
  '/:id/messages',
  protect,
  validate({ params: idParams, query: messagesQuery }),
  getChatMessages
);
router.post('/start', protect, validate({ body: startChatBody }), startChat);
router.post(
  '/:id/messages',
  protect,
  validate({ params: idParams, body: sendMessageBody }),
  sendMessage
);
export default router;
