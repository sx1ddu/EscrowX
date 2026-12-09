import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import '../helpers/factories.js';
import { setEmailSender } from '../../src/utils/email.js';
import { requireOtpPepper } from '../../src/services/otp.service.js';
import User from '../../src/models/user.model.js';

describe('T1.2 OTP Resend & Storage Security (TC-AUTH-18)', () => {
  const sentEmails = [];

  before(async () => {
    await startDb();
    setEmailSender(async (mail) => {
      sentEmails.push(mail);
    });
  });

  after(async () => {
    setEmailSender(null);
    await stopDb();
  });

  beforeEach(async () => {
    sentEmails.length = 0;
    await resetDb();
  });

  it('TC-AUTH-18: resend-otp enforces 60s cooldown and returns generic 200 without enumeration', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'Password123!',
    });
    assert.equal(reg.status, 201);
    assert.equal(sentEmails.length, 1);

    // Immediate resend (< 60s) should NOT send a new OTP, still 200 generic
    const res1 = await request(app)
      .post('/api/auth/resend-otp')
      .send({ email: 'alice@example.com', purpose: 'verify_email' });
    const resUnknown = await request(app)
      .post('/api/auth/resend-otp')
      .send({ email: 'unknown@example.com', purpose: 'verify_email' });

    assert.equal(res1.status, 200);
    assert.equal(resUnknown.status, 200);
    assert.equal(res1.body.message, resUnknown.body.message);
    assert.equal(sentEmails.length, 1);

    // Backdate lastSentAt > 60s and resend again -> new OTP sent
    await User.updateOne(
      { email: 'alice@example.com' },
      { $set: { 'otp.lastSentAt': new Date(Date.now() - 65_000) } }
    );
    const res2 = await request(app)
      .post('/api/auth/resend-otp')
      .send({ email: 'alice@example.com', purpose: 'verify_email' });
    assert.equal(res2.status, 200);
    assert.equal(sentEmails.length, 2);

    // Verify using the newly sent OTP
    const ver = await request(app)
      .post('/api/auth/verify-otp')
      .send({ userId: reg.body.data.userId, otp: sentEmails[1].data });
    assert.equal(ver.status, 200);
    assert.ok(ver.body.data.accessToken);
  });

  it('requires OTP_PEPPER to be configured', () => {
    const prev = process.env.OTP_PEPPER;
    try {
      delete process.env.OTP_PEPPER;
      assert.throws(() => requireOtpPepper(), /OTP_PEPPER/);
    } finally {
      process.env.OTP_PEPPER = prev;
    }
  });
});
