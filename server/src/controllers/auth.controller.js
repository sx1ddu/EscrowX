import { successResponse, errorResponse } from '../utils/apiResponse.js';
import * as authService from '../services/auth.service.js';
import * as tokenService from '../services/token.service.js';

const GENERIC_OTP_MESSAGE = 'If an account exists, a verification code has been sent.';

function getRefreshCookieOptions() {
  const sameSite = process.env.COOKIE_SAMESITE || 'lax';
  const secure = sameSite === 'none' || process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/api/auth',
    maxAge: Number(process.env.JWT_REFRESH_TTL_DAYS || 7) * 24 * 60 * 60 * 1000,
  };
}

export const register = async (req, res) => {
  const { userId } = await authService.register(req.valid.body);
  return successResponse(res, 201, 'Registration successful. Check your email for OTP.', {
    userId,
  });
};

export const verifyOTP = async (req, res) => {
  const { accessToken, refreshToken, user } = await authService.verifyEmail({
    ...req.valid.body,
    ip: req.ip,
    userAgent: req.get('user-agent') || '',
  });
  res.cookie('refreshToken', refreshToken, getRefreshCookieOptions());
  return successResponse(res, 200, 'Email verified successfully.', {
    accessToken,
    user,
  });
};

export const resendOTP = async (req, res) => {
  await authService.resendOtp(req.valid.body);
  return successResponse(res, 200, GENERIC_OTP_MESSAGE, {});
};

export const login = async (req, res) => {
  const { accessToken, refreshToken, user } = await authService.login({
    ...req.valid.body,
    ip: req.ip,
    userAgent: req.get('user-agent') || '',
  });
  res.cookie('refreshToken', refreshToken, getRefreshCookieOptions());
  return successResponse(res, 200, 'Login successful.', {
    accessToken,
    user,
  });
};

export const refreshToken = async (req, res) => {
  const token = req.cookies?.refreshToken;
  if (!token) {
    return errorResponse(res, 401, 'No refresh token.', 'UNAUTHORIZED');
  }

  const rotated = await tokenService.rotateRefreshToken({
    rawToken: token,
    ip: req.ip,
    userAgent: req.get('user-agent') || '',
  });

  res.cookie('refreshToken', rotated.rawToken, getRefreshCookieOptions());
  return successResponse(res, 200, 'Token refreshed.', {
    accessToken: rotated.accessToken,
    user: rotated.user,
  });
};

export const logout = async (req, res) => {
  const token = req.cookies?.refreshToken;
  if (token) {
    await tokenService.revokeByRawToken(token);
  }
  const opts = getRefreshCookieOptions();
  res.clearCookie('refreshToken', {
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    path: opts.path,
  });
  return res.status(204).end();
};

export const forgotPassword = async (req, res) => {
  await authService.requestPasswordReset(req.valid.body);
  return successResponse(res, 200, GENERIC_OTP_MESSAGE, {});
};

export const resetPassword = async (req, res) => {
  await authService.resetPassword(req.valid.body);
  return successResponse(res, 200, 'Password reset successful. Please login.');
};

export const oauthCallback = async (req, res) => {
  const user = req.user;
  const { rawToken } = await tokenService.issueRefreshToken({
    userId: user._id,
    ip: req.ip,
    userAgent: req.get('user-agent') || '',
  });
  res.cookie('refreshToken', rawToken, getRefreshCookieOptions());
  const redirectTarget = `${(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '')}/auth/callback`;
  return res.redirect(redirectTarget);
};
