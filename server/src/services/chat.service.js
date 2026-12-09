import Chat from '../models/chat.model.js';
import Message from '../models/message.model.js';
import Product from '../models/product.model.js';
import User from '../models/user.model.js';
import { Errors } from '../utils/errors.js';
import { assertObjectId } from '../utils/ids.js';
import { cursorQuery, toPage } from '../utils/pagination.js';
import { runInTransaction } from '../db/transaction.js';
import { enqueueOutbox } from './outbox.service.js';
import { broadcastToChat } from '../sockets/index.js';

function makeParticipantsKey(a, b) {
  return [String(a), String(b)].sort().join(':');
}

export async function listChats({ userId, cursor, limit = 20 }) {
  assertObjectId(userId, 'userId');
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const rows = await Chat.find(cursorQuery({ participants: userId, isBlocked: false }, cursor))
    .populate('participants', 'name avatar')
    .populate('product', 'title images priceInPaise')
    .sort({ updatedAt: -1 })
    .limit(safeLimit + 1)
    .lean();
  return toPage(rows, safeLimit);
}

export async function getChat({ chatId, userId }) {
  assertObjectId(chatId, 'chatId');
  assertObjectId(userId, 'userId');

  const chat = await Chat.findById(chatId)
    .populate('participants', 'name avatar')
    .populate('product', 'title images priceInPaise')
    .lean();
  if (!chat) throw Errors.notFound('Chat');

  const isMember = chat.participants.some((p) => String(p._id || p) === String(userId));
  if (!isMember) throw Errors.forbidden('Access denied.');

  return chat;
}

export async function listMessages({ chatId, userId, before, limit = 30 }) {
  assertObjectId(chatId, 'chatId');
  assertObjectId(userId, 'userId');

  const chat = await Chat.findById(chatId).select('participants isBlocked').lean();
  if (!chat) throw Errors.notFound('Chat');
  const isMember = chat.participants.some((p) => String(p) === String(userId));
  if (!isMember) throw Errors.forbidden('Access denied.');

  const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 50);
  const rows = await Message.find(cursorQuery({ chat: chatId }, before))
    .populate('sender', 'name avatar')
    .sort({ _id: -1 })
    .limit(safeLimit + 1)
    .lean();

  return toPage(rows, safeLimit);
}

export async function startChat({ userId, recipientId, productId }) {
  assertObjectId(userId, 'userId');
  assertObjectId(recipientId, 'recipientId');
  assertObjectId(productId, 'productId');

  if (String(userId) === String(recipientId)) {
    throw Errors.validation({ fieldErrors: { recipientId: ['Cannot start a chat with yourself'] } });
  }

  const [recipient, product] = await Promise.all([
    User.findById(recipientId).select('_id isBanned').lean(),
    Product.findById(productId).select('_id seller status').lean(),
  ]);

  if (!recipient) throw Errors.notFound('Recipient');
  if (!product || product.status === 'deleted') throw Errors.notFound('Product');

  const sellerId = String(product.seller);
  if (sellerId !== String(recipientId) && sellerId !== String(userId)) {
    throw Errors.validation({
      fieldErrors: { productId: ['Product must belong to either participant'] },
    });
  }

  const key = makeParticipantsKey(userId, recipientId);
  let chat = await Chat.findOne({ participantsKey: key, product: productId });
  if (!chat) {
    try {
      chat = await Chat.create({
        participants: [userId, recipientId],
        participantsKey: key,
        product: productId,
      });
    } catch (err) {
      if (err?.code === 11000) {
        chat = await Chat.findOne({ participantsKey: key, product: productId });
      } else {
        throw err;
      }
    }
  }

  return Chat.findById(chat._id)
    .populate('participants', 'name avatar')
    .populate('product', 'title images priceInPaise')
    .lean();
}

export async function sendMessage({ chatId, userId, content, now = new Date() }) {
  assertObjectId(chatId, 'chatId');
  assertObjectId(userId, 'userId');

  const trimmed = String(content || '').trim();
  if (!trimmed) {
    throw Errors.validation({ fieldErrors: { content: ['Message content cannot be empty'] } });
  }

  const { chat, savedMessage } = await runInTransaction(async (session) => {
    const existing = await Chat.findById(chatId).session(session);
    if (!existing) throw Errors.notFound('Chat');

    const isMember = existing.participants.some((p) => String(p) === String(userId));
    if (!isMember) throw Errors.forbidden('Access denied.');
    if (existing.isBlocked) {
      throw Errors.forbidden('This conversation is blocked.');
    }

    const [created] = await Message.create(
      [
        {
          chat: existing._id,
          sender: userId,
          content: trimmed,
          type: 'text',
        },
      ],
      { session }
    );

    existing.lastMessage = {
      content: trimmed.slice(0, 200),
      sender: userId,
      at: now,
    };
    await existing.save({ session });

    const otherUserId = existing.participants.find((p) => String(p) !== String(userId));
    if (otherUserId) {
      await enqueueOutbox(
        [
          {
            type: 'NOTIFY',
            payload: {
              userIds: [String(otherUserId)],
              event: 'NEW_MESSAGE',
              data: {
                chatId: String(existing._id),
                messageId: String(created._id),
                senderId: String(userId),
                preview: trimmed.slice(0, 80),
              },
            },
            dedupeKey: `notify:msg:${created._id}`,
          },
        ],
        session
      );
    }

    return { chat: existing, savedMessage: created };
  });

  const populated = await Message.findById(savedMessage._id)
    .populate('sender', 'name avatar')
    .lean();
  broadcastToChat(String(chat._id), 'NEW_MESSAGE', {
    chatId: String(chat._id),
    message: populated,
  });

  return populated;
}
