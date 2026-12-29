import crypto from 'crypto';
import { ResilientStore } from '../db/resilientStore.js';
import { AuditService } from '../services/audit.service.js';
import { EmailService } from '../services/email.service.js';
import { logDevAuthOtp } from './devOtpLogger.js';
import { hashToken } from './tokens.js';
import { RateLimitError, UnauthorizedError } from './errors.js';

const MAX_ACCOUNT_OTP_ATTEMPTS = 5;
const ACCOUNT_OTP_TTL_MS = 10 * 60 * 1000;

export interface IssueAccountOtpParams {
  otpKey: string;
  targetEmail: string;
  recipientName: string;
  devPurpose: string;
  auditAction: string;
  resourceType: 'USER' | 'SUPERADMIN';
  resourceId: string;
  actorUserId?: string;
  actorSuperAdminId?: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface VerifyAccountOtpParams {
  otpKey: string;
  code: string;
  auditFailureAction: string;
  resourceType: 'USER' | 'SUPERADMIN';
  resourceId: string;
  actorUserId?: string;
  actorSuperAdminId?: string;
  ipAddress?: string;
  userAgent?: string;
}

/**
 * Generates, hashes, persists, and dispatches a single-use 6-digit OTP bound to an account change key.
 */
export async function issueAccountActionOtp(params: IssueAccountOtpParams): Promise<{
  expiresAt: Date;
}> {
  const code = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + ACCOUNT_OTP_TTL_MS);

  await ResilientStore.loginOtps.invalidateAndCreate(
    params.otpKey,
    hashToken(code),
    expiresAt
  );

  logDevAuthOtp({
    purpose: params.devPurpose,
    email: params.targetEmail,
    code,
    expiresAt,
  });

  void EmailService.sendOtpLoginEmail(
    params.targetEmail,
    params.recipientName,
    code
  ).catch(() => {});

  await AuditService.logEvent({
    actorUserId: params.actorUserId ?? null,
    actorSuperAdminId: params.actorSuperAdminId ?? null,
    action: params.auditAction,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    status: 'SUCCESS',
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    metadata: { targetEmail: params.targetEmail },
  });

  return { expiresAt };
}

/**
 * Validates an OTP against expiry, attempt limit (5), and hash equality, consuming it on success.
 */
export async function verifyAccountActionOtp(params: VerifyAccountOtpParams): Promise<void> {
  const record = await ResilientStore.loginOtps.findLatestUnusedForEmail(params.otpKey);
  if (!record) {
    await AuditService.logEvent({
      actorUserId: params.actorUserId ?? null,
      actorSuperAdminId: params.actorSuperAdminId ?? null,
      action: params.auditFailureAction,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      status: 'FAILURE',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: { reason: 'OTP_NOT_FOUND' },
    });
    throw new UnauthorizedError(
      'Invalid or missing verification code. Please request a new 6-digit OTP.',
      'INVALID_OTP'
    );
  }

  if (new Date(record.expiresAt) <= new Date()) {
    throw new UnauthorizedError(
      'Verification code has expired. Please request a new 6-digit OTP.',
      'OTP_EXPIRED'
    );
  }

  if ((record.attempts ?? 0) >= MAX_ACCOUNT_OTP_ATTEMPTS) {
    await ResilientStore.loginOtps.markUsed(record.id);
    throw new RateLimitError(
      'Maximum OTP attempts exceeded. Please request a new verification code.',
      'OTP_ATTEMPTS_EXCEEDED'
    );
  }

  if (record.codeHash !== hashToken(params.code.trim())) {
    const nextAttempts = (record.attempts ?? 0) + 1;
    await ResilientStore.loginOtps.incrementAttempts(
      record.id,
      nextAttempts,
      nextAttempts >= MAX_ACCOUNT_OTP_ATTEMPTS
    );
    await AuditService.logEvent({
      actorUserId: params.actorUserId ?? null,
      actorSuperAdminId: params.actorSuperAdminId ?? null,
      action: params.auditFailureAction,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      status: 'FAILURE',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: { reason: 'INVALID_OTP', attempts: nextAttempts },
    });
    if (nextAttempts >= MAX_ACCOUNT_OTP_ATTEMPTS) {
      throw new RateLimitError(
        'Maximum OTP attempts exceeded. Please request a new verification code.',
        'OTP_ATTEMPTS_EXCEEDED'
      );
    }
    throw new UnauthorizedError('Invalid verification code.', 'INVALID_OTP');
  }

  await ResilientStore.loginOtps.markUsed(record.id);
}
