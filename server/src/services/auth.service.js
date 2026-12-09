import User from '../models/user.model.js';
import Order from '../models/order.model.js';
import { Errors, AppError } from '../utils/errors.js';
import { sendEmail } from '../utils/email.js';
import { issueOtp, consumeOtp } from './otp.service.js';
import * as tokenService from './token.service.js';
import { writeAudit } from './audit.service.js';
import { enqueueOutbox } from './outbox.service.js';
import { runInTransaction } from '../db/transaction.js';
import { disconnectUser } from '../sockets/index.js';
import { assertObjectId } from '../utils/ids.js';
import bcrypt from 'bcryptjs';
import logger from '../utils/logger.js';

// A real bcrypt hash (same cost 12 as user passwords) compared against when the
// email is unknown, so a login for a missing account takes as long as one with
// a wrong password. Computed lazily on first use to keep startup fast.
let dummyHashPromise = null;
function getDummyHash() {
  if (!dummyHashPromise) dummyHashPromise = bcrypt.hash('escrowx-timing-equaliser', 12);
  return dummyHashPromise;
}

export async function register({ name, email, password, role, now = new Date() }) {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw Errors.conflict('EMAIL_ALREADY_REGISTERED', 'Email already registered.');
  }

  const user = await User.create({
    name,
    email: normalizedEmail,
    password,
    role: role === 'seller' ? 'seller' : 'buyer',
  });

  const issued = await issueOtp({
    userId: user._id,
    purpose: 'verify_email',
    now,
    enforceLimits: false,
  });

  if (issued.issued) {
    await sendEmail({ to: user.email, template: 'otp', data: issued.code });
  }

  return { userId: user._id };
}

export async function verifyEmail({ userId, otp, ip = '', userAgent = '', now = new Date() }) {
  const user = await User.findById(userId);
  if (!user) {
    throw Errors.notFound('User');
  }

  await consumeOtp({ userId: user._id, purpose: 'verify_email', code: otp, now });
  if (user.isBanned) {
    throw new AppError(403, 'ACCOUNT_BANNED', 'Account banned.');
  }

  user.isVerified = true;
  await user.save();

  const accessToken = tokenService.issueAccessToken(user);
  const { rawToken: refreshToken } = await tokenService.issueRefreshToken({
    userId: user._id,
    ip,
    userAgent,
    now,
  });

  return {
    accessToken,
    refreshToken,
    user: user.toPublicJSON(),
  };
}

export async function resendOtp({ email, purpose, now = new Date() }) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    return { sent: true };
  }
  if (purpose === 'verify_email' && user.isVerified) {
    return { sent: true };
  }

  const issued = await issueOtp({
    userId: user._id,
    purpose,
    now,
    enforceLimits: true,
  });

  if (issued.issued) {
    await sendEmail({ to: user.email, template: 'otp', data: issued.code });
  }

  return { sent: true };
}

export async function login({ email, password, ip = '', userAgent = '', now = new Date() }) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select('+password');
  if (!user) {
    await bcrypt.compare(password, await getDummyHash());
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password.');
  }
  if (!(await user.comparePassword(password))) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid email or password.');
  }
  if (!user.isVerified) {
    throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email first.');
  }
  if (user.isBanned) {
    throw new AppError(403, 'ACCOUNT_BANNED', 'Account banned.');
  }

  const accessToken = tokenService.issueAccessToken(user);
  const { rawToken: refreshToken } = await tokenService.issueRefreshToken({
    userId: user._id,
    ip,
    userAgent,
    now,
  });

  return {
    accessToken,
    refreshToken,
    user: user.toPublicJSON(),
  };
}

export async function requestPasswordReset({ email, now = new Date() }) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail });

  if (!user) {
    return { sent: true };
  }

  const issued = await issueOtp({
    userId: user._id,
    purpose: 'reset_password',
    now,
    enforceLimits: true,
  });

  if (issued.issued) {
    await sendEmail({ to: user.email, template: 'otp', data: issued.code });
  }

  return { sent: true };
}

export async function resetPassword({ email, otp, newPassword, now = new Date() }) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail });
  if (!user) {
    throw new AppError(400, 'OTP_INVALID', 'Invalid OTP.');
  }

  await consumeOtp({ userId: user._id, purpose: 'reset_password', code: otp, now });

  await runInTransaction(async (session) => {
    user.password = newPassword;
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    await user.save({ session });
    await tokenService.revokeAllSessions(user._id, session);
    await writeAudit(
      {
        action: 'PASSWORD_RESET',
        actor: { kind: 'user', userId: user._id.toString(), role: user.role },
        target: { type: 'user', id: user._id.toString() },
        after: { reason: 'OTP password reset' },
      },
      session
    );
  });

  disconnectUser(user._id.toString());
  logger.info('Password reset completed', {
    action: 'PASSWORD_RESET',
    userId: user._id.toString(),
  });

  return { reset: true };
}

