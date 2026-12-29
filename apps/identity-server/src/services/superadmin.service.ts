import crypto from 'crypto';
import { Response } from 'express';
import { SuperAdminRole, SuperAdminSession, SuperAdminUser, UserStatus } from '@prisma/client';
import { env } from '../config/env.js';
import { ResilientStore } from '../db/resilientStore.js';
import { ReadCache } from '../db/readCache.js';
import { PasswordService } from './password.service.js';
import { AuditService } from './audit.service.js';
import { EmailService } from './email.service.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  UnauthorizedError,
} from '../utils/errors.js';
import { generateSecureToken, hashToken } from '../utils/tokens.js';
import {
  createSignedActionToken,
  decryptSecret,
  encryptSecret,
  verifySignedActionToken,
} from '../crypto/encryption.js';
import {
  buildOtpAuthUri,
  generateTotpQrDataUrl,
  generateTotpSecret,
  verifyTotpCode,
} from '../crypto/totp.js';
import { logDevAuthOtp } from '../utils/devOtpLogger.js';
import { issueAccountActionOtp, verifyAccountActionOtp } from '../utils/accountOtp.js';
import { logger } from '../utils/logger.js';

const MAX_OTP_ATTEMPTS = 5;

function superAdminOtpKey(email: string): string {
  return `superadmin:${email.toLowerCase().trim()}`;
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

export const SUPERADMIN_PERMISSIONS: Record<SuperAdminRole, string[]> = {
  VIEWER: [
    'admin:stats:read',
    'admin:users:read',
    'admin:orgs:read',
    'admin:apps:read',
    'admin:clients:read',
    'admin:sessions:read',
    'admin:audit:read',
    'admin:superadmins:read',
  ],
  MANAGER: [
    'admin:stats:read',
    'admin:users:read',
    'admin:orgs:read',
    'admin:apps:read',
    'admin:clients:read',
    'admin:sessions:read',
    'admin:audit:read',
    'admin:superadmins:read',
    'admin:users:manage',
    'admin:orgs:manage',
    'admin:clients:manage',
    'admin:db:sync',
  ],
  SUPERADMIN: [
    'admin:stats:read',
    'admin:users:read',
    'admin:orgs:read',
    'admin:apps:read',
    'admin:clients:read',
    'admin:sessions:read',
    'admin:audit:read',
    'admin:superadmins:read',
    'admin:users:manage',
    'admin:orgs:manage',
    'admin:clients:manage',
    'admin:db:sync',
    'admin:superadmins:manage',
  ],
};

export interface SafeSuperAdmin {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: SuperAdminRole;
  status: UserStatus;
  totpEnabled: boolean;
  totpVerifiedAt: Date | null;
  createdById: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toSafeSuperAdmin(admin: SuperAdminUser): SafeSuperAdmin {
  return {
    id: admin.id,
    email: admin.email,
    firstName: admin.firstName,
    lastName: admin.lastName,
    role: admin.role,
    status: admin.status,
    totpEnabled: Boolean(admin.totpEnabled),
    totpVerifiedAt: admin.totpVerifiedAt ?? null,
    createdById: admin.createdById ?? null,
    lastLoginAt: admin.lastLoginAt ?? null,
    createdAt: admin.createdAt,
    updatedAt: admin.updatedAt,
  };
}

export class SuperAdminService {
  public static getCookieName(): string {
    return env.SUPERADMIN_SESSION_COOKIE_NAME || 'identityhub_superadmin_session';
  }

  public static getPermissions(role: SuperAdminRole): string[] {
    return SUPERADMIN_PERMISSIONS[role] ?? [];
  }

  public static hasAllPermissions(granted: string[], required: string[]): boolean {
    if (required.length === 0) return true;
    return required.every((p) => granted.includes(p));
  }

  public static setSessionCookie(res: Response, rawToken: string): void {
    res.cookie(this.getCookieName(), rawToken, {
      httpOnly: env.COOKIE_HTTP_ONLY,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      domain: env.COOKIE_DOMAIN || undefined,
      path: env.COOKIE_PATH,
      maxAge: env.SESSION_TTL_SECONDS * 1000,
    });
  }

  public static clearSessionCookie(res: Response): void {
    res.clearCookie(this.getCookieName(), {
      httpOnly: env.COOKIE_HTTP_ONLY,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      domain: env.COOKIE_DOMAIN || undefined,
      path: env.COOKIE_PATH,
    });
  }

  private static async issueSession(
    record: SuperAdminUser,
    method: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ superAdmin: SafeSuperAdmin; rawToken: string; session: SuperAdminSession }> {
    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_SECONDS * 1000);
    const now = new Date();

    const [session, updated] = await Promise.all([
      ResilientStore.superAdminSessions.create({
        superAdminId: record.id,
        tokenHash,
        expiresAt,
        ipAddress: ipAddress ?? null,
        userAgent: userAgent ?? null,
      }),
      ResilientStore.superAdmins.update(record.id, { lastLoginAt: now }),
    ]);

    ReadCache.set(
      'superadmin_sessions',
      `token:${tokenHash}`,
      { session, superAdmin: updated },
      10_000
    );

    await AuditService.logEvent({
      actorSuperAdminId: updated.id,
      action: 'SUPERADMIN_LOGIN_SUCCESS',
      resourceType: 'SUPERADMIN',
      resourceId: updated.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { email: updated.email, role: updated.role, method },
    });

    return {
      superAdmin: toSafeSuperAdmin(updated),
      rawToken,
      session,
    };
  }

  public static async validateSession(
    rawToken: string
  ): Promise<{ session: SuperAdminSession; superAdmin: SuperAdminUser } | null> {
    if (!rawToken) return null;

    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const found = await ResilientStore.superAdminSessions.findByTokenHashWithSuperAdmin(tokenHash);
    if (!found) return null;

    const { session, superAdmin } = found;
    if (session.revokedAt !== null) return null;
    if (new Date(session.expiresAt) <= now) return null;

    const idleLimit = env.SESSION_IDLE_TIMEOUT_SECONDS * 1000;
    const elapsed = now.getTime() - new Date(session.lastActiveAt).getTime();
    if (elapsed > idleLimit) {
      await ResilientStore.superAdminSessions.updateById(session.id, { revokedAt: now });
      return null;
    }

    if (superAdmin.status === 'SUSPENDED') {
      return null;
    }

    if (elapsed > 60 * 1000) {
      void ResilientStore.superAdminSessions.updateById(session.id, { lastActiveAt: now });
    }

    return { session, superAdmin };
  }

  public static async login(
    emailInput: string,
    password: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<
    | { requiresTotp: false; superAdmin: SafeSuperAdmin; rawToken: string; session: SuperAdminSession }
    | { requiresTotp: true; mfaToken: string; superAdmin: SafeSuperAdmin }
  > {
    const email = emailInput.toLowerCase().trim();
    const record = await ResilientStore.superAdmins.findByEmail(email);

    if (!record) {
      await AuditService.logEvent({
        action: 'SUPERADMIN_LOGIN_FAILED',
        resourceType: 'SUPERADMIN',
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { email, reason: 'NOT_FOUND' },
      });
      throw new UnauthorizedError('Invalid superadmin email or password.', 'INVALID_CREDENTIALS');
    }

    if (record.status === 'SUSPENDED') {
      await AuditService.logEvent({
        actorSuperAdminId: record.id,
        action: 'SUPERADMIN_LOGIN_FAILED',
        resourceType: 'SUPERADMIN',
        resourceId: record.id,
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { email, reason: 'ACCOUNT_SUSPENDED' },
      });
      throw new ForbiddenError('Your superadmin account has been suspended.', 'ACCOUNT_SUSPENDED');
    }

    const valid = await PasswordService.verifyPassword(record.passwordHash, password);
    if (!valid) {
      await AuditService.logEvent({
        actorSuperAdminId: record.id,
        action: 'SUPERADMIN_LOGIN_FAILED',
        resourceType: 'SUPERADMIN',
        resourceId: record.id,
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { email, reason: 'INVALID_PASSWORD' },
      });
      throw new UnauthorizedError('Invalid superadmin email or password.', 'INVALID_CREDENTIALS');
    }

    if (record.totpEnabled && record.totpSecretEncrypted) {
      const mfaToken = createSignedActionToken(record.id, 'superadmin-totp-mfa', 5 * 60);
      await AuditService.logEvent({
        actorSuperAdminId: record.id,
        action: 'SUPERADMIN_LOGIN_TOTP_CHALLENGE',
        resourceType: 'SUPERADMIN',
        resourceId: record.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
        metadata: { email: record.email, method: 'PASSWORD' },
      });
      return {
        requiresTotp: true,
        mfaToken,
        superAdmin: toSafeSuperAdmin(record),
      };
    }

    const issued = await this.issueSession(record, 'PASSWORD', ipAddress, userAgent);
    return { requiresTotp: false, ...issued };
  }

  public static async sendLoginOtp(
    emailInput: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ success: boolean; message: string }> {
    const email = emailInput.toLowerCase().trim();
    const record = await ResilientStore.superAdmins.findByEmail(email);

    if (record && record.status === 'SUSPENDED') {
      throw new ForbiddenError('Your superadmin account has been suspended.', 'ACCOUNT_SUSPENDED');
    }

    if (record) {
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
      await ResilientStore.loginOtps.invalidateAndCreate(
        superAdminOtpKey(email),
        hashToken(code),
        expiresAt
      );

      logDevAuthOtp({
        purpose: 'SUPERADMIN_LOGIN_OTP',
        email,
        code,
        expiresAt,
      });

      void EmailService.sendOtpLoginEmail(
        email,
        `${record.firstName} ${record.lastName}`,
        code
      ).catch(() => {});

      await AuditService.logEvent({
        actorSuperAdminId: record.id,
        action: 'SUPERADMIN_LOGIN_OTP_REQUESTED',
        resourceType: 'SUPERADMIN',
        resourceId: record.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
        metadata: { email },
      });
    }

    return {
      success: true,
      message: `If an active superadmin account exists for ${email}, a 6-digit login code has been dispatched.`,
    };
  }

  public static async verifyLoginOtp(
    emailInput: string,
    code: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<
    | { requiresTotp: false; superAdmin: SafeSuperAdmin; rawToken: string; session: SuperAdminSession }
    | { requiresTotp: true; mfaToken: string; superAdmin: SafeSuperAdmin }
  > {
    const email = emailInput.toLowerCase().trim();
    const scopedEmail = superAdminOtpKey(email);
    const otpRecord = await ResilientStore.loginOtps.findLatestUnusedForEmail(scopedEmail);

    if (!otpRecord) {
      throw new UnauthorizedError('Invalid or unrecognized login code.', 'INVALID_OTP');
    }

    if (new Date(otpRecord.expiresAt) <= new Date()) {
      throw new UnauthorizedError('Login code has expired. Please request a new code.', 'OTP_EXPIRED');
    }

    if ((otpRecord.attempts ?? 0) >= MAX_OTP_ATTEMPTS) {
      await ResilientStore.loginOtps.markUsed(otpRecord.id);
      throw new RateLimitError('Maximum OTP attempts exceeded. Request a new code.', 'OTP_ATTEMPTS_EXCEEDED');
    }

    if (otpRecord.codeHash !== hashToken(code.trim())) {
      const nextAttempts = (otpRecord.attempts ?? 0) + 1;
      await ResilientStore.loginOtps.incrementAttempts(
        otpRecord.id,
        nextAttempts,
        nextAttempts >= MAX_OTP_ATTEMPTS
      );
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        throw new RateLimitError('Maximum OTP attempts exceeded. Request a new code.', 'OTP_ATTEMPTS_EXCEEDED');
      }
      throw new UnauthorizedError('Invalid or unrecognized login code.', 'INVALID_OTP');
    }

    await ResilientStore.loginOtps.markUsed(otpRecord.id);

    const record = await ResilientStore.superAdmins.findByEmail(email);
    if (!record) {
      throw new UnauthorizedError('Superadmin directory account not found.', 'INVALID_CREDENTIALS');
    }
    if (record.status === 'SUSPENDED') {
      throw new ForbiddenError('Your superadmin account has been suspended.', 'ACCOUNT_SUSPENDED');
    }

    if (record.totpEnabled && record.totpSecretEncrypted) {
      const mfaToken = createSignedActionToken(record.id, 'superadmin-totp-mfa', 5 * 60);
      await AuditService.logEvent({
        actorSuperAdminId: record.id,
        action: 'SUPERADMIN_LOGIN_TOTP_CHALLENGE',
        resourceType: 'SUPERADMIN',
        resourceId: record.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
        metadata: { email: record.email, method: 'EMAIL_OTP' },
      });
      return {
        requiresTotp: true,
        mfaToken,
        superAdmin: toSafeSuperAdmin(record),
      };
    }

    const issued = await this.issueSession(record, 'EMAIL_OTP', ipAddress, userAgent);
    return { requiresTotp: false, ...issued };
  }

  public static async beginTotpSetup(
    superAdminId: string,
    ipAddress?: string,
    userAgent?: string
  ) {
    const admin = await ResilientStore.superAdmins.findById(superAdminId);
    if (!admin) {
      throw new NotFoundError('Superadmin account not found.', 'SUPERADMIN_NOT_FOUND');
    }

    const secret = generateTotpSecret();
    const pendingEncrypted = encryptSecret(secret);
    await ResilientStore.superAdmins.update(admin.id, {
      totpPendingSecretEncrypted: pendingEncrypted,
    });

    const issuer = `${env.MFA_ISSUER || 'IdentityHub'} Superadmin`;
    const otpauthUrl = buildOtpAuthUri({
      email: admin.email,
      secret,
      issuer,
      digits: env.MFA_DIGITS,
      period: env.MFA_PERIOD,
    });
    const qrCodeDataUrl = await generateTotpQrDataUrl(otpauthUrl);

    await AuditService.logEvent({
      actorSuperAdminId: admin.id,
      action: 'SUPERADMIN_TOTP_SETUP_INITIATED',
      resourceType: 'SUPERADMIN',
      resourceId: admin.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    return {
      secret,
      otpauthUrl,
      qrCodeDataUrl,
      issuer,
      digits: env.MFA_DIGITS,
      period: env.MFA_PERIOD,
    };
  }

  public static async confirmTotpSetup(
    superAdminId: string,
    code: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ superAdmin: SafeSuperAdmin; recoveryCodes: string[] }> {
    const admin = await ResilientStore.superAdmins.findById(superAdminId);
    if (!admin) {
      throw new NotFoundError('Superadmin account not found.', 'SUPERADMIN_NOT_FOUND');
    }
    if (!admin.totpPendingSecretEncrypted) {
      throw new BadRequestError(
        'No pending authenticator setup found. Generate a new QR code first.',
        'TOTP_SETUP_NOT_PENDING'
      );
    }

    const secret = decryptSecret(admin.totpPendingSecretEncrypted);
    const { valid, step } = verifyTotpCode(secret, code);
    if (!valid || step === null) {
      throw new UnauthorizedError('Invalid authenticator code. Please try again.', 'INVALID_TOTP');
    }

    const recoveryCodes = generateRecoveryCodeList(8);
    const recoveryCodeHashes = recoveryCodes.map((c) => hashToken(c));

    const updated = await ResilientStore.superAdmins.update(admin.id, {
      totpEnabled: true,
      totpSecretEncrypted: admin.totpPendingSecretEncrypted,
      totpPendingSecretEncrypted: null,
      totpVerifiedAt: new Date(),
      totpLastUsedStep: step,
      recoveryCodeHashes,
    });

    await AuditService.logEvent({
      actorSuperAdminId: admin.id,
      action: 'SUPERADMIN_TOTP_ENABLED',
      resourceType: 'SUPERADMIN',
      resourceId: admin.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    return { superAdmin: toSafeSuperAdmin(updated), recoveryCodes };
  }

  public static async disableTotp(
    superAdminId: string,
    verification: { password?: string; code?: string },
    ipAddress?: string,
    userAgent?: string
  ): Promise<SafeSuperAdmin> {
    const admin = await ResilientStore.superAdmins.findById(superAdminId);
    if (!admin) {
      throw new NotFoundError('Superadmin account not found.', 'SUPERADMIN_NOT_FOUND');
    }

    let verified = false;
    if (verification.password) {
      verified = await PasswordService.verifyPassword(admin.passwordHash, verification.password);
    }
    if (!verified && verification.code && admin.totpSecretEncrypted) {
      const secret = decryptSecret(admin.totpSecretEncrypted);
      const { valid } = verifyTotpCode(secret, verification.code);
      verified = valid;
    }
    if (!verified) {
      throw new UnauthorizedError(
        'Invalid password or authenticator code provided.',
        'INVALID_CREDENTIALS'
      );
    }

    const updated = await ResilientStore.superAdmins.update(admin.id, {
      totpEnabled: false,
      totpSecretEncrypted: null,
      totpPendingSecretEncrypted: null,
      totpVerifiedAt: null,
      totpLastUsedStep: null,
      recoveryCodeHashes: [],
    });

    await AuditService.logEvent({
      actorSuperAdminId: admin.id,
      action: 'SUPERADMIN_TOTP_DISABLED',
      resourceType: 'SUPERADMIN',
      resourceId: admin.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    return toSafeSuperAdmin(updated);
  }

  private static async verifyTotpOrRecovery(
    admin: SuperAdminUser,
    code: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<SuperAdminUser> {
    if (!admin.totpEnabled || !admin.totpSecretEncrypted) {
      throw new UnauthorizedError(
        'Authenticator app is not enabled for this superadmin account.',
        'TOTP_NOT_ENABLED'
      );
    }

    const trimmed = code.trim();
    const isSixDigit = /^\d{6}$/.test(trimmed);

    if (isSixDigit) {
      const secret = decryptSecret(admin.totpSecretEncrypted);
      const { valid, step } = verifyTotpCode(secret, trimmed);
      if (!valid || step === null) {
        await AuditService.logEvent({
          actorSuperAdminId: admin.id,
          action: 'SUPERADMIN_LOGIN_TOTP_FAILED',
          resourceType: 'SUPERADMIN',
          resourceId: admin.id,
          status: 'FAILURE',
          ipAddress,
          userAgent,
        });
        throw new UnauthorizedError('Invalid authenticator code.', 'INVALID_TOTP');
      }
      if (admin.totpLastUsedStep !== null && step <= admin.totpLastUsedStep) {
        throw new UnauthorizedError(
          'This authenticator code has already been used. Wait for the next 30-second code.',
          'TOTP_REPLAYED'
        );
      }

      return ResilientStore.superAdmins.update(admin.id, { totpLastUsedStep: step });
    }

    const normalized = normalizeRecoveryCode(trimmed);
    const codeHash = hashToken(normalized);
    const existingHashes = admin.recoveryCodeHashes || [];
    const idx = existingHashes.indexOf(codeHash);
    if (idx === -1) {
      throw new UnauthorizedError('Invalid recovery code.', 'INVALID_RECOVERY_CODE');
    }

    const remaining = existingHashes.filter((_, i) => i !== idx);
    return ResilientStore.superAdmins.update(admin.id, { recoveryCodeHashes: remaining });
  }

  public static async verifyTotpLogin(
    emailInput: string,
    code: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ superAdmin: SafeSuperAdmin; rawToken: string; session: SuperAdminSession }> {
    const email = emailInput.toLowerCase().trim();
    const record = await ResilientStore.superAdmins.findByEmail(email);

    if (!record) {
      throw new UnauthorizedError('Invalid authenticator code or superadmin account.', 'INVALID_TOTP');
    }
    if (record.status === 'SUSPENDED') {
      throw new ForbiddenError('Your superadmin account has been suspended.', 'ACCOUNT_SUSPENDED');
    }

    const verified = await this.verifyTotpOrRecovery(record, code, ipAddress, userAgent);
    return this.issueSession(verified, 'TOTP', ipAddress, userAgent);
  }

  public static async completeTotpChallenge(
    mfaToken: string,
    code: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ superAdmin: SafeSuperAdmin; rawToken: string; session: SuperAdminSession }> {
    const payload = verifySignedActionToken(mfaToken, 'superadmin-totp-mfa');
    if (!payload) {
      throw new UnauthorizedError(
        'Your verification session expired. Please sign in again.',
        'INVALID_MFA_TOKEN'
      );
    }

    const record = await ResilientStore.superAdmins.findById(payload.userId);
    if (!record) {
      throw new UnauthorizedError('Invalid verification session.', 'INVALID_MFA_TOKEN');
    }
    if (record.status === 'SUSPENDED') {
      throw new ForbiddenError('Your superadmin account has been suspended.', 'ACCOUNT_SUSPENDED');
    }

    const verified = await this.verifyTotpOrRecovery(record, code, ipAddress, userAgent);
    return this.issueSession(verified, 'MFA_CHALLENGE', ipAddress, userAgent);
  }

  public static async requestPasswordReset(
    emailInput: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ success: boolean; message: string }> {
    const email = emailInput.toLowerCase().trim();
    const record = await ResilientStore.superAdmins.findByEmail(email);

    if (record && record.status === 'ACTIVE') {
      const rawToken = generateSecureToken(32);
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

      await ResilientStore.superAdminPasswordResetTokens.invalidateAndCreate(
        record.id,
        tokenHash,
        expiresAt
      );

      const adminBase = (env.ADMIN_CONSOLE_URL || 'http://localhost:3000').replace(/\/$/, '');
      const resetUrl = `${adminBase}/reset-password?token=${rawToken}`;

      if (env.NODE_ENV !== 'production') {
        logger.info(`[Superadmin Password Reset URL for ${record.email}]: ${resetUrl}`);
      }

      void EmailService.sendPasswordResetEmail(
        record.email,
        `${record.firstName} ${record.lastName}`,
        resetUrl
      ).catch(() => {});

      await AuditService.logEvent({
        actorSuperAdminId: record.id,
        action: 'SUPERADMIN_PASSWORD_RESET_REQUESTED',
        resourceType: 'SUPERADMIN',
        resourceId: record.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
      });
    }

    return {
      success: true,
      message:
        'If the email matches an active superadmin account, a password reset link has been dispatched.',
    };
  }

  public static async resetPassword(
    rawToken: string,
    newPassword: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ success: boolean; message: string }> {
    if (!rawToken) {
      throw new BadRequestError('Password reset token is required', 'INVALID_TOKEN');
    }

    const tokenHash = hashToken(rawToken);
    const tokenRecord =
      await ResilientStore.superAdminPasswordResetTokens.findByTokenHashWithSuperAdmin(tokenHash);

    if (!tokenRecord) {
      throw new BadRequestError('Invalid or unrecognized password reset token', 'INVALID_TOKEN');
    }
    if (tokenRecord.usedAt !== null) {
      throw new BadRequestError('This password reset link has already been used', 'TOKEN_ALREADY_USED');
    }
    if (new Date(tokenRecord.expiresAt) <= new Date()) {
      throw new BadRequestError('This password reset link has expired.', 'TOKEN_EXPIRED');
    }

    const newPasswordHash = await PasswordService.hashPassword(newPassword);

    await ResilientStore.superAdminPasswordResetTokens.markUsed(tokenRecord.id);
    await Promise.all([
      ResilientStore.superAdmins.update(tokenRecord.superAdminId, {
        passwordHash: newPasswordHash,
      }),
      ResilientStore.superAdminSessions.revokeAllForSuperAdmin(tokenRecord.superAdminId),
    ]);

    await AuditService.logEvent({
      actorSuperAdminId: tokenRecord.superAdminId,
      action: 'SUPERADMIN_PASSWORD_RESET_COMPLETED',
      resourceType: 'SUPERADMIN',
      resourceId: tokenRecord.superAdminId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    void EmailService.sendPasswordChangedEmail(
      tokenRecord.superAdmin.email,
      `${tokenRecord.superAdmin.firstName} ${tokenRecord.superAdmin.lastName}`,
      { timestamp: new Date(), ipAddress, userAgent }
    ).catch(() => {});

    return {
      success: true,
      message: 'Superadmin password reset successfully. Please sign in with your new password.',
    };
  }

  public static async sendOwnEmailChangeOtp(
    superAdminId: string,
    newEmailInput: string,
    currentPassword: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ success: boolean; message: string }> {
    const actor = await ResilientStore.superAdmins.findById(superAdminId);
    if (!actor) {
      throw new NotFoundError('Superadmin account not found.', 'SUPERADMIN_NOT_FOUND');
    }

    const validPw = await PasswordService.verifyPassword(actor.passwordHash, currentPassword);
    if (!validPw) {
      throw new UnauthorizedError('Current password is incorrect.', 'INVALID_CREDENTIALS');
    }

    const nextEmail = newEmailInput.toLowerCase().trim();
    if (nextEmail === actor.email) {
      throw new BadRequestError('New email address must differ from your current email.', 'SAME_EMAIL');
    }

    const existing = await ResilientStore.superAdmins.findByEmail(nextEmail);
    if (existing && existing.id !== actor.id) {
      throw new ConflictError('Another superadmin directory account already uses this email.', 'EMAIL_EXISTS');
    }

    await issueAccountActionOtp({
      otpKey: `sa-email-change:${actor.id}:${nextEmail}`,
      targetEmail: nextEmail,
      recipientName: `${actor.firstName} ${actor.lastName}`,
      devPurpose: 'SUPERADMIN_EMAIL_CHANGE_OTP',
      auditAction: 'SUPERADMIN_EMAIL_CHANGE_OTP_SENT',
      resourceType: 'SUPERADMIN',
      resourceId: actor.id,
      actorSuperAdminId: actor.id,
      ipAddress,
      userAgent,
    });

    return {
      success: true,
      message: `Sent a 6-digit verification OTP to ${nextEmail}.`,
    };
  }

  public static async changeOwnEmail(
    superAdminId: string,
    newEmailInput: string,
    currentPassword: string,
    otpCode: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<SafeSuperAdmin> {
    const actor = await ResilientStore.superAdmins.findById(superAdminId);
    if (!actor) {
      throw new NotFoundError('Superadmin account not found.', 'SUPERADMIN_NOT_FOUND');
    }

    const validPw = await PasswordService.verifyPassword(actor.passwordHash, currentPassword);
    if (!validPw) {
      throw new UnauthorizedError('Current password is incorrect.', 'INVALID_CREDENTIALS');
    }

    const nextEmail = newEmailInput.toLowerCase().trim();
    if (nextEmail === actor.email) {
      return toSafeSuperAdmin(actor);
    }

    const existing = await ResilientStore.superAdmins.findByEmail(nextEmail);
    if (existing && existing.id !== actor.id) {
      throw new ConflictError('Another superadmin directory account already uses this email.', 'EMAIL_EXISTS');
    }

    await verifyAccountActionOtp({
      otpKey: `sa-email-change:${actor.id}:${nextEmail}`,
      code: otpCode,
      auditFailureAction: 'SUPERADMIN_EMAIL_CHANGE_OTP_FAILED',
      resourceType: 'SUPERADMIN',
      resourceId: actor.id,
      actorSuperAdminId: actor.id,
      ipAddress,
      userAgent,
    });

    const updated = await ResilientStore.superAdmins.update(actor.id, { email: nextEmail });

    await AuditService.logEvent({
      actorSuperAdminId: actor.id,
      action: 'SUPERADMIN_EMAIL_CHANGED',
      resourceType: 'SUPERADMIN',
      resourceId: actor.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { previousEmail: actor.email, newEmail: nextEmail },
    });

    void EmailService.sendSecurityNotificationEmail(
      actor.email,
      `${actor.firstName} ${actor.lastName}`,
      { action: `Superadmin email changed to ${nextEmail}`, timestamp: new Date(), ipAddress, userAgent }
    ).catch(() => {});

    return toSafeSuperAdmin(updated);
  }

  public static async sendOwnPasswordChangeOtp(
    superAdminId: string,
    currentPassword: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ success: boolean; message: string }> {
    const actor = await ResilientStore.superAdmins.findById(superAdminId);
    if (!actor) {
      throw new NotFoundError('Superadmin account not found.', 'SUPERADMIN_NOT_FOUND');
    }

    const validPw = await PasswordService.verifyPassword(actor.passwordHash, currentPassword);
    if (!validPw) {
      throw new UnauthorizedError('Current password is incorrect.', 'INVALID_CREDENTIALS');
    }

    await issueAccountActionOtp({
      otpKey: `sa-password-change:${actor.id}`,
      targetEmail: actor.email,
      recipientName: `${actor.firstName} ${actor.lastName}`,
      devPurpose: 'SUPERADMIN_PASSWORD_CHANGE_OTP',
      auditAction: 'SUPERADMIN_PASSWORD_CHANGE_OTP_SENT',
      resourceType: 'SUPERADMIN',
      resourceId: actor.id,
      actorSuperAdminId: actor.id,
      ipAddress,
      userAgent,
    });

    return {
      success: true,
      message: `Sent a 6-digit verification OTP to ${actor.email}.`,
    };
  }

  public static async changeOwnPassword(
    superAdminId: string,
    currentPassword: string,
    newPassword: string,
    otpCode: string,
    currentSessionId?: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ success: boolean; message: string }> {
    const actor = await ResilientStore.superAdmins.findById(superAdminId);
    if (!actor) {
      throw new NotFoundError('Superadmin account not found.', 'SUPERADMIN_NOT_FOUND');
    }

    const validPw = await PasswordService.verifyPassword(actor.passwordHash, currentPassword);
    if (!validPw) {
      throw new UnauthorizedError('Current password is incorrect.', 'INVALID_CREDENTIALS');
    }

    await verifyAccountActionOtp({
      otpKey: `sa-password-change:${actor.id}`,
      code: otpCode,
      auditFailureAction: 'SUPERADMIN_PASSWORD_CHANGE_OTP_FAILED',
      resourceType: 'SUPERADMIN',
      resourceId: actor.id,
      actorSuperAdminId: actor.id,
      ipAddress,
      userAgent,
    });

    const newPasswordHash = await PasswordService.hashPassword(newPassword);
    await Promise.all([
      ResilientStore.superAdmins.update(actor.id, { passwordHash: newPasswordHash }),
      ResilientStore.superAdminSessions.revokeAllForSuperAdmin(actor.id, currentSessionId),
    ]);

    await AuditService.logEvent({
      actorSuperAdminId: actor.id,
      action: 'SUPERADMIN_PASSWORD_CHANGED',
      resourceType: 'SUPERADMIN',
      resourceId: actor.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    void EmailService.sendPasswordChangedEmail(
      actor.email,
      `${actor.firstName} ${actor.lastName}`,
      { timestamp: new Date(), ipAddress, userAgent }
    ).catch(() => {});

    return {
      success: true,
      message: 'Superadmin password verified and updated successfully. Other portal sessions were signed out.',
    };
  }

  public static async updateEmailBySuperAdmin(
    actor: SuperAdminUser,
    targetId: string,
    newEmailInput: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<SafeSuperAdmin> {
    const target = await ResilientStore.superAdmins.findById(targetId);
    if (!target) {
      throw new NotFoundError('Superadmin directory account not found.', 'SUPERADMIN_NOT_FOUND');
    }

    const nextEmail = newEmailInput.toLowerCase().trim();
    if (nextEmail === target.email) {
      return toSafeSuperAdmin(target);
    }

    const existing = await ResilientStore.superAdmins.findByEmail(nextEmail);
    if (existing && existing.id !== target.id) {
      throw new ConflictError('Another superadmin directory account already uses this email.', 'EMAIL_EXISTS');
    }

    const updated = await ResilientStore.superAdmins.update(target.id, { email: nextEmail });

    await AuditService.logEvent({
      actorSuperAdminId: actor.id,
      action: 'SUPERADMIN_EMAIL_UPDATED',
      resourceType: 'SUPERADMIN',
      resourceId: target.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { previousEmail: target.email, newEmail: nextEmail },
    });

    return toSafeSuperAdmin(updated);
  }

  public static async logout(
    rawToken: string | undefined,
    actorId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<void> {
    if (rawToken) {
      await ResilientStore.superAdminSessions.revokeByTokenHash(hashToken(rawToken));
    }

    await AuditService.logEvent({
      actorSuperAdminId: actorId,
      action: 'SUPERADMIN_LOGOUT',
      resourceType: 'SUPERADMIN',
      resourceId: actorId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });
  }

  public static async listDirectory(): Promise<SafeSuperAdmin[]> {
    const list = await ResilientStore.superAdmins.listAll();
    return list.map(toSafeSuperAdmin);
  }

  public static async createAccount(
    actor: SuperAdminUser,
    input: {
      email: string;
      firstName: string;
      lastName: string;
      password: string;
      role: SuperAdminRole;
    },
    ipAddress?: string,
    userAgent?: string
  ): Promise<SafeSuperAdmin> {
    const email = input.email.toLowerCase().trim();
    const existing = await ResilientStore.superAdmins.findByEmail(email);
    if (existing) {
      throw new ConflictError(
        'A superadmin directory account with this email already exists.',
        'EMAIL_EXISTS'
      );
    }

    const passwordHash = await PasswordService.hashPassword(input.password);
    const created = await ResilientStore.superAdmins.create({
      email,
      passwordHash,
      firstName: input.firstName,
      lastName: input.lastName,
      role: input.role,
      status: 'ACTIVE',
      createdById: actor.id,
    });

    await AuditService.logEvent({
      actorSuperAdminId: actor.id,
      action: 'SUPERADMIN_CREATED',
      resourceType: 'SUPERADMIN',
      resourceId: created.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { targetEmail: created.email, role: created.role },
    });

    return toSafeSuperAdmin(created);
  }

  private static async countActiveSuperAdmins(): Promise<number> {
    const all = await ResilientStore.superAdmins.listAll();
    return all.filter((a) => a.role === 'SUPERADMIN' && a.status === 'ACTIVE').length;
  }

  public static async updateRole(
    actor: SuperAdminUser,
    targetId: string,
    role: SuperAdminRole,
    ipAddress?: string,
    userAgent?: string
  ): Promise<SafeSuperAdmin> {
    if (actor.id === targetId && role !== 'SUPERADMIN') {
      throw new BadRequestError(
        'You cannot demote your own active SUPERADMIN role.',
        'SELF_ROLE_CHANGE_FORBIDDEN'
      );
    }

    const target = await ResilientStore.superAdmins.findById(targetId);
    if (!target) {
      throw new NotFoundError('Superadmin directory account not found.', 'SUPERADMIN_NOT_FOUND');
    }

    if (target.role === 'SUPERADMIN' && target.status === 'ACTIVE' && role !== 'SUPERADMIN') {
      const activeCount = await this.countActiveSuperAdmins();
      if (activeCount <= 1) {
        throw new BadRequestError(
          'At least one active SUPERADMIN must remain in the directory.',
          'LAST_SUPERADMIN_PROTECTED'
        );
      }
    }

    const updated = await ResilientStore.superAdmins.update(targetId, { role });

    await AuditService.logEvent({
      actorSuperAdminId: actor.id,
      action: 'SUPERADMIN_ROLE_UPDATED',
      resourceType: 'SUPERADMIN',
      resourceId: updated.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { targetEmail: updated.email, previousRole: target.role, newRole: role },
    });

    return toSafeSuperAdmin(updated);
  }

  public static async updateStatus(
    actor: SuperAdminUser,
    targetId: string,
    status: UserStatus,
    ipAddress?: string,
    userAgent?: string
  ): Promise<SafeSuperAdmin> {
    if (actor.id === targetId && status === 'SUSPENDED') {
      throw new BadRequestError(
        'You cannot suspend your own superadmin account.',
        'SELF_SUSPENSION_FORBIDDEN'
      );
    }

    const target = await ResilientStore.superAdmins.findById(targetId);
    if (!target) {
      throw new NotFoundError('Superadmin directory account not found.', 'SUPERADMIN_NOT_FOUND');
    }

    if (target.role === 'SUPERADMIN' && target.status === 'ACTIVE' && status === 'SUSPENDED') {
      const activeCount = await this.countActiveSuperAdmins();
      if (activeCount <= 1) {
        throw new BadRequestError(
          'At least one active SUPERADMIN must remain active.',
          'LAST_SUPERADMIN_PROTECTED'
        );
      }
    }

    const updated = await ResilientStore.superAdmins.update(targetId, { status });
    if (status === 'SUSPENDED') {
      await ResilientStore.superAdminSessions.revokeAllForSuperAdmin(targetId);
    }

    await AuditService.logEvent({
      actorSuperAdminId: actor.id,
      action: status === 'SUSPENDED' ? 'SUPERADMIN_SUSPENDED' : 'SUPERADMIN_ACTIVATED',
      resourceType: 'SUPERADMIN',
      resourceId: updated.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { targetEmail: updated.email, status },
    });

    return toSafeSuperAdmin(updated);
  }

  public static async revokeSessions(
    actor: SuperAdminUser,
    targetId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ revokedCount: number }> {
    const target = await ResilientStore.superAdmins.findById(targetId);
    if (!target) {
      throw new NotFoundError('Superadmin directory account not found.', 'SUPERADMIN_NOT_FOUND');
    }

    const revokedCount = await ResilientStore.superAdminSessions.revokeAllForSuperAdmin(targetId);

    await AuditService.logEvent({
      actorSuperAdminId: actor.id,
      action: 'SUPERADMIN_SESSIONS_REVOKED',
      resourceType: 'SUPERADMIN',
      resourceId: target.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { targetEmail: target.email, revokedCount },
    });

    return { revokedCount };
  }

  public static async deleteAccount(
    actor: SuperAdminUser,
    targetId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<void> {
    if (actor.id === targetId) {
      throw new BadRequestError(
        'You cannot remove your own active superadmin account.',
        'SELF_DELETE_FORBIDDEN'
      );
    }

    const target = await ResilientStore.superAdmins.findById(targetId);
    if (!target) {
      throw new NotFoundError('Superadmin directory account not found.', 'SUPERADMIN_NOT_FOUND');
    }

    if (target.role === 'SUPERADMIN' && target.status === 'ACTIVE') {
      const activeCount = await this.countActiveSuperAdmins();
      if (activeCount <= 1) {
        throw new BadRequestError(
          'At least one active SUPERADMIN must remain in the directory.',
          'LAST_SUPERADMIN_PROTECTED'
        );
      }
    }

    await ResilientStore.superAdminSessions.revokeAllForSuperAdmin(targetId);
    await ResilientStore.superAdmins.delete(targetId);

    await AuditService.logEvent({
      actorSuperAdminId: actor.id,
      action: 'SUPERADMIN_DELETED',
      resourceType: 'SUPERADMIN',
      resourceId: targetId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { targetEmail: target.email, role: target.role },
    });
  }
}
