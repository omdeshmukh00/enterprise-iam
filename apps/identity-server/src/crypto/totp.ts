import crypto from 'crypto';
import QRCode from 'qrcode';
import { env } from '../config/env.js';
import { timingSafeEqual } from '../utils/tokens.js';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Encodes a binary buffer into an unpadded RFC 4648 Base32 string.
 */
export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i += 1) {
    value = (value << 8) | buffer[i];
    bits += 8;

    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

/**
 * Decodes an RFC 4648 Base32 string (case-insensitive, ignores spaces/hyphens/padding) into a Buffer.
 */
export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s\-=]/g, '');
  if (!cleaned) {
    throw new Error('Base32 secret cannot be empty.');
  }

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error('Invalid Base32 character in TOTP secret.');
    }

    value = (value << 5) | idx;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * Generates a cryptographically random Base32 TOTP secret (default 20 bytes / 160 bits).
 */
export function generateTotpSecret(byteLength = 20): string {
  return base32Encode(crypto.randomBytes(byteLength));
}

/**
 * Computes a 6-digit (or configured digits) TOTP code for a specific step counter using HMAC-SHA1 (RFC 6238 / RFC 4226).
 */
export function generateHotpCode(secret: string, counter: number, digits = env.MFA_DIGITS): string {
  const key = base32Decode(secret);
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));

  const hmac = crypto.createHmac('sha1', key).update(counterBuffer).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binaryCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binaryCode % Math.pow(10, digits);
  return otp.toString().padStart(digits, '0');
}

/**
 * Computes the current TOTP code for a given timestamp (defaults to Date.now()).
 */
export function generateTotpCode(
  secret: string,
  timestampMs = Date.now(),
  period = env.MFA_PERIOD,
  digits = env.MFA_DIGITS
): string {
  const step = Math.floor(timestampMs / 1000 / period);
  return generateHotpCode(secret, step, digits);
}

/**
 * Verifies a user-supplied TOTP code across a configurable step window (default +/- 1 step)
 * and prevents code reuse via lastUsedStep replay protection.
 */
export function verifyTotpCode(
  secret: string,
  code: string,
  options?: {
    timestampMs?: number;
    period?: number;
    digits?: number;
    window?: number;
    lastUsedStep?: number | null;
  }
): { valid: boolean; step: number | null } {
  const normalizedCode = code.trim();
  const period = options?.period ?? env.MFA_PERIOD;
  const digits = options?.digits ?? env.MFA_DIGITS;
  const window = options?.window ?? 1;
  const timestampMs = options?.timestampMs ?? Date.now();

  if (!new RegExp(`^\\d{${digits}}$`).test(normalizedCode)) {
    return { valid: false, step: null };
  }

  const currentStep = Math.floor(timestampMs / 1000 / period);

  for (let offset = -window; offset <= window; offset += 1) {
    const candidateStep = currentStep + offset;
    if (candidateStep < 0) continue;

    // Replay protection: never accept a step already used (or older than the last used step)
    if (
      options?.lastUsedStep !== null &&
      options?.lastUsedStep !== undefined &&
      candidateStep <= options.lastUsedStep
    ) {
      continue;
    }

    const expected = generateHotpCode(secret, candidateStep, digits);
    if (timingSafeEqual(normalizedCode, expected)) {
      return { valid: true, step: candidateStep };
    }
  }

  return { valid: false, step: null };
}

/**
 * Formats an otpauth:// URI compatible with Google Authenticator, Authy, 1Password, and Microsoft Authenticator.
 */
export function buildOtpAuthUri(params: {
  email: string;
  secret: string;
  issuer?: string;
  digits?: number;
  period?: number;
}): string {
  const issuer = params.issuer || env.MFA_ISSUER || 'IdentityHub';
  const digits = params.digits ?? env.MFA_DIGITS;
  const period = params.period ?? env.MFA_PERIOD;
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(params.email)}`;

  const query = new URLSearchParams({
    secret: params.secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(digits),
    period: String(period),
  });

  return `otpauth://totp/${label}?${query.toString()}`;
}

/**
 * Generates a PNG data URL QR code for an otpauth:// URI.
 */
export async function generateTotpQrDataUrl(otpauthUrl: string): Promise<string> {
  return QRCode.toDataURL(otpauthUrl, {
    width: 220,
    margin: 2,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}
