import { User } from '@prisma/client';
import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import {
  ResilientStore,
  isPostgresTransientError,
} from '../db/resilientStore.js';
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

export class TotpService {
  /**
   * Begins TOTP enrollment for a user by storing an encrypted pending secret.
   * Does not enable TOTP until verified with a valid 6-digit code.
   */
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

    await ResilientStore.users.update(user.id, { totpPendingSecretEncrypted });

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

  /**
   * Confirms and activates TOTP enrollment for a user using their pending secret.
   */
  public static async confirmEnrollment(
    userId: string,
    code: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ user: SafeUser; message: string }> {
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

    const updated = await ResilientStore.users.update(user.id, {
      totpEnabled: true,
      totpSecretEncrypted: user.totpPendingSecretEncrypted,
      totpPendingSecretEncrypted: null,
      totpVerifiedAt: new Date(),
      totpLastUsedStep: step,
    });

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'TOTP_ENABLED',
      resourceType: 'AUTH',
      resourceId: user.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { email: user.email },
    });

    await EmailService.sendSecurityNotificationEmail(
      user.email,
      `${user.firstName} ${user.lastName}`,
      {
        action: 'Authenticator App (TOTP) Enabled',
        timestamp: new Date(),
        ipAddress,
        userAgent,
      }
    );

    return {
      user: toSafeUser(updated),
      message: 'Authenticator app (TOTP) enabled successfully.',
    };
  }

  /**
   * Confirms TOTP enrollment initiated during registration using a signed setup token.
   */
  public static async confirmSignupEnrollment(
    setupToken: string,
    code: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ user: SafeUser; message: string }> {
    const payload = verifySignedActionToken(setupToken, 'totp-signup-setup');
    if (!payload) {
      throw new UnauthorizedError(
        'Authenticator setup token has expired or is invalid. Please sign in and configure TOTP from Security settings.',
        'INVALID_TOTP_SETUP_TOKEN'
      );
    }

    return this.confirmEnrollment(payload.userId, code, ipAddress, userAgent);
  }

  /**
   * Disables TOTP for an authenticated user after verifying their current password.
   */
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

    await EmailService.sendSecurityNotificationEmail(
      user.email,
      `${user.firstName} ${user.lastName}`,
      {
        action: 'Authenticator App (TOTP) Disabled',
        timestamp: new Date(),
        ipAddress,
        userAgent,
      }
    );

    return {
      user: toSafeUser(updated),
      message: 'Authenticator app (TOTP) has been disabled.',
    };
  }

  /**
   * Verifies a user's TOTP code with atomic replay protection on totpLastUsedStep.
   */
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

    const secret = decryptSecret(user.totpSecretEncrypted);
    const { valid, step } = verifyTotpCode(secret, code, {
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

    // Atomic compare-and-set to block concurrent replay of the same 30-second window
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
        handledByPg = true;
        if (updatedCount.count === 0) {
          replayBlocked = true;
        } else {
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
