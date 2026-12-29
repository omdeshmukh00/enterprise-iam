import { ResilientStore } from '../db/resilientStore.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';
import { AuditService } from './audit.service.js';
import { EmailService } from './email.service.js';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';
import { toSafeUser, SafeUser } from '../utils/helpers.js';
import { issueAccountActionOtp, verifyAccountActionOtp } from '../utils/accountOtp.js';
import { UserStatus, Role } from '@prisma/client';

export class UserService {
  public static async updateProfile(
    userId: string,
    data: { firstName?: string; lastName?: string; username?: string | null },
    ipAddress?: string,
    userAgent?: string
  ): Promise<SafeUser> {
    const user = await ResilientStore.users.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    if (data.username !== undefined && data.username !== null) {
      const normalized = data.username.trim().toLowerCase();
      if (normalized) {
        const existing = await ResilientStore.users.findByUsername(normalized);
        if (existing && existing.id !== userId) {
          throw new ConflictError('Username is already taken.', 'USERNAME_EXISTS');
        }
      }
    }

    const updated = await ResilientStore.users.update(userId, {
      ...(data.firstName !== undefined ? { firstName: data.firstName.trim() } : {}),
      ...(data.lastName !== undefined ? { lastName: data.lastName.trim() } : {}),
      ...(data.username !== undefined
        ? { username: data.username ? data.username.trim().toLowerCase() : null }
        : {}),
    });

    await AuditService.logEvent({
      actorUserId: userId,
      action: 'PROFILE_UPDATED',
      resourceType: 'USER',
      resourceId: userId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { fields: Object.keys(data) },
    });

    return toSafeUser(updated);
  }

