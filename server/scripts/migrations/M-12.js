import crypto from 'node:crypto';
import mongoose from 'mongoose';

/**
 * Embedded v1 messages without their own _id get a deterministic id derived from
 * the chat id and the message's position, so re-running the migration (or
 * resuming after a crash) inserts nothing twice.
 */
function deterministicMessageId(chatId, index) {
  const hex = crypto.createHash('sha256').update(`m12:${chatId}:${index}`).digest('hex').slice(0, 24);
  return new mongoose.Types.ObjectId(hex);
}

function makeParticipantsKey(participants = []) {
  return participants
    .map((p) => String(p))
    .sort()
    .join(':');
}

export default {
  id: 'M-12',
  description: 'Extract embedded Chat.messages into top-level Message documents and set participantsKey',
  dependsOn: ['M-11'],

  async dryRun(ctx) {
    const chats = await ctx.db.collection('chats').find({}).toArray();
    let totalMessages = 0;
    for (const c of chats) {
      totalMessages += Array.isArray(c.messages) ? c.messages.length : 0;
    }
    return { chats: chats.length, totalMessages, anomalies: [] };
  },

  async apply(ctx) {
    const chatsCol = ctx.db.collection('chats');
    const messagesCol = ctx.db.collection('messages');
    const chats = await chatsCol.find({}).toArray();
    let migratedMessages = 0;

    for (const c of chats) {
      const updates = { participantsKey: makeParticipantsKey(c.participants) };
      if (Array.isArray(c.messages) && c.messages.length > 0) {
        const docs = c.messages.map((m, index) => ({
          _id: m._id || deterministicMessageId(c._id, index),
          chat: c._id,
          sender: m.sender || null,
          content: m.content || '',
          type: !m.sender && m.type === 'system' ? 'system' : 'text',
          readBy: Array.isArray(m.readBy) ? m.readBy : [],
          createdAt: m.createdAt || c.createdAt || ctx.now,
          updatedAt: m.updatedAt || m.createdAt || ctx.now,
        }));
        try {
          const ins = await messagesCol.insertMany(docs, { ordered: false });
          migratedMessages += ins.insertedCount || 0;
        } catch (err) {
          if (err?.code !== 11000 && !err?.writeErrors?.every((w) => w.code === 11000)) {
            throw err;
          }
        }
        const last = docs[docs.length - 1];
        updates.lastMessage = {
          content: last.content,
          sender: last.sender,
          createdAt: last.createdAt,
        };
      }
      await chatsCol.updateOne({ _id: c._id }, { $set: updates });
    }

    return { chatsProcessed: chats.length, migratedMessages, anomalies: [] };
  },

  async verify(ctx) {
    const chats = await ctx.db.collection('chats').find({}).toArray();
    const messagesCol = ctx.db.collection('messages');
    const failures = [];
    for (const c of chats) {
      if (Array.isArray(c.messages)) {
        // Every embedded message must exist exactly once under its migrated id
        // (new v2 messages in the same chat are ignored by this check).
        const ids = c.messages.map((m, index) => m._id || deterministicMessageId(c._id, index));
        const cnt = await messagesCol.countDocuments({ _id: { $in: ids }, chat: c._id });
        if (cnt !== c.messages.length) {
          failures.push({
            chatId: String(c._id),
            expected: c.messages.length,
            actual: cnt,
          });
        }
      }
    }
    return { ok: failures.length === 0, failures };
  },
};
