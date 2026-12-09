import crypto from 'node:crypto';
import RefreshToken from '../models/refreshToken.model.js';
import User from '../models/user.model.js';
import { generateAccessToken } from '../utils/jwt.js';
import { sha256Hex, randomToken } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import { writeAudit } from './audit.service.js';
import { runInTransaction } from '../db/transaction.js';

const REFRESH_TTL_DAYS = Number(process.env.JWT_REFRESH_TTL_DAYS || 7);
const CONCURRENT_GRACE_MS = 10_000;

export function issueAccessToken(user) {
  return generateAccessToken({
    id: user._id.toString(),
    role: user.role,
    tv: user.tokenVersion ?? 0,
  });
}

export async function issueRefreshToken({
  userId,
  familyId = crypto.randomUUID(),
  ip = '',
  userAgent = '',
  now = new Date(),
  session,
}) {
  const rawToken = randomToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(now.getTime() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);

  const doc = {
    user: userId,
    tokenHash,
    familyId,
    status: 'active',
    expiresAt,
    createdByIp: String(ip || '').slice(0, 200),
    userAgent: String(userAgent || '').slice(0, 200),
  };

  if (session) {
    await RefreshToken.create([doc], { session });
  } else {
    await RefreshToken.create(doc);
  }

  return { rawToken, familyId, expiresAt };
}

export async function revokeFamily(familyId, session) {
  const opts = session ? { session } : {};
  await RefreshToken.updateMany(
    { familyId, status: { $ne: 'revoked' } },
    { $set: { status: 'revoked' } },
    opts
  );
}

export async function revokeAllSessions(userId, session) {
  const opts = session ? { session } : {};
  await RefreshToken.updateMany(
    { user: userId, status: { $ne: 'revoked' } },
    { $set: { status: 'revoked' } },
    opts
  );
}

export async function rotateRefreshToken({ rawToken, ip = '', userAgent = '', now = new Date() }) {
  if (!rawToken) {
    throw new AppError(401, 'UNAUTHORIZED', 'No refresh token.');
  }

  const tokenHash = sha256Hex(rawToken);
  const existing = await RefreshToken.findOne({ tokenHash }).lean();

  if (!existing) {
    throw new AppError(401, 'SESSION_REVOKED', 'Session revoked. Please log in again.');
  }

  if (existing.status === 'rotated' || existing.status === 'revoked') {
    if (
      existing.status === 'rotated' &&
      existing.rotatedAt &&
      now.getTime() - new Date(existing.rotatedAt).getTime() <= CONCURRENT_GRACE_MS
    ) {
      throw new AppError(409, 'CONCURRENT_REFRESH', 'Refresh already in progress.');
    }

    await runInTransaction(async (session) => {
      await revokeFamily(existing.familyId, session);
      await writeAudit(
        {
          action: 'REFRESH_TOKEN_REUSE',
          actor: { kind: 'user', userId: existing.user.toString(), role: 'user' },
          target: { type: 'user', id: existing.user.toString() },
          after: { status: 'revoked' },
          ip,
        },
        session
      );
    });

    throw new AppError(401, 'SESSION_REVOKED', 'Refresh token reuse detected. Please log in again.');
  }

  if (new Date(existing.expiresAt) <= now) {
    throw new AppError(401, 'UNAUTHORIZED', 'Refresh token expired.');
  }

  const user = await User.findById(existing.user);
  if (!user || user.isBanned) {
    await revokeFamily(existing.familyId);
    throw new AppError(401, 'SESSION_REVOKED', 'Session invalid.');
  }

  const nextRaw = randomToken(32);
  const nextHash = sha256Hex(nextRaw);
  const expiresAt = new Date(now.getTime() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);

  const rotated = await RefreshToken.findOneAndUpdate(
    { _id: existing._id, status: 'active' },
    { $set: { status: 'rotated', replacedBy: nextHash, rotatedAt: now } },
    { returnDocument: 'after' }
  );

  if (!rotated) {
    throw new AppError(409, 'CONCURRENT_REFRESH', 'Refresh already in progress.');
  }

  await RefreshToken.create({
    user: user._id,
    tokenHash: nextHash,
    familyId: existing.familyId,
    status: 'active',
    expiresAt,
    createdByIp: String(ip || '').slice(0, 200),
    userAgent: String(userAgent || '').slice(0, 200),
  });

  const accessToken = issueAccessToken(user);
  return { accessToken, rawToken: nextRaw, user: user.toPublicJSON() };
}

export async function revokeByRawToken(rawToken) {
  if (!rawToken) return;
  const tokenHash = sha256Hex(rawToken);
  const doc = await RefreshToken.findOne({ tokenHash }).lean();
  if (doc) {
    await revokeFamily(doc.familyId);
  }
}
