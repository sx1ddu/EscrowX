import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import { app } from '../helpers/setup.js';
import { makeUser } from '../helpers/factories.js';
import { authed } from '../helpers/auth.js';
import { sha256Hex } from '../../src/utils/crypto.js';
import RefreshToken from '../../src/models/refreshToken.model.js';
import AuditLog from '../../src/models/auditLog.model.js';
import User from '../../src/models/user.model.js';

function extractRefreshCookie(setCookieHeaders = []) {
  const line = setCookieHeaders.find((c) => c.startsWith('refreshToken='));
  if (!line) return null;
  return line.split(';')[0];
}

describe('T4.1 & T4.2 Token Rotation, CSRF, Cookie Security & Ban Enforcement (TC-AUTH-12..17, TC-SEC-07, TC-CONC-10)', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    delete process.env.COOKIE_SAMESITE;
    await stopDb();
  });

  beforeEach(async () => {
    delete process.env.COOKIE_SAMESITE;
    await resetDb();
  });

  it('TC-AUTH-12/13/15/16 & TC-SEC-07: refresh stored as SHA-256, CSRF required, rotation + reuse revokes family, logout returns 204', async () => {
    const user = await makeUser({ role: 'buyer', password: 'Password123!' });

    // TC-SEC-07 SameSite=none -> Secure flag set
    process.env.COOKIE_SAMESITE = 'none';
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: 'Password123!' });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.body.data.accessToken);
    const setCookies = loginRes.headers['set-cookie'] || [];
    const rtLine = setCookies.find((c) => c.startsWith('refreshToken='));
    assert.ok(rtLine.includes('HttpOnly'));
    assert.ok(rtLine.includes('Secure'));
    assert.ok(rtLine.includes('SameSite=None'));
    assert.ok(rtLine.includes('Path=/api/auth'));

    const rawCookie1 = extractRefreshCookie(setCookies);
    const rawVal1 = rawCookie1.split('=')[1];
    // Raw token never stored plaintext in DB
    assert.equal(await RefreshToken.countDocuments({ tokenHash: rawVal1 }), 0);
    assert.equal(await RefreshToken.countDocuments({ tokenHash: sha256Hex(rawVal1) }), 1);

    // TC-AUTH-16 missing CSRF header rejected
    const noCsrfRes = await request(app)
      .post('/api/auth/refresh-token')
      .set('Cookie', rawCookie1);
    assert.equal(noCsrfRes.status, 403);

    // Normal rotation
    const r1 = await request(app)
      .post('/api/auth/refresh-token')
      .set('Cookie', rawCookie1)
      .set('X-EscrowX-CSRF', '1');
    assert.equal(r1.status, 200);
    const rawCookie2 = extractRefreshCookie(r1.headers['set-cookie'] || []);
    assert.notEqual(rawCookie2, rawCookie1);

    // Reuse outside grace window revokes whole family -> subsequent refresh fails with SESSION_REVOKED
    await RefreshToken.updateOne(
      { tokenHash: sha256Hex(rawVal1) },
      { $set: { rotatedAt: new Date(Date.now() - 30_000) } }
    );
    const reuseRes = await request(app)
      .post('/api/auth/refresh-token')
      .set('Cookie', rawCookie1)
      .set('X-EscrowX-CSRF', '1');
    assert.equal(reuseRes.status, 401);
    assert.equal(reuseRes.body.error.code, 'SESSION_REVOKED');
    assert.equal(await AuditLog.countDocuments({ action: 'REFRESH_TOKEN_REUSE' }), 1);

    const revokedFollowup = await request(app)
      .post('/api/auth/refresh-token')
      .set('Cookie', rawCookie2)
      .set('X-EscrowX-CSRF', '1');
    assert.equal(revokedFollowup.status, 401);

    // Fresh login & logout -> 204
    const login2 = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: 'Password123!' });
    const rawCookie3 = extractRefreshCookie(login2.headers['set-cookie'] || []);
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', rawCookie3)
      .set('X-EscrowX-CSRF', '1');
    assert.equal(logoutRes.status, 204);
  });

  it('TC-CONC-10: concurrent refresh calls only issue one successor; loser returns 409 CONCURRENT_REFRESH', async () => {
    const user = await makeUser({ role: 'buyer', password: 'Password123!' });
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: 'Password123!' });
    const cookie = extractRefreshCookie(loginRes.headers['set-cookie'] || []);

    const [a, b] = await Promise.all([
      request(app).post('/api/auth/refresh-token').set('Cookie', cookie).set('X-EscrowX-CSRF', '1'),
      request(app).post('/api/auth/refresh-token').set('Cookie', cookie).set('X-EscrowX-CSRF', '1'),
    ]);

    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [200, 409]);
  });

  it('TC-AUTH-17 & TC-ADM-02: banning user revokes sessions, bumps tokenVersion, and forbids self-ban or admin-ban', async () => {
    const admin1 = await makeUser({ role: 'admin' });
    const admin2 = await makeUser({ role: 'admin' });
    const seller = await makeUser({ role: 'seller', password: 'Password123!' });

    // Self-ban -> 422
    const selfBan = await authed(
      request(app)
        .patch(`/api/admin/users/${admin1._id}/ban`)
        .send({ banned: true, reason: 'Testing self-ban restriction' }),
      admin1
    );
    assert.equal(selfBan.status, 422);

    // Ban another admin -> 403
    const adminBan = await authed(
      request(app)
        .patch(`/api/admin/users/${admin2._id}/ban`)
        .send({ banned: true, reason: 'Testing admin peer ban restriction' }),
      admin1
    );
    assert.equal(adminBan.status, 403);

    // Login seller -> get access & refresh tokens -> ban -> both immediately invalid
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: seller.email, password: 'Password123!' });
    const access = loginRes.body.data.accessToken;
    const rtCookie = extractRefreshCookie(loginRes.headers['set-cookie'] || []);

    const banRes = await authed(
      request(app)
        .patch(`/api/admin/users/${seller._id}/ban`)
        .send({ banned: true, reason: 'Policy violation investigation' }),
      admin1
    );
    assert.equal(banRes.status, 200);
    assert.equal((await User.findById(seller._id)).isBanned, true);

    const meRes = await request(app).get('/api/users/me').set('Authorization', `Bearer ${access}`);
    assert.equal(meRes.status, 403);
    assert.equal(meRes.body.error.code, 'ACCOUNT_BANNED');

    const rtRes = await request(app)
      .post('/api/auth/refresh-token')
      .set('Cookie', rtCookie)
      .set('X-EscrowX-CSRF', '1');
    assert.equal(rtRes.status, 401);
  });
});
