import OutboxEvent from '../models/outboxEvent.model.js';

/**
 * Inserts outbox events inside the caller's MongoDB transaction.
 *
 * Events with a dedupeKey are idempotent: if an event with the same key already
 * exists it is skipped. The existence check runs *before* inserting because a
 * duplicate-key error inside a transaction aborts the whole transaction on the
 * server; catching it and carrying on makes every later operation fail and the
 * driver retries the transaction for up to 120 seconds. Two transactions racing
 * on the same key get a write conflict instead, and the retried transaction
 * then sees the committed event and skips it.
 */
export async function enqueueOutbox(events, session) {
  if (!session) {
    throw new Error('enqueueOutbox requires a MongoDB session');
  }
  if (!Array.isArray(events) || events.length === 0) return [];

  const keys = events.map((ev) => ev.dedupeKey).filter(Boolean);
  let existingKeys = new Set();
  if (keys.length > 0) {
    const existing = await OutboxEvent.find({ dedupeKey: { $in: keys } })
      .select('dedupeKey')
      .session(session)
      .lean();
    existingKeys = new Set(existing.map((e) => e.dedupeKey));
  }

  const seenInBatch = new Set();
  const docs = [];
  for (const ev of events) {
    if (ev.dedupeKey) {
      if (existingKeys.has(ev.dedupeKey) || seenInBatch.has(ev.dedupeKey)) continue;
      seenInBatch.add(ev.dedupeKey);
    }
    docs.push({
      type: ev.type,
      payload: ev.payload,
      ...(ev.dedupeKey ? { dedupeKey: ev.dedupeKey } : {}),
      status: 'pending',
      availableAt: ev.availableAt || new Date(),
    });
  }

  if (docs.length === 0) return [];
  return OutboxEvent.insertMany(docs, { session, ordered: true });
}
