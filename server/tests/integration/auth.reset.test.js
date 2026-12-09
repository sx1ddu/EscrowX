import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { resetRateLimiters } from '../../src/middlewares/rateLimiter.js';
import { app } from '../helpers/setup.js';
import { makeUser } from '../helpers/factories.js';
import { setEmailSender } from '../../src/utils/email.js';
import { issueOtp } from '../../src/services/otp.service.js';
import * as tokenService from '../../src/services/token.service.js';
import RefreshToken from '../../src/models/refreshToken.model.js';
import User from '../../src/models/user.model.js';

describe('T1.2 Password Reset Hardening (TC-AUTH-05..11)', () => {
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

  it('TC-AUTH-05 & TC-AUTH-06: rejects missing, null, empty, malformed, and object otp with 400 and leaves password unchanged', async () => {
    const user = await makeUser({ email: 'victim@example.com', password: 'OldPassword123!' });
    const badPayloads = [
      { email: user.email, newPassword: 'NewPassword123!' },
      { email: user.email, otp: null, newPassword: 'NewPassword123!' },
      { email: user.email, otp: '', newPassword: 'NewPassword123!' },
      { email: user.email, otp: '12345', newPassword: 'NewPassword123!' },
      { email: user.email, otp: {}, newPassword: 'NewPassword123!' },
    ];

    for (const body of badPayloads) {
      const res = await request(app).post('/api/auth/reset-password').send(body);
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    }

    const reloaded = await User.findById(user._id).select('+password');
    assert.equal(await reloaded.comparePassword('OldPassword123!'), true);
    assert.equal(await reloaded.comparePassword('NewPassword123!'), false);
  });

  it('TC-AUTH-07: locks and deletes OTP after 5 wrong attempts (400 x4, 429 OTP_LOCKED, then 400 OTP_INVALID)', async () => {
    const user = await makeUser({ email: 'lock@example.com', password: 'OldPassword123!' });
    const { code } = await issueOtp({ userId: user._id, purpose: 'reset_password' });
    const wrongCode = code === '000000' ? '111111' : '000000';

    for (let i = 0; i < 4; i++) {
      const r = await request(app)
        .post('/api/auth/reset-password')
        .send({ email: user.email, otp: wrongCode, newPassword: 'NewPassword123!' });
      assert.equal(r.status, 400);
      assert.equal(r.body.error.code, 'OTP_INVALID');
    }

    const r5 = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: user.email, otp: wrongCode, newPassword: 'NewPassword123!' });
    assert.equal(r5.status, 429);
    assert.equal(r5.body.error.code, 'OTP_LOCKED');

    // Correct code now fails because OTP was deleted
    const r6 = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: user.email, otp: code, newPassword: 'NewPassword123!' });
    assert.equal(r6.status, 400);
    assert.equal(r6.body.error.code, 'OTP_INVALID');
  });

  it('TC-AUTH-08: rejects expired OTP with 400 OTP_EXPIRED', async () => {
    const user = await makeUser({ email: 'expired@example.com', password: 'OldPassword123!' });
    const past = new Date(Date.now() - 20 * 60 * 1000);
    const { code } = await issueOtp({ userId: user._id, purpose: 'reset_password', now: past });

    const res = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: user.email, otp: code, newPassword: 'NewPassword123!' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'OTP_EXPIRED');
  });

  it('TC-AUTH-10: verify_email OTP cannot reset a password', async () => {
    const user = await makeUser({ email: 'purpose@example.com', password: 'OldPassword123!' });
    const { code } = await issueOtp({ userId: user._id, purpose: 'verify_email' });

    const res = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: user.email, otp: code, newPassword: 'NewPassword123!' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'OTP_INVALID');
  });

  it('TC-AUTH-09: valid reset updates password, increments tokenVersion, and revokes refreshTokens', async () => {
    resetRateLimiters();
    const user = await makeUser({
      email: 'ok@example.com',
      password: 'OldPassword123!',
    });
    await tokenService.issueRefreshToken({ userId: user._id });
    await request(app).post('/api/auth/forgot-password').send({ email: user.email });
    assert.equal(sentEmails.length, 1);
    const otp = sentEmails[0].data;

    // Verify stored OTP is hashed (not equal to plaintext code)
    const withOtp = await User.findById(user._id).select('+otp');
    assert.notEqual(withOtp.otp.codeHash, otp);
    assert.equal(withOtp.otp.purpose, 'reset_password');

    const res = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: user.email, otp, newPassword: 'BrandNewPassword1!' });
    assert.equal(res.status, 200);

    const updated = await User.findById(user._id).select('+password +otp');
    assert.equal(await updated.comparePassword('BrandNewPassword1!'), true);
    assert.equal(updated.tokenVersion, 1);
    assert.equal(await RefreshToken.countDocuments({ user: user._id, status: 'active' }), 0);
    assert.equal(await RefreshToken.countDocuments({ user: user._id, status: 'revoked' }), 1);
    assert.equal(updated.otp, undefined);
  });

  it('TC-AUTH-11: forgot-password returns identical generic 200 for known and unknown emails', async () => {
    await makeUser({ email: 'known@example.com' });
    const rKnown = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'known@example.com' });
    const rUnknown = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'nobody@example.com' });

    assert.equal(rKnown.status, 200);
    assert.equal(rUnknown.status, 200);
    assert.equal(rKnown.body.message, rUnknown.body.message);
    assert.deepEqual(rKnown.body.data, rUnknown.body.data);
    assert.equal(sentEmails.length, 1);
  });
});
