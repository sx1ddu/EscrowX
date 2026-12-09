import mongoose from 'mongoose';

let lastAttemptCount = 0;

export function getLastTransactionAttempts() {
  return lastAttemptCount;
}

/**
 * Run fn inside a MongoDB transaction with automatic retry on TransientTransactionError /
 * UnknownTransactionCommitResult.
 * fn MUST be free of external side effects (no HTTP, email, socket, Bull).
 *
 * @template T
 * @param {(session: import('mongoose').ClientSession) => Promise<T>} fn
 * @param {{ maxCommitTimeMS?: number }} [opts]
 * @returns {Promise<T>}
 */
export async function runInTransaction(fn, opts = {}) {
  const maxCommitTimeMS = opts.maxCommitTimeMS ?? 10_000;
  let attempts = 0;
  let result;

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(
      async () => {
        attempts += 1;
        result = await fn(session);
      },
      {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        maxCommitTimeMS,
      }
    );
    lastAttemptCount = attempts;
    return result;
  } finally {
    await session.endSession();
  }
}
