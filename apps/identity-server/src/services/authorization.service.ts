import { Membership, Organization, Role, TenantRole, User } from '@prisma/client';
import { prisma } from '../config/database.js';
import { AuditService } from './audit.service.js';
import { ForbiddenError, NotFoundError } from '../utils/errors.js';

export const SYSTEM_PERMISSIONS: Record<Role, string[]> = {
  ADMIN: [
    'admin:stats:read',
    'admin:users:read',
    'admin:users:manage',
    'admin:audit:read',
    'admin:clients:read',
    'admin:clients:manage',
    'user:self:read',
    'user:self:write',
  ],
  USER: ['user:self:read', 'user:self:write'],
};

export const TENANT_PERMISSIONS: Record<TenantRole, string[]> = {
  OWNER: [
    'org:read',
    'org:update',
    'org:delete',
    'member:read',
    'member:invite',
    'member:update_role',
    'member:remove',
    'client:read',
    'client:manage',
    'audit:read',
  ],
  ADMIN: [
    'org:read',
    'org:update',
    'member:read',
    'member:invite',
    'member:update_role',
    'member:remove',
    'client:read',
    'client:manage',
    'audit:read',
  ],
  MEMBER: ['org:read', 'member:read', 'client:read'],
  VIEWER: ['org:read', 'member:read'],
};

export class AuthorizationService {
  public static getSystemPermissions(role: Role): string[] {
    return SYSTEM_PERMISSIONS[role] ?? [];
  }

  public static getTenantPermissions(role: TenantRole, customPermissions: string[] = []): string[] {
    const base = TENANT_PERMISSIONS[role] ?? [];
    return Array.from(new Set([...base, ...customPermissions]));
  }

  public static hasAllPermissions(granted: string[], required: string[]): boolean {
    if (required.length === 0) return true;
    return required.every((perm) => granted.includes(perm));
  }

  /**
   * Enforces strict tenant isolation and RBAC within an Organization.
   * Rejects non-members, suspended/inactive organizations, and missing permissions.
   */
  public static async assertTenantAccess(
    user: User,
    organizationId: string,
    requiredPermissions: string[] = [],
    context?: { ipAddress?: string; userAgent?: string }
  ): Promise<{ organization: Organization; membership: Membership; permissions: string[] }> {
    const organization = await prisma.organization.findUnique({
      where: { id: organizationId },
    });

    if (!organization) {
      throw new NotFoundError('Organization (tenant) not found.', 'TENANT_NOT_FOUND');
    }

    if (!organization.isActive) {
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'TENANT_ACCESS_DENIED',
        resourceType: 'ORGANIZATION',
        resourceId: organizationId,
        status: 'FAILURE',
        ipAddress: context?.ipAddress,
        userAgent: context?.userAgent,
        metadata: { reason: 'TENANT_INACTIVE' },
      });
      throw new ForbiddenError('This organization tenant is currently inactive.', 'TENANT_INACTIVE');
    }

    const membership = await prisma.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: user.id,
          organizationId,
        },
      },
    });

    if (!membership) {
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'TENANT_ACCESS_DENIED',
        resourceType: 'ORGANIZATION',
        resourceId: organizationId,
        status: 'FAILURE',
        ipAddress: context?.ipAddress,
        userAgent: context?.userAgent,
        metadata: { reason: 'NOT_A_TENANT_MEMBER' },
      });
      throw new ForbiddenError(
        'Access denied: you do not belong to this organization tenant.',
        'TENANT_ACCESS_DENIED'
      );
    }

    const permissions = this.getTenantPermissions(membership.role, membership.permissions);

    if (!this.hasAllPermissions(permissions, requiredPermissions)) {
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'RBAC_ACCESS_DENIED',
        resourceType: 'ORGANIZATION',
        resourceId: organizationId,
        status: 'FAILURE',
        ipAddress: context?.ipAddress,
        userAgent: context?.userAgent,
        metadata: {
          tenantRole: membership.role,
          requiredPermissions,
        },
      });
      throw new ForbiddenError(
        'Insufficient organization permissions to perform this action.',
        'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
      );
    }

    return { organization, membership, permissions };
  }
}
