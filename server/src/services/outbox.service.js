import OutboxEvent from '../models/outboxEvent.model.js';

export async function enqueueOutbox(events, session) {
  if (!session) {
    throw new Error('enqueueOutbox requires a MongoDB session');
  }
  if (!Array.isArray(events) || events.length === 0) return [];

  const docs = events.map((ev) => ({
    type: ev.type,
    payload: ev.payload,
    dedupeKey: ev.dedupeKey,
    status: 'pending',
    availableAt: ev.availableAt || new Date(),
  }));

  try {
    return await OutboxEvent.insertMany(docs, { session, ordered: true });
  } catch (err) {
    if (err?.code === 11000) {
      // Idempotent deduplication within/across retries
      return [];
    }
    throw err;
  }
}
