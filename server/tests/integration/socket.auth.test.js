import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { io as ClientIO } from 'socket.io-client';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { createApp } from '../helpers/setup.js';
import { makeUser } from '../helpers/factories.js';
import { tokenFor } from '../helpers/auth.js';
import { initSocket } from '../../src/sockets/index.js';
import Chat from '../../src/models/chat.model.js';

function connectClient(port, userOrToken) {
  const token = typeof userOrToken === 'string' ? userOrToken : tokenFor(userOrToken);
  return new Promise((resolve, reject) => {
    const client = ClientIO(`http://127.0.0.1:${port}`, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
    });
    client.on('connect', () => resolve(client));
    client.on('connect_error', reject);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('T1.7 & T4.3 Socket Event Authorization & Security (TC-SOCK-01..06)', () => {
  let httpServer;
  let ioServer;
  let port;

  before(async () => {
    await startDb();
    const app = createApp();
    httpServer = http.createServer(app);
    ioServer = initSocket(httpServer);
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        port = httpServer.address().port;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => ioServer.close(() => resolve()));
    await stopDb();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it('TC-SOCK-01..03: ignores SEND_MESSAGE, blocks non-member TYPING, and delivers member TYPING with server userId', async () => {
    const buyer = await makeUser({ role: 'buyer' });
    const seller = await makeUser({ role: 'seller' });
    const attacker = await makeUser({ role: 'buyer' });

    const chat = await Chat.create({
      participants: [buyer._id, seller._id],
      participantsKey: [buyer._id, seller._id].map(String).sort().join(':'),
    });

    const buyerSock = await connectClient(port, buyer);
    const sellerSock = await connectClient(port, seller);
    const attackerSock = await connectClient(port, attacker);

    try {
      const receivedMessages = [];
      const receivedTyping = [];
      buyerSock.on('NEW_MESSAGE', (d) => receivedMessages.push(d));
      sellerSock.on('NEW_MESSAGE', (d) => receivedMessages.push(d));
      buyerSock.on('USER_TYPING', (d) => receivedTyping.push(d));

      buyerSock.emit('JOIN_CHAT', chat._id.toString());
      sellerSock.emit('JOIN_CHAT', chat._id.toString());
      attackerSock.emit('JOIN_CHAT', chat._id.toString());
      await sleep(100);

      attackerSock.emit('SEND_MESSAGE', {
        chatId: chat._id.toString(),
        message: { content: 'Injected' },
      });
      attackerSock.emit('TYPING', {
        chatId: chat._id.toString(),
        userId: seller._id.toString(),
      });
      await sleep(100);

      assert.equal(receivedMessages.length, 0);
      assert.equal(receivedTyping.length, 0);

      sellerSock.emit('TYPING', {
        chatId: chat._id.toString(),
        userId: attacker._id.toString(),
      });
      await sleep(100);

      assert.equal(receivedTyping.length, 1);
      assert.equal(receivedTyping[0].chatId, chat._id.toString());
      assert.equal(receivedTyping[0].userId, seller._id.toString());
    } finally {
      buyerSock.disconnect();
      sellerSock.disconnect();
      attackerSock.disconnect();
    }
  });

  it('TC-SOCK-04: disconnects socket after exceeding rate limit violations', async () => {
    const user = await makeUser({ role: 'buyer' });
    const sock = await connectClient(port, user);

    let disconnected = false;
    sock.on('disconnect', () => {
      disconnected = true;
    });

    for (let i = 0; i < 25; i++) {
      sock.emit('LEAVE_CHAT', '507f1f77bcf86cd799439011');
    }
    await sleep(150);
    assert.equal(disconnected, true);
  });

  it('TC-SOCK-05 & TC-SOCK-06: rejects banned users with ACCOUNT_BANNED and expired tokens with TOKEN_EXPIRED', async () => {
    const bannedUser = await makeUser({ role: 'buyer', isBanned: true });
    await assert.rejects(
      () => connectClient(port, bannedUser),
      (err) => err?.message === 'ACCOUNT_BANNED'
    );

    const activeUser = await makeUser({ role: 'buyer' });
    const expiredTok = jwt.sign(
      { id: activeUser._id.toString(), role: 'buyer', tv: 0 },
      process.env.JWT_ACCESS_SECRET,
      { expiresIn: -10 }
    );
    await assert.rejects(
      () => connectClient(port, expiredTok),
      (err) => err?.message === 'TOKEN_EXPIRED'
    );
  });
});
