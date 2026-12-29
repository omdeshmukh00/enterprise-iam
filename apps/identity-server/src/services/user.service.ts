import { ResilientStore } from '../db/resilientStore.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';
import { AuditService } from './audit.service.js';
import { EmailService } from './email.service.js';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';
import { toSafeUser, SafeUser } from '../utils/helpers.js';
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

  public static async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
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

    await EmailService.sendPasswordChangedEmail(
      user.email,
      `${user.firstName} ${user.lastName}`,
      {
        timestamp: new Date(),
        ipAddress,
        userAgent,
      }
    );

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
