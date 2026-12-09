import * as ChatService from '../services/chat.service.js';
import { successResponse } from '../utils/apiResponse.js';

export const getMyChats = async (req, res) => {
  const { cursor, limit } = req.valid.query;
  const result = await ChatService.listChats({
    userId: req.user._id,
    cursor,
    limit,
  });
  return successResponse(res, 200, 'Chats fetched.', {
    chats: result.items,
    nextCursor: result.nextCursor,
  });
};

export const getChatById = async (req, res) => {
  const chat = await ChatService.getChat({
    chatId: req.valid.params.id,
    userId: req.user._id,
  });
  return successResponse(res, 200, 'Chat fetched.', { chat });
};

export const getChatMessages = async (req, res) => {
  const { before, limit } = req.valid.query;
  const result = await ChatService.listMessages({
    chatId: req.valid.params.id,
    userId: req.user._id,
    before,
    limit,
  });
  return successResponse(res, 200, 'Messages fetched.', {
    messages: result.items,
    nextCursor: result.nextCursor,
  });
};

export const startChat = async (req, res) => {
  const { recipientId, productId } = req.valid.body;
  const chat = await ChatService.startChat({
    userId: req.user._id,
    recipientId,
    productId,
  });
  return successResponse(res, 200, 'Chat ready.', { chatId: chat._id, chat });
};

export const sendMessage = async (req, res) => {
  const message = await ChatService.sendMessage({
    chatId: req.valid.params.id,
    userId: req.user._id,
    content: req.valid.body.content,
  });
  return successResponse(res, 201, 'Message sent.', { message });
};
