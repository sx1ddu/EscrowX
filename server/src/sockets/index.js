import { Server } from 'socket.io';
import { z } from 'zod';
import { verifyAccessToken } from '../utils/jwt.js';
import User from '../models/user.model.js';
import Chat from '../models/chat.model.js';
import logger from '../utils/logger.js';
import { objectId } from '../validators/common.js';

let io;

const chatIdPayload = z.union([
  objectId,
  z.object({ chatId: objectId }).passthrough(),
]);

const typingPayload = z
  .object({
    chatId: objectId,
  })
  .passthrough();

const BUCKET_CAPACITY = 20;
const BUCKET_WINDOW_MS = 10_000;
const MAX_VIOLATIONS = 3;

function attachRateLimitGuard(socket) {
  let tokens = BUCKET_CAPACITY;
  let lastRefill = Date.now();
  let violations = 0;

  return function consumeToken() {
    const now = Date.now();
    const elapsed = now - lastRefill;
    if (elapsed >= BUCKET_WINDOW_MS) {
      tokens = BUCKET_CAPACITY;
      lastRefill = now;
    }
    if (tokens > 0) {
      tokens -= 1;
      return true;
    }
    violations += 1;
    if (violations >= MAX_VIOLATIONS) {
      logger.warn(`Socket rate limit exceeded (${violations} violations), disconnecting`, {
        userId: socket.userId,
      });
      socket.disconnect(true);
    }
    return false;
  };
}

function withEventGuard(socket, consumeToken, schema, handler) {
  return async (payload) => {
    if (!consumeToken()) return;
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      socket.emit('ERROR', { code: 'VALIDATION_ERROR', message: 'Invalid socket payload.' });
      return;
    }
    await handler(parsed.data);
  };
}

export const initSocket = (server) => {
  io = new Server(server, {
    cors: { origin: process.env.CLIENT_URL, credentials: true },
    pingTimeout: 60000,
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('UNAUTHORIZED'));

      const decoded = verifyAccessToken(token);
      const user = await User.findById(decoded.id)
        .select('role isBanned tokenVersion')
        .lean();

      if (!user) return next(new Error('UNAUTHORIZED'));
      if (user.isBanned) return next(new Error('ACCOUNT_BANNED'));
      if (decoded.tv !== undefined && (user.tokenVersion ?? 0) !== decoded.tv) {
        return next(new Error('SESSION_REVOKED'));
      }

      socket.userId = decoded.id;
      socket.data.userId = decoded.id;
      socket.data.role = user.role;
      socket.data.tokenExpMs = decoded.exp ? decoded.exp * 1000 : null;
      return next();
    } catch (err) {
      if (err?.name === 'TokenExpiredError') {
        return next(new Error('TOKEN_EXPIRED'));
      }
      return next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.userId;
    const consumeToken = attachRateLimitGuard(socket);
    logger.info(`Socket connected: ${userId}`);

    socket.join(`user:${userId}`);
    if (socket.data.role === 'admin') {
      socket.join('role:admin');
    }

    let expiryTimer = null;
    if (socket.data.tokenExpMs) {
      const delayMs = Math.max(0, socket.data.tokenExpMs - Date.now());
      expiryTimer = setTimeout(() => {
        socket.emit('TOKEN_EXPIRED', { reason: 'Access token expired' });
        socket.disconnect(true);
      }, delayMs);
      expiryTimer.unref?.();
    }

    socket.on(
      'JOIN_CHAT',
      withEventGuard(socket, consumeToken, chatIdPayload, async (data) => {
        const chatId = typeof data === 'string' ? data : data.chatId;
        try {
          const chat = await Chat.findById(chatId).select('participants isBlocked');
          if (!chat || chat.isBlocked) return;

          const isMember = chat.participants.some((p) => p.toString() === userId.toString());
          if (isMember) {
            socket.join(`chat:${chatId}`);
          }
        } catch (err) {
          logger.error(`Error in JOIN_CHAT for ${chatId}: ${err.message}`);
        }
      })
    );

    socket.on(
      'LEAVE_CHAT',
      withEventGuard(socket, consumeToken, chatIdPayload, async (data) => {
        const chatId = typeof data === 'string' ? data : data.chatId;
        socket.leave(`chat:${chatId}`);
      })
    );

    socket.on(
      'TYPING',
      withEventGuard(socket, consumeToken, typingPayload, async ({ chatId }) => {
        const room = `chat:${chatId}`;
        if (!socket.rooms.has(room)) return;
        socket.to(room).emit('USER_TYPING', { userId, chatId });
      })
    );

    socket.on('disconnect', () => {
      if (expiryTimer) {
        clearTimeout(expiryTimer);
        expiryTimer = null;
      }
    });
  });

  return io;
};

export const notifyUser = (userId, event, data) => {
  if (io) io.to(`user:${userId}`).emit(event, data);
};

export const broadcastToChat = (chatId, event, data) => {
  if (io) io.to(`chat:${chatId}`).emit(event, data);
};

export const disconnectUser = (userId) => {
  if (io) io.in(`user:${userId}`).disconnectSockets(true);
};

export const getIO = () => io;
