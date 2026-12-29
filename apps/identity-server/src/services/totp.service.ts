import crypto from 'crypto';
import { User } from '@prisma/client';
import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { ResilientStore, isPostgresTransientError } from '../db/resilientStore.js';
import { getMongoCollection, isPostgresHealthy } from '../db/mongo.js';
import {
  encryptSecret,
  decryptSecret,
  createSignedActionToken,
  verifySignedActionToken,
} from '../crypto/encryption.js';
import {
  generateTotpSecret,
  verifyTotpCode,
  buildOtpAuthUri,
  generateTotpQrDataUrl,
} from '../crypto/totp.js';
import { hashToken } from '../utils/tokens.js';
import { PasswordService } from './password.service.js';
import { AuditService } from './audit.service.js';
import { EmailService } from './email.service.js';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../utils/errors.js';
import { toSafeUser, SafeUser } from '../utils/helpers.js';

export interface TotpSetupPayload {
  secret: string;
  otpauthUrl: string;
  qrCodeDataUrl: string;
  issuer: string;
  digits: number;
  period: number;
  setupToken?: string;
}

function generateRecoveryCodeList(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

function normalizeRecoveryCode(code: string): string {
  const clean = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4, 8)}` : code.trim().toUpperCase();
}

export class TotpService {
  public static async beginEnrollment(
    userId: string,
    options?: { includeSetupToken?: boolean; ipAddress?: string; userAgent?: string }
  ): Promise<TotpSetupPayload> {
    const user = await ResilientStore.users.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found.');
    }

    const secret = generateTotpSecret();
    const totpPendingSecretEncrypted = encryptSecret(secret);
    const now = new Date();

    await ResilientStore.users.update(user.id, { totpPendingSecretEncrypted });
    const existingMfa = await ResilientStore.mfaEnrollments.findByUserId(user.id);
    await ResilientStore.mfaEnrollments.upsert({
      id: existingMfa?.id ?? crypto.randomUUID(),
      userId: user.id,
      totpEnabled: existingMfa?.totpEnabled ?? user.totpEnabled,
      secretEncrypted: existingMfa?.secretEncrypted ?? user.totpSecretEncrypted,
      pendingSecretEncrypted: totpPendingSecretEncrypted,
      recoveryCodeHashes: existingMfa?.recoveryCodeHashes ?? [],
      verifiedAt: existingMfa?.verifiedAt ?? user.totpVerifiedAt,
      lastUsedStep: existingMfa?.lastUsedStep ?? user.totpLastUsedStep,
      version: (existingMfa?.version ?? 0) + 1,
      createdAt: existingMfa?.createdAt ?? now,
      updatedAt: now,
    });

    const issuer = env.MFA_ISSUER || 'IdentityHub';
    const digits = env.MFA_DIGITS;
    const period = env.MFA_PERIOD;
    const otpauthUrl = buildOtpAuthUri({
      email: user.email,
      secret,
      issuer,
      digits,
      period,
    });
    const qrCodeDataUrl = await generateTotpQrDataUrl(otpauthUrl);

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'TOTP_SETUP_INITIATED',
      resourceType: 'AUTH',
      resourceId: user.id,
      status: 'SUCCESS',
      ipAddress: options?.ipAddress,
      userAgent: options?.userAgent,
      metadata: { email: user.email },
    });

    return {
      secret,
      otpauthUrl,
      qrCodeDataUrl,
      issuer,
      digits,
      period,
      ...(options?.includeSetupToken
        ? { setupToken: createSignedActionToken(user.id, 'totp-signup-setup', 15 * 60) }
        : {}),
    };
  }

  public static async confirmEnrollment(
    userId: string,
    code: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ user: SafeUser; recoveryCodes: string[]; message: string }> {
    const user = await ResilientStore.users.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found.');
    }

    if (!user.totpPendingSecretEncrypted) {
      throw new BadRequestError(
        'No pending authenticator setup found. Please generate a new QR code first.',
        'TOTP_SETUP_NOT_PENDING'
      );
    }

    const secret = decryptSecret(user.totpPendingSecretEncrypted);
    const { valid, step } = verifyTotpCode(secret, code);

    if (!valid || step === null) {
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'TOTP_SETUP_FAILED',
        resourceType: 'AUTH',
        resourceId: user.id,
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { reason: 'INVALID_TOTP_CODE' },
      });
      throw new UnauthorizedError(
        'Invalid authenticator code. Please verify your device clock and enter the current 6-digit code.',
        'INVALID_TOTP'
      );
    }

    const now = new Date();
    const recoveryCodes = generateRecoveryCodeList(8);
    const recoveryCodeHashes = recoveryCodes.map((c) => hashToken(c));

    const updated = await ResilientStore.users.update(user.id, {
      totpEnabled: true,
      totpSecretEncrypted: user.totpPendingSecretEncrypted,
      totpPendingSecretEncrypted: null,
      totpVerifiedAt: now,
      totpLastUsedStep: step,
    });

    const existingMfa = await ResilientStore.mfaEnrollments.findByUserId(user.id);
    await ResilientStore.mfaEnrollments.upsert({
      id: existingMfa?.id ?? crypto.randomUUID(),
      userId: user.id,
      totpEnabled: true,
      secretEncrypted: updated.totpSecretEncrypted,
      pendingSecretEncrypted: null,
      recoveryCodeHashes,
      verifiedAt: now,
      lastUsedStep: step,
      version: (existingMfa?.version ?? 0) + 1,
      createdAt: existingMfa?.createdAt ?? now,
      updatedAt: now,
    });

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'TOTP_ENABLED',
      resourceType: 'AUTH',
      resourceId: user.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { email: user.email, recoveryCodeCount: recoveryCodes.length },
    });

    void EmailService.sendSecurityNotificationEmail(
      user.email,
      `${user.firstName} ${user.lastName}`,
      {
        action: 'Authenticator App (TOTP) Enabled',
        timestamp: now,
        ipAddress,
        userAgent,
      }
    ).catch(() => {});

    return {
      user: toSafeUser(updated),
      recoveryCodes,
      message: 'Authenticator app (TOTP) enabled successfully.',
    };
  }

  public static async confirmSignupEnrollment(
    setupToken: string,
    code: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ user: SafeUser; recoveryCodes: string[]; message: string }> {
    const payload = verifySignedActionToken(setupToken, 'totp-signup-setup');
    if (!payload) {
      throw new UnauthorizedError(
        'Authenticator setup token has expired or is invalid. Please sign in and configure TOTP from Security settings.',
        'INVALID_TOTP_SETUP_TOKEN'
      );
    }

    return this.confirmEnrollment(payload.userId, code, ipAddress, userAgent);
  }

  public static async regenerateRecoveryCodes(
    userId: string,
    password: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ recoveryCodes: string[]; message: string }> {
    const user = await ResilientStore.users.findById(userId);
    if (!user) throw new NotFoundError('User not found.');
    if (!user.totpEnabled) {
      throw new BadRequestError('Enable authenticator MFA before generating recovery codes.', 'TOTP_NOT_ENABLED');
    }

    const ok = await PasswordService.verifyPassword(user.passwordHash, password);
    if (!ok) {
      throw new UnauthorizedError('Current password is incorrect.', 'INVALID_CREDENTIALS');
    }

    const recoveryCodes = generateRecoveryCodeList(8);
    const recoveryCodeHashes = recoveryCodes.map((c) => hashToken(c));
    const existingMfa = await ResilientStore.mfaEnrollments.findByUserId(userId);
    const now = new Date();
    await ResilientStore.mfaEnrollments.upsert({
      id: existingMfa?.id ?? crypto.randomUUID(),
      userId,
      totpEnabled: true,
      secretEncrypted: existingMfa?.secretEncrypted ?? user.totpSecretEncrypted,
      pendingSecretEncrypted: null,
      recoveryCodeHashes,
      verifiedAt: existingMfa?.verifiedAt ?? user.totpVerifiedAt ?? now,
      lastUsedStep: existingMfa?.lastUsedStep ?? user.totpLastUsedStep,
      version: (existingMfa?.version ?? 0) + 1,
      createdAt: existingMfa?.createdAt ?? now,
      updatedAt: now,
    });

    await AuditService.logEvent({
      actorUserId: userId,
      action: 'MFA_RECOVERY_CODES_REGENERATED',
      resourceType: 'AUTH',
      resourceId: userId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    return {
      recoveryCodes,
      message: 'Generated 8 new single-use recovery codes.',
    };
  }

  public static async disableTotp(
    userId: string,
    password: string,
    code?: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ user: SafeUser; message: string }> {
    const user = await ResilientStore.users.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found.');
    }

    if (!user.totpEnabled || !user.totpSecretEncrypted) {
      throw new BadRequestError('Authenticator app (TOTP) is not currently enabled.', 'TOTP_NOT_ENABLED');
    }

    const isPasswordValid = await PasswordService.verifyPassword(user.passwordHash, password);
    if (!isPasswordValid) {
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'TOTP_DISABLE_FAILED',
        resourceType: 'AUTH',
        resourceId: user.id,
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { reason: 'INVALID_PASSWORD' },
      });
      throw new UnauthorizedError('Current password is incorrect.', 'INVALID_CREDENTIALS');
    }

    if (code) {
      const secret = decryptSecret(user.totpSecretEncrypted);
      const { valid } = verifyTotpCode(secret, code, { lastUsedStep: user.totpLastUsedStep });
      if (!valid) {
        await AuditService.logEvent({
          actorUserId: user.id,
          action: 'TOTP_DISABLE_FAILED',
          resourceType: 'AUTH',
          resourceId: user.id,
          status: 'FAILURE',
          ipAddress,
          userAgent,
          metadata: { reason: 'INVALID_TOTP_CODE' },
        });
        throw new UnauthorizedError('Invalid authenticator code.', 'INVALID_TOTP');
      }
    }

    const updated = await ResilientStore.users.update(user.id, {
      totpEnabled: false,
      totpSecretEncrypted: null,
      totpPendingSecretEncrypted: null,
      totpVerifiedAt: null,
      totpLastUsedStep: null,
    });

    const existingMfa = await ResilientStore.mfaEnrollments.findByUserId(user.id);
    if (existingMfa) {
      await ResilientStore.mfaEnrollments.upsert({
        ...existingMfa,
        totpEnabled: false,
        secretEncrypted: null,
        pendingSecretEncrypted: null,
        recoveryCodeHashes: [],
        verifiedAt: null,
        lastUsedStep: null,
        version: existingMfa.version + 1,
        updatedAt: new Date(),
      });
    }

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'TOTP_DISABLED',
      resourceType: 'AUTH',
      resourceId: user.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { email: user.email },
    });

    void EmailService.sendSecurityNotificationEmail(
      user.email,
      `${user.firstName} ${user.lastName}`,
      {
        action: 'Authenticator App (TOTP) Disabled',
        timestamp: new Date(),
        ipAddress,
        userAgent,
      }
    ).catch(() => {});

    return {
      user: toSafeUser(updated),
      message: 'Authenticator app (TOTP) has been disabled.',
    };
  }

  public static async verifyUserTotp(
    user: User,
    code: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<User> {
    if (!user.totpEnabled || !user.totpSecretEncrypted) {
      throw new BadRequestError(
        'Authenticator app (TOTP) is not enabled for this account.',
        'TOTP_NOT_ENABLED'
      );
    }

    // Check if caller supplied an 8-char recovery code (e.g. ABCD-EF12)
    const trimmed = code.trim();
    if (!/^\d{6}$/.test(trimmed)) {
      const normalized = normalizeRecoveryCode(trimmed);
      const hashed = hashToken(normalized);
      const mfa = await ResilientStore.mfaEnrollments.findByUserId(user.id);
      if (mfa && mfa.recoveryCodeHashes.includes(hashed)) {
        const remaining = mfa.recoveryCodeHashes.filter((h) => h !== hashed);
        await ResilientStore.mfaEnrollments.upsert({
          ...mfa,
          recoveryCodeHashes: remaining,
          version: mfa.version + 1,
          updatedAt: new Date(),
        });
        await AuditService.logEvent({
          actorUserId: user.id,
          action: 'MFA_RECOVERY_CODE_USED',
          resourceType: 'AUTH',
          resourceId: user.id,
          status: 'SUCCESS',
          ipAddress,
          userAgent,
          metadata: { remainingCodes: remaining.length },
        });
        return user;
      }
    }

    const secret = decryptSecret(user.totpSecretEncrypted);
    const { valid, step } = verifyTotpCode(secret, trimmed, {
      lastUsedStep: user.totpLastUsedStep,
    });

    if (!valid || step === null) {
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'LOGIN_TOTP_FAILED',
        resourceType: 'AUTH',
        resourceId: user.id,
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { email: user.email, reason: 'INVALID_OR_REPLAYED_TOTP' },
      });
      throw new UnauthorizedError('Invalid or already-used authenticator code.', 'INVALID_TOTP');
    }

    let replayBlocked = false;
    let updatedUser: User | null = null;
    let handledByPg = false;

    if (isPostgresHealthy()) {
      try {
        const timeoutMs = env.DB_WRITE_TIMEOUT_MS || 3000;
        const updatedCount = await Promise.race([
          prisma.user.updateMany({
            where: {
              id: user.id,
              OR: [{ totpLastUsedStep: null }, { totpLastUsedStep: { lt: step } }],
            },
            data: {
              totpLastUsedStep: step,
              lastLoginAt: new Date(),
            },
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => {
              const e = new Error('Postgres TOTP CAS timed out') as Error & { code?: string };
              e.code = 'DB_TIMEOUT';
              reject(e);
            }, timeoutMs)
          ),
        ]);
        if (updatedCount.count === 0) {
          const existsInPg = await prisma.user.count({ where: { id: user.id } });
          if (existsInPg > 0) {
            replayBlocked = true;
          } else {
            // User record currently lives in Mongo failover store; fall back cleanly to Mongo CAS
            handledByPg = false;
          }
        } else {
          handledByPg = true;
          updatedUser = await ResilientStore.users.update(user.id, {
            totpLastUsedStep: step,
            lastLoginAt: new Date(),
          });
        }
      } catch (err) {
        if (!isPostgresTransientError(err)) throw err;
      }
    }

    if (!handledByPg) {
      const col = await getMongoCollection<User>('users');
      if (col) {
        const res = await col.updateOne(
          {
            id: user.id,
            $or: [{ totpLastUsedStep: null }, { totpLastUsedStep: { $lt: step } }],
          },
          { $set: { totpLastUsedStep: step, lastLoginAt: new Date(), updatedAt: new Date() } }
        );
        if (res.matchedCount === 0) {
          replayBlocked = true;
        } else {
          updatedUser = await ResilientStore.users.findById(user.id);
        }
      }
    }

    if (replayBlocked) {
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'LOGIN_TOTP_FAILED',
        resourceType: 'AUTH',
        resourceId: user.id,
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { email: user.email, reason: 'TOTP_REPLAY_DETECTED' },
      });
      throw new UnauthorizedError(
        'This authenticator code was already used. Please wait for the next 30-second code.',
        'INVALID_TOTP'
      );
    }

    return updatedUser ?? user;
  }
}
