import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';

function getBankDataKey() {
  const raw = process.env.BANK_DATA_ENCRYPTION_KEY || process.env.BANK_DATA_KEY;
  if (!raw) {
    throw new Error('BANK_DATA_ENCRYPTION_KEY / BANK_DATA_KEY is not configured');
  }
  const hexBuf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (hexBuf.length !== 32) {
    throw new Error('Bank data encryption key must be 32 bytes (64 hex chars or 32-byte base64)');
  }
  return hexBuf;
}

export function encryptField(plaintext) {
  const key = getBankDataKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const ct = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ct.toString('base64'),
  };
}

export function decryptField(blob) {
  if (!blob || typeof blob !== 'object' || !blob.iv || !blob.tag || !blob.ct) {
    throw new Error('Invalid encrypted field payload');
  }
  const key = getBankDataKey();
  const iv = Buffer.from(blob.iv, 'base64');
  const tag = Buffer.from(blob.tag, 'base64');
  const ct = Buffer.from(blob.ct, 'base64');
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

export function hmacHex(secret, input) {
  return crypto.createHmac('sha256', secret).update(input).digest('hex');
}

export function timingSafeEqualHex(aHex, bHex) {
  const a = Buffer.from(String(aHex || ''), 'utf8');
  const b = Buffer.from(String(bHex || ''), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}
