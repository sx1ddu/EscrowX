import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVICES_DIR = path.resolve(__dirname, '../../src/services');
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

describe('Phase 2 Architecture Invariants (AC-T2.1-4 & AC-T2.3-4)', () => {
  it('AC-T2.3-4: no domain service calls notifyUser or sendEmail directly except notification/auth', () => {
    const files = walkJsFiles(SERVICES_DIR);
    const allowed = new Set(['notification.service.js', 'auth.service.js']);
    const offenders = [];

    for (const file of files) {
      const name = path.basename(file);
      if (allowed.has(name)) continue;
      const content = fs.readFileSync(file, 'utf8');
      if (/\bnotifyUser\s*\(|\bsendEmail\s*\(/.test(content)) {
        offenders.push(name);
      }
    }

    assert.deepEqual(offenders, [], `Direct notifyUser/sendEmail calls in services: ${offenders}`);
  });

  it('AC-T2.1-4: no * 100 or / 100 on money outside utils/money.js', () => {
    const files = walkJsFiles(SRC_DIR);
    const offenders = [];
    for (const file of files) {
      const rel = path.relative(SRC_DIR, file).replace(/\\/g, '/');
      if (rel === 'utils/money.js') continue;
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/amount|price|fee|balance|paise|rupee/i.test(line) && /(\*\s*100\b|\/\s*100\b)/.test(line)) {
          offenders.push(`${rel}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    assert.deepEqual(offenders, [], `Ad-hoc *100 or /100 money math outside utils/money.js:\n${offenders.join('\n')}`);
  });
});
