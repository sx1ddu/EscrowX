import fs from 'node:fs';
import path from 'node:path';
import { rupeesToPaise } from '../../src/utils/money.js';

export const MIGRATIONS_COLLECTION = 'migrations';

export function convertRupeesSafely(rupees, { acceptSubpaise = false } = {}) {
  try {
    return { paise: rupeesToPaise(rupees, { acceptSubpaise }), anomaly: null };
  } catch (err) {
    return {
      paise: null,
      anomaly: {
        code: err?.code || 'INVALID_AMOUNT',
        rupees,
      },
    };
  }
}

export async function runInBatches(cursor, batchSize = 500, handler) {
  let batch = [];
  for await (const doc of cursor) {
    batch.push(doc);
    if (batch.length >= batchSize) {
      await handler(batch);
      batch = [];
    }
  }
  if (batch.length > 0) {
    await handler(batch);
  }
}

export async function createMigrationContext({
  mongoose,
  options = {},
  reportsDir,
  now = new Date(),
} = {}) {
  const db = mongoose.connection.db;
  const resolvedReportsDir =
    reportsDir || path.resolve(process.cwd(), 'reports');
  return {
    db,
    mongoose,
    now,
    config: {
      acceptSubpaise: Boolean(options.acceptSubpaise),
      backupPath: options.backupPath || null,
      fromCsv: options.fromCsv || null,
      soakDays: options.soakDays !== undefined ? Number(options.soakDays) : 7,
      operator: options.operator || process.env.USER || process.env.USERNAME || 'operator',
      gitSha: process.env.GIT_SHA || 'local',
      shipByMs: Number(process.env.SHIP_BY_DAYS || 5) * 24 * 60 * 60 * 1000,
      reviewWindowMs: Number(process.env.REVIEW_WINDOW_DAYS || 7) * 24 * 60 * 60 * 1000,
      reservationTtlMs: Number(process.env.RESERVATION_TTL_MINUTES || 30) * 60 * 1000,
    },
    manualItems: [],
    addManualItem(item) {
      this.manualItems.push(item);
    },
    async writeReport(filename, data) {
      fs.mkdirSync(resolvedReportsDir, { recursive: true });
      const target = path.join(resolvedReportsDir, filename);
      fs.writeFileSync(target, JSON.stringify(data, null, 2), 'utf8');
      return target;
    },
  };
}

export async function assertDependenciesSatisfied(migration, ctx) {
  const col = ctx.db.collection(MIGRATIONS_COLLECTION);
  for (const dep of migration.dependsOn || []) {
    const row = await col.findOne({ id: dep, mode: 'apply', verified: true });
    if (!row) {
      throw new Error(
        `Migration ${migration.id} cannot run before dependency ${dep} is applied and verified`
      );
    }
  }
}

export async function runMigration(migration, mode, ctx) {
  if (!['dryRun', 'apply', 'verify'].includes(mode)) {
    throw new Error(`Unknown migration mode: ${mode}`);
  }
  if (mode === 'apply') {
    await assertDependenciesSatisfied(migration, ctx);
  }

  const startedAt = new Date();
  const result = await migration[mode](ctx);
  const finishedAt = new Date();

  const col = ctx.db.collection(MIGRATIONS_COLLECTION);
  await col.insertOne({
    id: migration.id,
    mode,
    startedAt,
    finishedAt,
    stats: result,
    anomaliesCount: Array.isArray(result?.anomalies) ? result.anomalies.length : 0,
    verified: mode === 'verify' ? Boolean(result?.ok) : false,
    operator: ctx.config.operator,
    gitSha: ctx.config.gitSha,
  });

  if (mode === 'verify' && result?.ok) {
    await col.updateMany(
      { id: migration.id, mode: 'apply' },
      { $set: { verified: true, verifiedAt: finishedAt } }
    );
  }

  return result;
}