/**
 * Safely links or creates an OAuth user, requiring a provider-verified email (EX-025).
 */
export async function linkOrCreateOAuthUser({ provider, providerId, emails = [], name, avatar }) {
  if (!['google', 'github'].includes(provider) || !providerId) {
    throw Errors.forbidden('Unsupported OAuth provider payload.');
  }
  const providerField = provider === 'google' ? 'googleId' : 'githubId';

  let user = await User.findOne({ [providerField]: providerId });
  if (user) {
    if (user.isBanned) {
      throw new AppError(403, 'ACCOUNT_BANNED', 'Your account has been banned.');
    }
    return user;
  }

  const verifiedEntry = emails.find((e) => e && e.verified && e.value);
  if (!verifiedEntry) {
    throw new AppError(
      403,
      'UNVERIFIED_OAUTH_EMAIL',
      'A verified email address from the identity provider is required.'
    );
  }

  const normalizedEmail = String(verifiedEntry.value).trim().toLowerCase();
  user = await User.findOne({ email: normalizedEmail });

  if (user) {
    if (user.isBanned) {
      throw new AppError(403, 'ACCOUNT_BANNED', 'Your account has been banned.');
    }
    user[providerField] = providerId;
    user.isVerified = true;
    if (!user.avatar && avatar) {
      user.avatar = avatar;
    }
    await user.save();
    return user;
  }

  user = await User.create({
    [providerField]: providerId,
    name: String(name || normalizedEmail.split('@')[0]).slice(0, 60),
    email: normalizedEmail,
    avatar,
    isVerified: true,
    role: 'buyer',
  });
  return user;
}

/**
 * Bans or unbans a user, revoking all sessions and disconnecting sockets cleanly.
 */
export async function banUser({ targetUserId, adminId, banned, reason }) {
  assertObjectId(targetUserId, 'targetUserId');
  assertObjectId(adminId, 'adminId');

  if (String(targetUserId) === String(adminId)) {
    throw Errors.unprocessable('SELF_BAN_FORBIDDEN', 'Administrators cannot ban themselves.');
  }

  const updated = await runInTransaction(async (session) => {
    const target = await User.findById(targetUserId).session(session);
    if (!target) throw Errors.notFound('User');
    if (target.role === 'admin') {
      throw Errors.forbidden('Cannot ban another administrator.');
    }

    const beforeBanned = Boolean(target.isBanned);
    target.isBanned = Boolean(banned);
    target.banReason = banned ? String(reason || '').slice(0, 300) : undefined;
    if (banned) {
      target.tokenVersion = (target.tokenVersion ?? 0) + 1;
    }
    await target.save({ session });

    if (banned) {
      await tokenService.revokeAllSessions(target._id, session);
      const openOrders = await Order.find({
        seller: target._id,
        escrowStatus: { $in: ['funded', 'delivered', 'disputed'] },
      })
        .select('_id escrowStatus')
        .lean()
        .session(session);

      if (openOrders.length > 0) {
        await enqueueOutbox(
          [
            {
              type: 'ADMIN_ALERT',
              payload: {
                kind: 'BANNED_SELLER_OPEN_ORDERS',
                refs: {
                  userId: String(target._id),
                  orderIds: openOrders.map((o) => String(o._id)),
                },
                message: `Banned seller ${target._id} has ${openOrders.length} active escrow orders for review.`,
              },
              dedupeKey: `banned_seller_orders:${target._id}:${Date.now()}`,
            },
          ],
          session
        );
      }

      await enqueueOutbox(
        [
          {
            type: 'NOTIFY',
            payload: {
              userIds: [String(target._id)],
              event: 'SESSION_REVOKED',
              data: { reason: target.banReason || 'Account banned' },
            },
            dedupeKey: `notify:session_revoked:${target._id}:${target.tokenVersion}`,
          },
        ],
        session
      );
    }

    await writeAudit(
      {
        action: banned ? 'USER_BANNED' : 'USER_UNBANNED',
        actor: { kind: 'user', userId: String(adminId), role: 'admin' },
        target: { type: 'user', id: String(target._id) },
        before: { isBanned: beforeBanned },
        after: { isBanned: target.isBanned, banReason: target.banReason },
      },
      session
    );

    return target;
  });

  if (banned) {
    disconnectUser(String(updated._id));
  }

  return updated.toPublicJSON();
}
