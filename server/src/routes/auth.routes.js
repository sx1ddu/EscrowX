import express from 'express';
import passport, { isOAuthProviderConfigured } from '../config/passport.js';
import {
  register,
  verifyOTP,
  resendOTP,
  login,
  refreshToken,
  logout,
  forgotPassword,
  resetPassword,
  oauthCallback,
} from '../controllers/auth.controller.js';
import { authRateLimiter } from '../middlewares/rateLimiter.js';
import { validate } from '../middlewares/validate.js';
import { requireCsrf } from '../middlewares/csrf.js';
import { Errors } from '../utils/errors.js';
import {
  registerBody,
  verifyOtpBody,
  resendOtpBody,
  loginBody,
  forgotBody,
  resetPasswordBody,
} from '../validators/auth.schemas.js';

const router = express.Router();

function clientCallbackUrl() {
  const base = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  return `${base}/auth/callback`;
}

/** Starts the provider redirect, or answers 503 when the provider has no credentials. */
function oauthStart(provider, scope) {
  return (req, res, next) => {
    if (!isOAuthProviderConfigured(provider)) {
      return next(
        Errors.unavailable('OAUTH_NOT_CONFIGURED', `${provider} sign-in is not configured on this server.`)
      );
    }
    return passport.authenticate(provider, { scope, session: false })(req, res, next);
  };
}

/**
 * Completes the provider callback. Failures (unverified email, banned account,
 * provider error) redirect the browser back to the SPA with an error code
 * instead of showing a raw JSON error page.
 */
function oauthFinish(provider) {
  return (req, res, next) => {
    if (!isOAuthProviderConfigured(provider)) {
      return res.redirect(`${clientCallbackUrl()}?error=OAUTH_NOT_CONFIGURED`);
    }
    return passport.authenticate(provider, { session: false }, (err, user) => {
      if (err || !user) {
        const code = err?.code && /^[A-Z_]+$/.test(err.code) ? err.code : 'OAUTH_FAILED';
        return res.redirect(`${clientCallbackUrl()}?error=${encodeURIComponent(code)}`);
      }
      req.user = user;
      return next();
    })(req, res, next);
  };
}

router.post('/register', authRateLimiter, validate({ body: registerBody }), register);
router.post('/verify-otp', authRateLimiter, validate({ body: verifyOtpBody }), verifyOTP);
router.post('/resend-otp', authRateLimiter, validate({ body: resendOtpBody }), resendOTP);
router.post('/login', authRateLimiter, validate({ body: loginBody }), login);
router.post('/refresh-token', requireCsrf, refreshToken);
router.post('/logout', requireCsrf, logout);
router.post('/forgot-password', authRateLimiter, validate({ body: forgotBody }), forgotPassword);
router.post('/reset-password', authRateLimiter, validate({ body: resetPasswordBody }), resetPassword);

router.get('/google', oauthStart('google', ['profile', 'email']));
router.get('/google/callback', oauthFinish('google'), oauthCallback);
router.get('/github', oauthStart('github', ['user:email']));
router.get('/github/callback', oauthFinish('github'), oauthCallback);

export default router;
