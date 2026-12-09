import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, '../../src');

function walkJsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkJsFiles(full));
    else if (entry.name.endsWith('.js')) results.push(full);
  }
  return results;
}

function norm(rel) {
  return rel.replace(/\\/g, '/');
}

describe('TC-ARCH-01 Single Writer of Financial Fields', () => {
  it('ensures only escrowTransition.js mutates Order.escrowStatus', () => {
    const files = walkJsFiles(SRC_DIR);
    const writePatterns = [
      /\.escrowStatus\s*=(?!=)/,
      /\$set\s*:\s*\{[^}]*escrowStatus/,
    ];
    const allowed = new Set([
      'services/escrowTransition.js',
      'models/order.model.js',
      'services/escrowStateMachine.js',
    ]);

    const offenders = [];
    for (const file of files) {
      const rel = norm(path.relative(SRC_DIR, file));
      if (allowed.has(rel)) continue;
      const content = fs.readFileSync(file, 'utf8');
      for (const pat of writePatterns) {
        if (pat.test(content)) {
          offenders.push({ rel, pattern: pat.toString() });
        }
      }
    }

    assert.deepEqual(
      offenders,
      [],
      `Found unauthorized escrowStatus writes: ${JSON.stringify(offenders)}`
    );
  });

  it('ensures only ledger.service.js creates JournalEntry and only ledger/reconciliation write balanceInPaise', () => {
    const files = walkJsFiles(SRC_DIR);
    const journalOffenders = [];
    const balanceOffenders = [];

    for (const file of files) {
      const rel = norm(path.relative(SRC_DIR, file));
      const content = fs.readFileSync(file, 'utf8');

      if (rel !== 'services/ledger.service.js' && /JournalEntry\.create/.test(content)) {
        journalOffenders.push(rel);
      }

      if (
        !['services/ledger.service.js', 'services/reconciliation.service.js', 'models/ledgerAccount.model.js'].includes(
          rel
        ) &&
        /balanceInPaise/.test(content) &&
        /\$set|\$inc|\.balanceInPaise\s*=/.test(content)
      ) {
        balanceOffenders.push(rel);
      }
    }

    assert.deepEqual(journalOffenders, [], `Unauthorized JournalEntry.create: ${journalOffenders}`);
    assert.deepEqual(balanceOffenders, [], `Unauthorized balanceInPaise writes: ${balanceOffenders}`);
  });
});
