import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startDb, resetDb, stopDb } from '../helpers/db.js';
import '../helpers/setup.js';
import { makeUser } from '../helpers/factories.js';
import * as AuthService from '../../src/services/auth.service.js';
import User from '../../src/models/user.model.js';

describe('T4.2 OAuth Safe Account Linking (TC-AUTH-14, EX-025)', () => {
  before(async () => {
    await startDb();
  });

  after(async () => {
    await stopDb();
  });

  beforeEach(async () => {
    await resetDb();
  });

  it('TC-AUTH-14: links existing user only with verified provider email, rejects unverified email with 403, preserves role', async () => {
    const existing = await makeUser({ role: 'seller', email: 'seller.oauth@example.com' });

    // Unverified email rejected with 403 UNVERIFIED_OAUTH_EMAIL
    await assert.rejects(
      () =>
        AuthService.linkOrCreateOAuthUser({
          provider: 'github',
          providerId: 'gh_123',
          emails: [{ value: 'seller.oauth@example.com', verified: false }],
          name: 'Attacker',
        }),
      (err) => err.status === 403 && err.code === 'UNVERIFIED_OAUTH_EMAIL'
    );
    assert.equal((await User.findById(existing._id)).githubId, undefined);

    // Verified email links safely without overwriting existing role
    const linked = await AuthService.linkOrCreateOAuthUser({
      provider: 'github',
      providerId: 'gh_123',
      emails: [{ value: 'seller.oauth@example.com', verified: true }],
      name: 'Verified Seller',
    });
    assert.equal(String(linked._id), String(existing._id));
    assert.equal(linked.githubId, 'gh_123');
    assert.equal(linked.role, 'seller');

    // New user created with default buyer role when email unknown
    const created = await AuthService.linkOrCreateOAuthUser({
      provider: 'google',
      providerId: 'goo_456',
      emails: [{ value: 'new.oauth@example.com', verified: true }],
      name: 'New OAuth Buyer',
    });
    assert.equal(created.role, 'buyer');
    assert.equal(created.googleId, 'goo_456');
    assert.equal(created.isVerified, true);
  });
});