  public static async sendEmailChangeOtp(
    userId: string,
    newEmailInput: string,
    currentPassword: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ success: boolean; message: string }> {
    const user = await ResilientStore.users.findById(userId);
    if (!user) throw new NotFoundError('User not found');

    const isValid = await PasswordService.verifyPassword(user.passwordHash, currentPassword);
    if (!isValid) {
      throw new BadRequestError('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
    }

    const nextEmail = newEmailInput.toLowerCase().trim();
    if (nextEmail === user.email) {
      throw new BadRequestError('New email address must differ from your current email.', 'SAME_EMAIL');
    }

    const existing = await ResilientStore.users.findByEmail(nextEmail);
    if (existing && existing.id !== userId) {
      throw new ConflictError('An account with this email already exists.', 'EMAIL_EXISTS');
    }

    await issueAccountActionOtp({
      otpKey: `user-email-change:${userId}:${nextEmail}`,
      targetEmail: nextEmail,
      recipientName: `${user.firstName} ${user.lastName}`,
      devPurpose: 'USER_EMAIL_CHANGE_OTP',
      auditAction: 'USER_EMAIL_CHANGE_OTP_SENT',
      resourceType: 'USER',
      resourceId: userId,
      actorUserId: userId,
      ipAddress,
      userAgent,
    });

    return {
      success: true,
      message: `Sent a 6-digit verification OTP to ${nextEmail}.`,
    };
  }

  public static async changeEmailWithOtp(
    userId: string,
    newEmailInput: string,
    currentPassword: string,
    otpCode: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ user: SafeUser; message: string }> {
    const user = await ResilientStore.users.findById(userId);
    if (!user) throw new NotFoundError('User not found');

    const isValid = await PasswordService.verifyPassword(user.passwordHash, currentPassword);
    if (!isValid) {
      throw new BadRequestError('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
    }

    const nextEmail = newEmailInput.toLowerCase().trim();
    if (nextEmail === user.email) {
      return { user: toSafeUser(user), message: 'Email address is already up to date.' };
    }

    const existing = await ResilientStore.users.findByEmail(nextEmail);
    if (existing && existing.id !== userId) {
      throw new ConflictError('An account with this email already exists.', 'EMAIL_EXISTS');
    }

    await verifyAccountActionOtp({
      otpKey: `user-email-change:${userId}:${nextEmail}`,
      code: otpCode,
      auditFailureAction: 'USER_EMAIL_CHANGE_OTP_FAILED',
      resourceType: 'USER',
      resourceId: userId,
      actorUserId: userId,
      ipAddress,
      userAgent,
    });

    const now = new Date();
    const updated = await ResilientStore.users.update(userId, {
      email: nextEmail,
      emailVerified: true,
      emailVerifiedAt: now,
    });

    await AuditService.logEvent({
      actorUserId: userId,
      action: 'USER_EMAIL_CHANGED',
      resourceType: 'USER',
      resourceId: userId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { previousEmail: user.email, newEmail: nextEmail },
    });

    void EmailService.sendSecurityNotificationEmail(
      user.email,
      `${user.firstName} ${user.lastName}`,
      { action: `Email address changed to ${nextEmail}`, timestamp: now, ipAddress, userAgent }
    ).catch(() => {});

    return {
      user: toSafeUser(updated),
      message: `Email address verified and updated to ${nextEmail}.`,
    };
  }

  public static async sendPasswordChangeOtp(
    userId: string,
    currentPassword: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ success: boolean; message: string }> {
    const user = await ResilientStore.users.findById(userId);
    if (!user) throw new NotFoundError('User not found');

    const isValid = await PasswordService.verifyPassword(user.passwordHash, currentPassword);
    if (!isValid) {
      throw new BadRequestError('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
    }

    await issueAccountActionOtp({
      otpKey: `user-password-change:${userId}`,
      targetEmail: user.email,
      recipientName: `${user.firstName} ${user.lastName}`,
      devPurpose: 'USER_PASSWORD_CHANGE_OTP',
      auditAction: 'USER_PASSWORD_CHANGE_OTP_SENT',
      resourceType: 'USER',
      resourceId: userId,
      actorUserId: userId,
      ipAddress,
      userAgent,
    });

    return {
      success: true,
      message: `Sent a 6-digit verification OTP to ${user.email}.`,
    };
  }

  public static async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    otpCode: string,
    currentSessionId?: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ success: boolean; message: string }> {
    const user = await ResilientStore.users.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    const isValid = await PasswordService.verifyPassword(user.passwordHash, currentPassword);
    if (!isValid) {
      throw new BadRequestError('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
    }

    await verifyAccountActionOtp({
      otpKey: `user-password-change:${userId}`,
      code: otpCode,
      auditFailureAction: 'USER_PASSWORD_CHANGE_OTP_FAILED',
      resourceType: 'USER',
      resourceId: userId,
      actorUserId: userId,
      ipAddress,
      userAgent,
    });

    const newPasswordHash = await PasswordService.hashPassword(newPassword);

    await ResilientStore.users.update(userId, { passwordHash: newPasswordHash });

    await SessionService.revokeAllUserSessions(userId, currentSessionId);

    await AuditService.logEvent({
      actorUserId: userId,
      action: 'PASSWORD_CHANGED',
      resourceType: 'USER',
      resourceId: userId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    void EmailService.sendPasswordChangedEmail(
      user.email,
      `${user.firstName} ${user.lastName}`,
      {
        timestamp: new Date(),
        ipAddress,
        userAgent,
      }
    ).catch(() => {});

    return {
      success: true,
      message: 'Password updated successfully. All other sessions have been logged out.',
    };
  }

  public static async listUsers(options?: {
    limit?: number;
    offset?: number;
    search?: string;
    status?: UserStatus;
  }) {
    const limit = options?.limit ?? 50;
    const offset = options?.offset ?? 0;

    const { users, total } = await ResilientStore.users.listAll({
      limit,
      offset,
      search: options?.search,
      status: options?.status,
    });

    return {
      users: users.map(toSafeUser),
      total,
      limit,
      offset,
    };
  }

  public static async getUserDetails(userId: string) {
    const user = await ResilientStore.users.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    const [sessions, activity] = await Promise.all([
      SessionService.getUserSessions(userId),
      AuditService.getUserActivity(userId, 30),
    ]);

    return {
      user: toSafeUser(user),
      sessions,
      activity,
    };
  }

  public static async updateUserStatus(
    userId: string,
    status: UserStatus,
    adminUserId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<SafeUser> {
    const user = await ResilientStore.users.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    const updated = await ResilientStore.users.update(userId, { status });

    if (status === 'SUSPENDED') {
      await SessionService.revokeAllUserSessions(userId);
    }

    const action = status === 'SUSPENDED' ? 'ADMIN_USER_SUSPENDED' : 'ADMIN_USER_ACTIVATED';

    await AuditService.logEvent({
      actorSuperAdminId: adminUserId,
      action,
      resourceType: 'USER',
      resourceId: userId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { targetEmail: user.email, previousStatus: user.status, newStatus: status },
    });

    return toSafeUser(updated);
  }

  public static async updateUserRole(
    userId: string,
    role: Role,
    adminUserId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<SafeUser> {
    if (userId === adminUserId && role !== 'ADMIN') {
      throw new BadRequestError(
        'You cannot demote your own administrator account.',
        'SELF_ROLE_DEMOTION_FORBIDDEN'
      );
    }

    const user = await ResilientStore.users.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    const updated = await ResilientStore.users.update(userId, { role });

    await AuditService.logEvent({
      actorSuperAdminId: adminUserId,
      action: 'ADMIN_USER_ROLE_UPDATED',
      resourceType: 'USER',
      resourceId: userId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { targetEmail: user.email, previousRole: user.role, newRole: role },
    });

    return toSafeUser(updated);
  }

  public static async revokeUserSessionsAdmin(
    userId: string,
    adminUserId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ revokedCount: number }> {
    const user = await ResilientStore.users.findById(userId);
    if (!user) {
      throw new NotFoundError('User not found');
    }

    const revokedCount = await SessionService.revokeAllUserSessions(userId);

    await AuditService.logEvent({
      actorSuperAdminId: adminUserId,
      action: 'ADMIN_SESSIONS_REVOKED',
      resourceType: 'USER',
      resourceId: userId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { targetEmail: user.email, revokedCount },
    });

    return { revokedCount };
  }

  public static async getAdminStats() {
    const [counts, logsResult] = await Promise.all([
      ResilientStore.users.getCounts(),
      ResilientStore.auditLogs.findAdminLogs({ limit: 15 }),
    ]);

    return {
      ...counts,
      recentAuditLogs: logsResult.logs,
    };
  }
}
