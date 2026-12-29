import { env } from '../config/env.js';
import { ResilientStore } from '../db/resilientStore.js';
import { generateSecureToken, hashToken } from '../utils/tokens.js';
import { BadRequestError } from '../utils/errors.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';
import { AuditService } from './audit.service.js';
import { EmailService } from './email.service.js';

export class PasswordResetService {
  public static async requestPasswordReset(
    email: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ success: boolean; message: string }> {
    const user = await ResilientStore.users.findByEmail(email.toLowerCase());

    if (user && user.status === 'ACTIVE') {
      const rawToken = generateSecureToken(32);
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

      await ResilientStore.passwordResetTokens.invalidateAndCreate(user.id, tokenHash, expiresAt);

      const resetUrl = `${env.PASSWORD_RESET_URL}?token=${rawToken}`;

      void EmailService.sendPasswordResetEmail(
        user.email,
        `${user.firstName} ${user.lastName}`,
        resetUrl
      ).catch(() => {});

      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'PASSWORD_RESET_REQUESTED',
        resourceType: 'USER',
        resourceId: user.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
      });
    }

    return {
      success: true,
      message: 'If the provided email corresponds to an active account, a password reset link has been dispatched.',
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
    const tokenRecord = await ResilientStore.passwordResetTokens.findByTokenHashWithUser(tokenHash);

    if (!tokenRecord) {
      throw new BadRequestError('Invalid or unrecognized password reset token', 'INVALID_TOKEN');
    }

    if (tokenRecord.usedAt !== null) {
      throw new BadRequestError('This password reset link has already been used', 'TOKEN_ALREADY_USED');
    }

    if (new Date(tokenRecord.expiresAt) <= new Date()) {
      throw new BadRequestError(
        'This password reset link has expired. Please request a new one.',
        'TOKEN_EXPIRED'
      );
    }

    const newPasswordHash = await PasswordService.hashPassword(newPassword);

    await ResilientStore.passwordResetTokens.markUsed(tokenRecord.id);
    await Promise.all([
      ResilientStore.users.update(tokenRecord.userId, { passwordHash: newPasswordHash }),
      SessionService.revokeAllUserSessions(tokenRecord.userId),
    ]);

    await AuditService.logEvent({
      actorUserId: tokenRecord.userId,
      action: 'PASSWORD_RESET_COMPLETED',
      resourceType: 'USER',
      resourceId: tokenRecord.userId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    void EmailService.sendPasswordChangedEmail(
      tokenRecord.user.email,
      `${tokenRecord.user.firstName} ${tokenRecord.user.lastName}`,
      {
        timestamp: new Date(),
        ipAddress,
        userAgent,
      }
    ).catch(() => {});

    return {
      success: true,
      message: 'Your password has been successfully reset. Please sign in with your new credentials.',
    };
  }
}
