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
