import crypto from 'crypto';
import { TenantRole } from '@prisma/client';
import { prisma } from '../config/database.js';
import { ResilientStore } from '../db/resilientStore.js';
import { AuthorizationService } from './authorization.service.js';
import { AuditService } from './audit.service.js';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';

function slugifyName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || `org-${Date.now()}`;
}

export class OrganizationService {
  /**
   * Creates a new Organization (tenant) and assigns the creator as OWNER.
   */
  public static async createOrganization(
    creatorUserId: string,
    data: {
      name: string;
      slug?: string;
      logoUrl?: string | null;
      primaryColor?: string;
      loginTitle?: string | null;
      requireMfa?: boolean;
    },
    ipAddress?: string,
    userAgent?: string
  ) {
    const slug = data.slug || slugifyName(data.name);

    const existing = await ResilientStore.organizations.findBySlug(slug);
    if (existing) {
      throw new ConflictError(`An organization with slug '${slug}' already exists.`, 'ORG_SLUG_EXISTS');
    }

    const now = new Date();
    const orgId = crypto.randomUUID();
    const membershipId = crypto.randomUUID();

    const org = await ResilientStore.organizations.upsert({
      id: orgId,
      name: data.name.trim(),
      slug,
      logoUrl: data.logoUrl ?? null,
      primaryColor: data.primaryColor ?? '#0F172A',
      loginTitle: data.loginTitle ?? null,
      requireMfa: data.requireMfa ?? false,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const membership = await ResilientStore.memberships.upsert({
      id: membershipId,
      userId: creatorUserId,
      organizationId: org.id,
      role: 'OWNER',
      permissions: [],
      department: 'Executive',
      allowedServices: ['finance', 'hr', 'admin'],
      createdAt: now,
      updatedAt: now,
    });

    await AuditService.logEvent({
      actorUserId: creatorUserId,
      action: 'ORGANIZATION_CREATED',
      resourceType: 'ORGANIZATION',
      resourceId: org.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { name: org.name, slug: org.slug },
    });

    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      logoUrl: org.logoUrl,
      primaryColor: org.primaryColor,
      loginTitle: org.loginTitle,
      requireMfa: org.requireMfa,
      isActive: org.isActive,
      createdAt: org.createdAt,
      role: membership.role,
      department: membership.department,
      allowedServices: membership.allowedServices,
      permissions: AuthorizationService.getTenantPermissions(membership.role, membership.permissions),
    };
  }

  /**
   * Lists only the organizations the authenticated user belongs to (strict tenant isolation).
   */
  public static async listUserOrganizations(userId: string) {
    const memberships = await prisma.membership.findMany({
      where: {
        userId,
        organization: { isActive: true },
      },
      include: {
        organization: {
          include: {
            _count: { select: { memberships: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return memberships.map((m) => ({
      id: m.organization.id,
      name: m.organization.name,
      slug: m.organization.slug,
      isActive: m.organization.isActive,
      createdAt: m.organization.createdAt,
      memberCount: m.organization._count.memberships,
      role: m.role,
      permissions: AuthorizationService.getTenantPermissions(m.role, m.permissions),
    }));
  }

  /**
   * Gets details and member directory for an organization (caller already verified by tenantGuard).
   */
  public static async getOrganizationDetails(organizationId: string) {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      include: {
        memberships: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                status: true,
                role: true,
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!org) {
      throw new NotFoundError('Organization not found.', 'TENANT_NOT_FOUND');
    }

    return {
      id: org.id,
      name: org.name,
      slug: org.slug,
      isActive: org.isActive,
      createdAt: org.createdAt,
      members: org.memberships.map((m) => ({
        id: m.id,
        userId: m.userId,
        email: m.user.email,
        firstName: m.user.firstName,
        lastName: m.user.lastName,
        userStatus: m.user.status,
        systemRole: m.user.role,
        role: m.role,
        permissions: AuthorizationService.getTenantPermissions(m.role, m.permissions),
        joinedAt: m.createdAt,
      })),
    };
  }

  /**
   * Adds an existing user to an organization with a specified TenantRole.
   */
  public static async addMember(
    organizationId: string,
    actorUserId: string,
    email: string,
    role: TenantRole,
    ipAddress?: string,
    userAgent?: string,
    options?: { department?: string | null; allowedServices?: string[] }
  ) {
    const normalizedEmail = email.toLowerCase().trim();
    const targetUser = await ResilientStore.users.findByEmail(normalizedEmail);
    if (!targetUser) {
      throw new NotFoundError(`No account found for ${normalizedEmail}.`, 'USER_NOT_FOUND');
    }

    const existing = await ResilientStore.memberships.findByUserAndOrg(targetUser.id, organizationId);

    if (existing) {
      throw new ConflictError('User is already a member of this organization.', 'MEMBERSHIP_EXISTS');
    }

    const now = new Date();
    const membership = await ResilientStore.memberships.upsert({
      id: crypto.randomUUID(),
      userId: targetUser.id,
      organizationId,
      role,
      permissions: [],
      department: options?.department ?? null,
      allowedServices: options?.allowedServices ?? [],
      createdAt: now,
      updatedAt: now,
    });

    await AuditService.logEvent({
      actorUserId,
      action: 'TENANT_MEMBER_ADDED',
      resourceType: 'ORGANIZATION',
      resourceId: organizationId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { targetUserId: targetUser.id, targetEmail: targetUser.email, role },
    });

    return {
      id: membership.id,
      userId: targetUser.id,
      email: targetUser.email,
      firstName: targetUser.firstName,
      lastName: targetUser.lastName,
      role: membership.role,
      department: membership.department,
      allowedServices: membership.allowedServices,
      permissions: AuthorizationService.getTenantPermissions(membership.role, membership.permissions),
      joinedAt: membership.createdAt,
    };
  }

  /**
   * Updates a member's TenantRole within an organization.
   */
  public static async updateMemberRole(
    organizationId: string,
    actorUserId: string,
    targetUserId: string,
    newRole: TenantRole,
    ipAddress?: string,
    userAgent?: string
  ) {
    const existing = await prisma.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: targetUserId,
          organizationId,
        },
      },
    });

    if (!existing) {
      throw new NotFoundError('Organization membership not found.', 'MEMBERSHIP_NOT_FOUND');
    }

    if (existing.role === 'OWNER' && newRole !== 'OWNER') {
      const ownerCount = await prisma.membership.count({
        where: { organizationId, role: 'OWNER' },
      });
      if (ownerCount <= 1) {
        throw new BadRequestError(
          'Cannot demote the sole organization owner. Assign another OWNER first.',
          'SOLE_OWNER_REQUIRED'
        );
      }
    }

    const updated = await prisma.membership.update({
      where: { id: existing.id },
      data: { role: newRole },
    });

    await AuditService.logEvent({
      actorUserId,
      action: 'TENANT_MEMBER_ROLE_UPDATED',
      resourceType: 'ORGANIZATION',
      resourceId: organizationId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { targetUserId, previousRole: existing.role, newRole },
    });

    return updated;
  }

  /**
   * Removes a member from an organization.
   */
  public static async removeMember(
    organizationId: string,
    actorUserId: string,
    targetUserId: string,
    ipAddress?: string,
    userAgent?: string
  ) {
    const existing = await prisma.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: targetUserId,
          organizationId,
        },
      },
    });

    if (!existing) {
      throw new NotFoundError('Organization membership not found.', 'MEMBERSHIP_NOT_FOUND');
    }

    if (existing.role === 'OWNER') {
      const ownerCount = await prisma.membership.count({
        where: { organizationId, role: 'OWNER' },
      });
      if (ownerCount <= 1) {
        throw new BadRequestError(
          'Cannot remove the sole organization owner.',
          'SOLE_OWNER_REQUIRED'
        );
      }
    }

    await prisma.membership.delete({ where: { id: existing.id } });

    await AuditService.logEvent({
      actorUserId,
      action: 'TENANT_MEMBER_REMOVED',
      resourceType: 'ORGANIZATION',
      resourceId: organizationId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { targetUserId, removedRole: existing.role },
    });

    return { removed: true };
  }
}
