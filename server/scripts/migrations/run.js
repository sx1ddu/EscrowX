import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { pathToFileURL } from 'node:url';
import '../../src/config/loadEnv.js';
import { createMigrationContext, runMigration } from './_framework.js';
import M00 from './M-00.js';
import M01 from './M-01.js';
import M02 from './M-02.js';
import M03 from './M-03.js';
import M04 from './M-04.js';
import M05 from './M-05.js';
import M06 from './M-06.js';
import M07 from './M-07.js';
import M08 from './M-08.js';
import M09 from './M-09.js';
import M10 from './M-10.js';
import M11 from './M-11.js';
import M12 from './M-12.js';
import M13 from './M-13.js';
import M05b from './M-05b.js';
import M14 from './M-14.js';


export const CUTOVER_MIGRATIONS = [
  M00,
  M01,
  M02,
  M03,
  M04,
  M05,
  M06,
  M07,
  M08,
  M05b,
  M09,
  M10,
  M11,
  M12,
  M13,
];

export const ALL_MIGRATIONS = [...CUTOVER_MIGRATIONS, M14];

export function formatManualReconciliationMarkdown(items = []) {
  const lines = [
    '# Manual Reconciliation Checklist',
    '',
    '| Type | ID | Issue | Observed Values | Default Action | Decision Needed |',
    '|---|---|---|---|---|---|',
  ];
  for (const item of items) {
    lines.push(
      `| ${item.type} | ${item.id} | ${item.issue} | \`${JSON.stringify(item.observedValues)}\` | ${item.defaultAction} | ${item.decisionNeeded} |`
    );
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Runs migrations in order.
 *
 * - dryRun: reports what would change; writes nothing except reports.
 * - verify: re-checks already applied migrations.
 * - apply:  for EACH migration, apply and then immediately verify it. A migration
 *           only counts as done when its verify passes, and later migrations
 *           depend on that (assertDependenciesSatisfied). The run stops at the
 *           first failed verify, so a partial cutover never continues blindly.
 *           Re-running after a fix resumes safely: every apply is idempotent.
 */
export async function runAllMigrations({
  mode = 'dryRun',
  only,
  includeM14 = false,
  options = {},
  reportsDir,
  mongooseInstance = mongoose,
} = {}) {
  const list = includeM14 ? ALL_MIGRATIONS : CUTOVER_MIGRATIONS;
  const targets = only ? ALL_MIGRATIONS.filter((m) => m.id === only) : list;
  if (targets.length === 0) {
    throw new Error(`No matching migration found for --only ${only}`);
  }
  if (mode === 'apply' && process.env.FINANCIAL_MAINTENANCE !== 'true') {
    throw new Error(
      'Refusing to apply migrations: set FINANCIAL_MAINTENANCE=true for the API, worker and this runner first'
    );
  }

  const ctx = await createMigrationContext({ mongoose: mongooseInstance, options, reportsDir });
  const results = [];
  let stoppedAt = null;

  for (const migration of targets) {
    if (mode === 'apply') {
      const applied = await runMigration(migration, 'apply', ctx);
      const verified = await runMigration(migration, 'verify', ctx);
      results.push({ id: migration.id, result: applied, verify: verified });
      if (!verified?.ok) {
        stoppedAt = migration.id;
        break;
      }
    } else {
      const res = await runMigration(migration, mode, ctx);
      results.push({ id: migration.id, result: res });
    }
  }

  if (reportsDir) {
    fs.mkdirSync(reportsDir, { recursive: true });
    fs.writeFileSync(
      path.join(reportsDir, 'MANUAL_RECONCILIATION.md'),
      formatManualReconciliationMarkdown(ctx.manualItems),
      'utf8'
    );
  }

  return { ok: stoppedAt === null, stoppedAt, results, manualItems: ctx.manualItems };
}

function parseCliArgs(argv) {
  const args = { mode: 'dryRun', options: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run' || a === 'dry-run') args.mode = 'dryRun';
    else if (a === '--apply' || a === 'apply') args.mode = 'apply';
    else if (a === '--verify' || a === 'verify') args.mode = 'verify';
    else if (a === '--only') args.only = argv[++i];
    else if (a === '--include-m14') args.includeM14 = true;
    else if (a === '--accept-subpaise') args.options.acceptSubpaise = true;
    else if (a === '--backup-path') args.options.backupPath = argv[++i];
    else if (a === '--from-csv') args.options.fromCsv = argv[++i];
    else if (a === '--report') args.reportOut = argv[++i];
    else if (a === '--soak-days') args.options.soakDays = Number(argv[++i]);
  }
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const parsed = parseCliArgs(process.argv.slice(2));
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error('MONGO_URI must be set');
    process.exit(1);
  }
  // Use the same database as the API (DB_NAME), not whatever the URI path says.
  await mongoose.connect(uri, {
    dbName: process.env.DB_NAME || 'escrowx',
    appName: 'escrowx-migrate',
  });
  let exitCode = 0;
  try {
    const summary = await runAllMigrations({
      mode: parsed.mode,
      only: parsed.only,
      includeM14: parsed.includeM14,
      options: parsed.options,
      reportsDir: path.resolve(process.cwd(), 'reports'),
    });
    if (parsed.reportOut) {
      fs.writeFileSync(parsed.reportOut, JSON.stringify(summary, null, 2), 'utf8');
    }
    console.log(JSON.stringify(summary, null, 2));
    if (!summary.ok) {
      console.error(`Migration run stopped: ${summary.stoppedAt} failed verification. See reports/.`);
      exitCode = 2;
    }
  } catch (err) {
    console.error(`Migration run failed: ${err.message}`);
    exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
  process.exit(exitCode);
}
