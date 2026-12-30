import crypto from 'crypto';
import { env } from '../config/env.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

function getKeyMaterial(purpose: 'encryption' | 'signing'): Buffer {
  const configured =
    purpose === 'encryption'
      ? process.env.APP_ENCRYPTION_KEY || env.APP_ENCRYPTION_KEY || process.env.SECURITY_SECRET || env.SECURITY_SECRET
      : process.env.SECURITY_SECRET || env.SECURITY_SECRET || process.env.APP_ENCRYPTION_KEY || env.APP_ENCRYPTION_KEY;

  if (configured && configured.trim().length > 0) {
    return crypto.createHash('sha256').update(`${purpose}:${configured.trim()}`).digest();
  }

  if (env.NODE_ENV === 'production') {
    throw new Error('APP_ENCRYPTION_KEY or SECURITY_SECRET must be configured in production.');
  }

  // Deterministic development/test fallback when optional key is unset locally
  const devSeed = `${purpose}:dev:${env.APP_NAME}:${env.PORT}`;
  return crypto.createHash('sha256').update(devSeed).digest();
}

/**
 * Encrypts a sensitive string (such as a TOTP Base32 secret) with AES-256-GCM.
 */
export function encryptSecret(plaintext: string): string {
  const key = getKeyMaterial('encryption');
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts a secret produced by encryptSecret.
 */
export function decryptSecret(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted secret format.');
  }

  const [ivHex, authTagHex, ciphertextHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const ciphertext = Buffer.from(ciphertextHex, 'hex');

  const key = getKeyMaterial('encryption');
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export interface SignedActionPayload {
  userId: string;
  purpose:
    | 'totp-signup-setup'
    | 'totp-login-mfa'
    | 'superadmin-totp-mfa'
    | 'app-totp-signup-setup'
    | 'app-totp-login-mfa';
  exp: number;
  nonce: string;
}

/**
 * Creates a short-lived HMAC-SHA256 signed action token bound to a user and purpose.
 */
export function createSignedActionToken(
  userId: string,
  purpose: SignedActionPayload['purpose'],
  ttlSeconds = 600
): string {
  const payload: SignedActionPayload = {
    userId,
    purpose,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    nonce: crypto.randomBytes(12).toString('hex'),
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const key = getKeyMaterial('signing');
  const signature = crypto.createHmac('sha256', key).update(encodedPayload).digest('base64url');
  return `${encodedPayload}.${signature}`;
}

/**
 * Verifies an HMAC-SHA256 signed action token and checks purpose and expiration.
 */
export function verifySignedActionToken(
  token: string,
  expectedPurpose: SignedActionPayload['purpose']
): SignedActionPayload | null {
  if (!token || typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encodedPayload, signature] = parts;
  const key = getKeyMaterial('signing');
  const expectedSig = crypto.createHmac('sha256', key).update(encodedPayload).digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as SignedActionPayload;
    if (!parsed.userId || parsed.purpose !== expectedPurpose) return null;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}
