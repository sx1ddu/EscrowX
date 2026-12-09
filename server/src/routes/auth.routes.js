import express from 'express';
import passport from '../config/passport.js';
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
import {
  registerBody,
  verifyOtpBody,
  resendOtpBody,
  loginBody,
  forgotBody,
  resetPasswordBody,
} from '../validators/auth.schemas.js';

const router = express.Router();

router.post('/register', authRateLimiter, validate({ body: registerBody }), register);
router.post('/verify-otp', authRateLimiter, validate({ body: verifyOtpBody }), verifyOTP);
router.post('/resend-otp', authRateLimiter, validate({ body: resendOtpBody }), resendOTP);
router.post('/login', authRateLimiter, validate({ body: loginBody }), login);
router.post('/refresh-token', requireCsrf, refreshToken);
router.post('/logout', requireCsrf, logout);
router.post('/forgot-password', authRateLimiter, validate({ body: forgotBody }), forgotPassword);
router.post('/reset-password', authRateLimiter, validate({ body: resetPasswordBody }), resetPassword);

router.get('/google', passport.authenticate('google', { scope: ['profile', 'email'] }));
router.get(
  '/google/callback',
  passport.authenticate('google', { session: false }),
  oauthCallback
);
router.get('/github', passport.authenticate('github', { scope: ['user:email'] }));
router.get(
  '/github/callback',
  passport.authenticate('github', { session: false }),
  oauthCallback
);

export default router;
