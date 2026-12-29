import { Response } from 'express';
import { SuperAdminRole, SuperAdminSession, SuperAdminUser, UserStatus } from '@prisma/client';
import { env } from '../config/env.js';
import { ResilientStore } from '../db/resilientStore.js';
import { PasswordService } from './password.service.js';
import { AuditService } from './audit.service.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../utils/errors.js';
import { generateSecureToken, hashToken } from '../utils/tokens.js';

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
  ): Promise<{ superAdmin: SafeSuperAdmin; rawToken: string; session: SuperAdminSession }> {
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

    const updated = await ResilientStore.superAdmins.update(record.id, {
      lastLoginAt: new Date(),
    });

    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_SECONDS * 1000);
    const session = await ResilientStore.superAdminSessions.create({
      superAdminId: updated.id,
      tokenHash,
      expiresAt,
      ipAddress: ipAddress ?? null,
      userAgent: userAgent ?? null,
    });

    await AuditService.logEvent({
      actorSuperAdminId: updated.id,
      action: 'SUPERADMIN_LOGIN_SUCCESS',
      resourceType: 'SUPERADMIN',
      resourceId: updated.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { email: updated.email, role: updated.role },
    });

    return {
      superAdmin: toSafeSuperAdmin(updated),
      rawToken,
      session,
    };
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
