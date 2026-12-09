import { z } from 'zod';

const PLACEHOLDER_SECRETS = new Set([
  'your_access_secret',
  'your_refresh_secret',
  'your_razorpay_key_id',
  'your_razorpay_key_secret',
  'your_webhook_secret',
  'your_otp_pepper',
  'your_bank_data_encryption_key',
]);

function parseBankKey(raw) {
  if (!raw) return null;
  const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  return buf.length === 32 ? buf : null;
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGO_URI: z.string().min(1).default('mongodb://localhost:27017/escrowx'),
  DB_NAME: z.string().default('escrowx'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  CLIENT_URL: z.string().default('http://localhost:5173'),
  SERVER_URL: z.string().optional(),
  BACKEND_URL: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev-access-secret-minimum-32-chars-0123456789'),
  JWT_ACCESS_EXPIRES: z.string().default('15m'),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  OTP_PEPPER: z.string().min(16).default('dev-otp-pepper-minimum-32-chars-0123456789'),
  BANK_DATA_ENCRYPTION_KEY: z.string().optional(),
  BANK_DATA_KEY: z.string().optional(),
  COOKIE_SAMESITE: z.enum(['lax', 'none']).default('lax'),
  RAZORPAY_KEY_ID: z.string().default(''),
  RAZORPAY_KEY_SECRET: z.string().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().default(''),
  RAZORPAY_AUTO_CAPTURE: z.string().default('true'),
  CLOUDINARY_CLOUD_NAME: z.string().default(''),
  CLOUDINARY_API_KEY: z.string().default(''),
  CLOUDINARY_API_SECRET: z.string().default(''),
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),
  EMAIL_FROM: z.string().default('EscrowX <noreply@escrowx.com>'),
  ADMIN_ALERT_EMAIL: z.string().default(''),
  GEMINI_API_KEY: z.string().default(''),
  AI_DAILY_LIMIT: z.coerce.number().int().min(0).default(200),
  PAYOUTS_ENABLED: z.string().default('false'),
  FINANCIAL_MAINTENANCE: z.string().default('false'),
  RUN_WORKER_IN_API: z.string().default('true'),
  RUN_SWEEPERS: z.string().default('true'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  LOG_LEVEL: z.string().default('info'),
});

export function loadConfig(env = process.env) {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const keys = Object.keys(parsed.error.flatten().fieldErrors);
    throw new Error(`Invalid environment configuration keys: ${keys.join(', ')}`);
  }

  const d = parsed.data;
  if (d.NODE_ENV === 'production') {
    const checks = [
      ['JWT_ACCESS_SECRET', d.JWT_ACCESS_SECRET],
      ['OTP_PEPPER', d.OTP_PEPPER],
    ];
    for (const [name, val] of checks) {
      if (!val || val.length < 32 || PLACEHOLDER_SECRETS.has(val)) {
        throw new Error(`Production configuration failure for ${name}`);
      }
    }
  }

  const bankRaw = d.BANK_DATA_ENCRYPTION_KEY || d.BANK_DATA_KEY;
  const bankDataKey = parseBankKey(bankRaw);

  return Object.freeze({
    nodeEnv: d.NODE_ENV,
    port: d.PORT,
    mongoUri: d.MONGO_URI,
    dbName: d.DB_NAME,
    redisUrl: d.REDIS_URL,
    clientUrl: d.CLIENT_URL,
    serverUrl: d.SERVER_URL || d.BACKEND_URL || 'http://localhost:5000',
    jwt: {
      accessSecret: d.JWT_ACCESS_SECRET,
      accessTtl: d.JWT_ACCESS_EXPIRES,
      refreshTtlDays: d.JWT_REFRESH_TTL_DAYS,
    },
    cookie: {
      sameSite: d.COOKIE_SAMESITE,
      secure: d.NODE_ENV === 'production' || d.COOKIE_SAMESITE === 'none',
    },
    razorpay: {
      keyId: d.RAZORPAY_KEY_ID,
      keySecret: d.RAZORPAY_KEY_SECRET,
      webhookSecret: d.RAZORPAY_WEBHOOK_SECRET,
      autoCapture: d.RAZORPAY_AUTO_CAPTURE !== 'false',
    },
    bankDataKey,
    otpPepper: d.OTP_PEPPER,
    cloudinary: {
      cloudName: d.CLOUDINARY_CLOUD_NAME,
      apiKey: d.CLOUDINARY_API_KEY,
      apiSecret: d.CLOUDINARY_API_SECRET,
    },
    smtp: {
      host: d.SMTP_HOST,
      port: d.SMTP_PORT,
      user: d.SMTP_USER,
      pass: d.SMTP_PASS,
      from: d.EMAIL_FROM,
    },
    adminAlertEmail: d.ADMIN_ALERT_EMAIL,
    geminiApiKey: d.GEMINI_API_KEY || undefined,
    aiDailyLimit: d.AI_DAILY_LIMIT,
    flags: {
      payoutsEnabled: d.PAYOUTS_ENABLED === 'true',
      financialMaintenance: d.FINANCIAL_MAINTENANCE === 'true',
      runWorkerInApi: d.RUN_WORKER_IN_API !== 'false',
      runSweepers: d.RUN_SWEEPERS !== 'false',
    },
    trustProxy: d.TRUST_PROXY,
    logLevel: d.LOG_LEVEL,
  });
}

export const config = loadConfig();
export default config;
