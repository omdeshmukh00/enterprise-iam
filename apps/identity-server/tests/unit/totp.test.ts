import { describe, it, expect } from 'vitest';
import {
  base32Encode,
  base32Decode,
  generateTotpSecret,
  generateTotpCode,
  verifyTotpCode,
  buildOtpAuthUri,
  generateTotpQrDataUrl,
} from '../../src/crypto/totp.js';
import {
  encryptSecret,
  decryptSecret,
  createSignedActionToken,
  verifySignedActionToken,
} from '../../src/crypto/encryption.js';

describe('TOTP Cryptography & Encryption Unit Tests', () => {
  // RFC 6238 SHA1 test secret: ASCII "12345678901234567890"
  const rfcSecretBase32 = base32Encode(Buffer.from('12345678901234567890', 'ascii'));

  it('should encode and decode Base32 accurately (RFC 4648)', () => {
    const raw = Buffer.from('12345678901234567890', 'ascii');
    const encoded = base32Encode(raw);
    expect(encoded).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode(encoded).equals(raw)).toBe(true);
    // Tolerates lowercase, spaces, and padding
    expect(base32Decode('gezd gnbv-gy3t qojq gezd gnbv gy3t qojq====').equals(raw)).toBe(true);
  });

  it('should match official RFC 6238 SHA1 6-digit test vectors', () => {
    // T = 59s -> 8-digit 94287082 -> 6-digit 287082
    expect(generateTotpCode(rfcSecretBase32, 59 * 1000, 30, 6)).toBe('287082');
    // T = 1111111109s -> 8-digit 07081804 -> 6-digit 081804
    expect(generateTotpCode(rfcSecretBase32, 1111111109 * 1000, 30, 6)).toBe('081804');
  });

  it('should verify codes within +/- 1 time step and reject +/- 2 steps', () => {
    const secret = generateTotpSecret();
    const baseTimeMs = 1_700_000_010_000;
    const prevStepCode = generateTotpCode(secret, baseTimeMs - 30_000, 30, 6);
    const currentStepCode = generateTotpCode(secret, baseTimeMs, 30, 6);
    const twoStepsAgoCode = generateTotpCode(secret, baseTimeMs - 60_000, 30, 6);

    expect(verifyTotpCode(secret, currentStepCode, { timestampMs: baseTimeMs }).valid).toBe(true);
    expect(verifyTotpCode(secret, prevStepCode, { timestampMs: baseTimeMs }).valid).toBe(true);

    if (twoStepsAgoCode !== currentStepCode && twoStepsAgoCode !== prevStepCode) {
      expect(verifyTotpCode(secret, twoStepsAgoCode, { timestampMs: baseTimeMs }).valid).toBe(false);
    }
  });

  it('should block replay of already-used or older TOTP time steps', () => {
    const secret = generateTotpSecret();
    const baseTimeMs = 1_700_000_010_000;
    const currentCode = generateTotpCode(secret, baseTimeMs, 30, 6);

    const first = verifyTotpCode(secret, currentCode, { timestampMs: baseTimeMs });
    expect(first.valid).toBe(true);
    expect(first.step).not.toBeNull();

    // Reusing same code in same step must fail
    const replay = verifyTotpCode(secret, currentCode, {
      timestampMs: baseTimeMs,
      lastUsedStep: first.step,
    });
    expect(replay.valid).toBe(false);

    // Next time step must succeed
    const nextTimeMs = baseTimeMs + 30_000;
    const nextCode = generateTotpCode(secret, nextTimeMs, 30, 6);
    const nextAttempt = verifyTotpCode(secret, nextCode, {
      timestampMs: nextTimeMs,
      lastUsedStep: first.step,
    });
    expect(nextAttempt.valid).toBe(true);
    expect(nextAttempt.step).toBe((first.step ?? 0) + 1);
  });

  it('should build valid otpauth URI and PNG QR data URL', async () => {
    const secret = generateTotpSecret();
    const uri = buildOtpAuthUri({
      email: 'alice@example.com',
      secret,
      issuer: 'IdentityHub',
      digits: 6,
      period: 30,
    });

    expect(uri).toContain('otpauth://totp/IdentityHub:alice%40example.com');
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain('issuer=IdentityHub');

    const qr = await generateTotpQrDataUrl(uri);
    expect(qr.startsWith('data:image/png;base64,')).toBe(true);
  });

  it('should encrypt and decrypt TOTP secrets using AES-256-GCM and detect tampering', () => {
    const secret = generateTotpSecret();
    const encrypted = encryptSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(decryptSecret(encrypted)).toBe(secret);

    const parts = encrypted.split(':');
    const tamperedCiphertext = `${parts[0]}:${parts[1]}:${parts[2].slice(0, -2)}00`;
    expect(() => decryptSecret(tamperedCiphertext)).toThrow();
  });

  it('should issue and verify signed action tokens with purpose and tamper checks', () => {
    const token = createSignedActionToken('user-123', 'totp-signup-setup', 60);
    const valid = verifySignedActionToken(token, 'totp-signup-setup');
    expect(valid?.userId).toBe('user-123');

    // Wrong purpose rejected
    expect(verifySignedActionToken(token, 'totp-login-mfa')).toBeNull();
    // Tampered token rejected
    expect(verifySignedActionToken(`${token}x`, 'totp-signup-setup')).toBeNull();
  });
});
