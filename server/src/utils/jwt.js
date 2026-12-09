import jwt from 'jsonwebtoken';
import crypto from 'crypto';

export const generateAccessToken = (userIdOrPayload, role) => {
  const payload =
    typeof userIdOrPayload === 'object' && userIdOrPayload !== null
      ? {
          id: userIdOrPayload.id || userIdOrPayload.sub,
          role: userIdOrPayload.role,
          tv: userIdOrPayload.tv ?? 0,
        }
      : { id: userIdOrPayload, role, tv: 0 };

  return jwt.sign(payload, process.env.JWT_ACCESS_SECRET, {
    expiresIn: process.env.JWT_ACCESS_EXPIRES || '15m',
    issuer: 'escrowx-api',
    audience: 'escrowx-web',
    algorithm: 'HS256',
  });
};

export const verifyAccessToken = (token) =>
  jwt.verify(token, process.env.JWT_ACCESS_SECRET, {
    algorithms: ['HS256'],
    issuer: 'escrowx-api',
    audience: 'escrowx-web',
  });

export const generateOTP = () => {
  const otp = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  return { otp, expiresAt };
};

