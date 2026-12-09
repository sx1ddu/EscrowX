process.env.NODE_ENV = 'test';
process.env.CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || 'test-access-secret-minimum-32-chars-long-012345';
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-minimum-32-chars-long-012345';
process.env.OTP_PEPPER =
  process.env.OTP_PEPPER || 'test-otp-pepper-minimum-32-chars-long-0123456789';
process.env.BANK_DATA_KEY =
  process.env.BANK_DATA_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || 'rzp_test_1234567890';
process.env.RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'rzp_test_secret_1234567890';
process.env.RAZORPAY_WEBHOOK_SECRET =
  process.env.RAZORPAY_WEBHOOK_SECRET || 'rzp_webhook_secret_1234567890';
process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || 'test-google-client-secret';
process.env.GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || 'test-github-client-id';
process.env.GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || 'test-github-client-secret';
process.env.BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5000';
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'test-gemini-key';
process.env.RUN_WORKER_IN_API = 'false';
process.env.PAYOUTS_ENABLED = process.env.PAYOUTS_ENABLED || 'false';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:63999';

const { createApp } = await import('../../src/app.js');

export const app = createApp();
export { createApp };
