import { verifyAccessToken } from '../utils/jwt.js';
import User from '../models/user.model.js';
import { errorResponse } from '../utils/apiResponse.js';

export const protect = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.split(' ')[1]
      : req.cookies?.accessToken;

    if (!token) return errorResponse(res, 401, 'Access denied. No token provided.', 'UNAUTHORIZED');

    const decoded = verifyAccessToken(token);
    const user = await User.findById(decoded.id).select('-password -refreshTokens -otp');
    if (!user) return errorResponse(res, 401, 'User not found.', 'UNAUTHORIZED');
    if (user.isBanned) return errorResponse(res, 403, 'Your account has been banned.', 'ACCOUNT_BANNED');
    if (decoded.tv !== undefined && (user.tokenVersion ?? 0) !== decoded.tv) {
      return errorResponse(res, 401, 'Session revoked. Please log in again.', 'SESSION_REVOKED');
    }

    req.user = user;
    return next();
  } catch (err) {
    if (err?.name === 'TokenExpiredError') {
      return errorResponse(res, 401, 'Access token expired.', 'TOKEN_EXPIRED');
    }
    return errorResponse(res, 401, 'Invalid or expired token.', 'UNAUTHORIZED');
  }
};

export const authorize = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return errorResponse(res, 403, `Role '${req.user.role}' is not authorized.`, 'FORBIDDEN');
  }
  return next();
};

export const optionalAuth = async (req, _res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (token) {
      const decoded = verifyAccessToken(token);
      const user = await User.findById(decoded.id).select('-password -refreshTokens -otp');
      if (
        user &&
        !user.isBanned &&
        (decoded.tv === undefined || (user.tokenVersion ?? 0) === decoded.tv)
      ) {
        req.user = user;
      }
    }
  } catch {
    // Unauthenticated visitor
  }
  next();
};
