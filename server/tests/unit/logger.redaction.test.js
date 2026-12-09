import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { redact } from '../../src/utils/logger.js';

describe('TC-LOG-01 Structured Logger Redaction', () => {
  it('redacts every sensitive key and hashes emails recursively', () => {
    const input = {
      password: 'secret',
      newPassword: 'secret2',
      otp: '123456',
      code: '123456',
      codeHash: 'abc',
      accessToken: 'jwt',
      refreshToken: 'rt',
      authorization: 'Bearer xyz',
      cookie: 'rt=abc',
      accountNumber: '123456789012',
      accountNumberEnc: { iv: 'a', tag: 'b', ct: 'c' },
      ifsc: 'HDFC0001234',
      holderName: 'Alice',
      razorpay_signature: 'sig',
      'x-razorpay-signature': 'sig2',
      keySecret: 'rzp_sec',
      secret: 'top_secret',
      email: 'alice@example.com',
      safe: 'ok',
    };

    const out = redact(input);
    for (const k of Object.keys(input)) {
      if (k === 'safe' || k === 'email') continue;
      assert.equal(out[k], '[REDACTED]', `Expected ${k} to be redacted`);
    }
    assert.equal(out.email, undefined);
    assert.ok(out.emailHash);
    assert.equal(out.safe, 'ok');
  });
});

describe('QA-37 Logger actually delivers records to transports', () => {
  it('writes redacted records (the redaction step must keep winston level/message symbols)', async () => {
    const { Writable } = await import('node:stream');
    const winston = (await import('winston')).default;
    const { default: logger } = await import('../../src/utils/logger.js');
    const lines = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        lines.push(String(chunk));
        cb();
      },
    });
    const transport = new winston.transports.Stream({ stream: sink });
    logger.add(transport);
    try {
      logger.error('delivery check', { password: 'hunter2' });
      await new Promise((r) => setImmediate(r));
    } finally {
      logger.remove(transport);
    }
    assert.equal(lines.length, 1, 'the record reached the transport');
    assert.match(lines[0], /delivery check/);
    assert.doesNotMatch(lines[0], /hunter2/);
  });
});
