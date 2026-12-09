import crypto from 'node:crypto';
import User from '../models/user.model.js';
import { AppError } from '../utils/errors.js';

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const OTP_MAX_SENDS_PER_HOUR = 5;
export const OTP_MAX_ATTEMPTS = 5;

export function requireOtpPepper() {
  const pepper = process.env.OTP_PEPPER;
  if (!pepper || pepper.length < 16) {
    throw new Error('OTP_PEPPER environment variable must be configured (min 16 chars)');
  }
  return pepper;
}

export function hashOtp(userId, purpose, code) {
  const pepper = requireOtpPepper();
  return crypto
    .createHmac('sha256', pepper)
    .update(`${String(userId)}:${purpose}:${String(code)}`)
    .digest('hex');
}

export function timingSafeEqualHex(aHex, bHex) {
  const a = Buffer.from(String(aHex || ''), 'utf8');
  const b = Buffer.from(String(bHex || ''), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function issueOtp({ userId, purpose, now = new Date(), enforceLimits = true }) {
  requireOtpPepper();
  const user = await User.findById(userId).select('+otp');
  if (!user) return { issued: false, reason: 'user_not_found' };

  const prev = user.otp;
  if (enforceLimits && prev?.lastSentAt) {
    if (now.getTime() - new Date(prev.lastSentAt).getTime() < OTP_RESEND_COOLDOWN_MS) {
      return { issued: false, reason: 'cooldown' };
    }
  }

  let sendWindowStart = now;
  let sendCount = 1;
  if (prev?.sendWindowStart) {
    const elapsed = now.getTime() - new Date(prev.sendWindowStart).getTime();
    if (elapsed < 60 * 60 * 1000) {
      if (enforceLimits && (prev.sendCount || 0) >= OTP_MAX_SENDS_PER_HOUR) {
        return { issued: false, reason: 'hourly_limit' };
      }
      sendWindowStart = prev.sendWindowStart;
      sendCount = (prev.sendCount || 0) + 1;
    }
  }

  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  const codeHash = hashOtp(user._id, purpose, code);
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS);

  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        otp: {
          codeHash,
          purpose,
          expiresAt,
          attempts: 0,
          lastSentAt: now,
          sendWindowStart,
          sendCount,
        },
      },
    }
  );

  return { issued: true, code, expiresAt };
}

export async function consumeOtp({ userId, purpose, code, now = new Date() }) {
  requireOtpPepper();
  const user = await User.findById(userId).select('+otp');
  if (!user?.otp?.codeHash) {
    throw new AppError(400, 'OTP_INVALID', 'Invalid OTP.');
  }

  if (user.otp.purpose !== purpose) {
    throw new AppError(400, 'OTP_INVALID', 'Invalid OTP.');
  }

  if (new Date(user.otp.expiresAt) <= now) {
    throw new AppError(400, 'OTP_EXPIRED', 'OTP expired. Request a new one.');
  }

  const expectedHash = hashOtp(user._id, purpose, code);
  const matches = timingSafeEqualHex(expectedHash, user.otp.codeHash);

  if (!matches) {
    const updated = await User.findOneAndUpdate(
      { _id: user._id, 'otp.codeHash': user.otp.codeHash },
      { $inc: { 'otp.attempts': 1 } },
      { returnDocument: 'after' }
    ).select('+otp');

    const attempts = updated?.otp?.attempts ?? user.otp.attempts + 1;
    if (attempts >= OTP_MAX_ATTEMPTS) {
      await User.updateOne({ _id: user._id }, { $unset: { otp: 1 } });
      throw new AppError(
        429,
        'OTP_LOCKED',
        'Too many invalid OTP attempts. Please request a new code.'
      );
    }
    throw new AppError(400, 'OTP_INVALID', 'Invalid OTP.');
  }

  const consumed = await User.findOneAndUpdate(
    { _id: user._id, 'otp.codeHash': user.otp.codeHash, 'otp.purpose': purpose },
    { $unset: { otp: 1 } },
    { returnDocument: 'after' }
  );

  if (!consumed) {
    throw new AppError(400, 'OTP_INVALID', 'Invalid OTP.');
  }

  return { ok: true };
}
