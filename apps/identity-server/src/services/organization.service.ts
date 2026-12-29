import crypto from 'crypto';
import { TenantRole } from '@prisma/client';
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
  public static async createOrganization(
    creatorUserId: string,
    data: {
      name: string;
      slug?: string;
      applicationId?: string | null;
      logoUrl?: string | null;
      primaryColor?: string;
      loginTitle?: string | null;
      requireMfa?: boolean;
      initialServices?: string[];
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
      applicationId: data.applicationId ?? null,
      name: data.name.trim(),
      slug,
      logoUrl: data.logoUrl ?? null,
      primaryColor: data.primaryColor ?? '#6C47FF',
      loginTitle: data.loginTitle ?? null,
      requireMfa: data.requireMfa ?? false,
      isActive: true,
      version: 1,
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
      allowedServices: data.initialServices ?? ['main', 'finance', 'hr', 'admin'],
      version: 1,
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
      applicationId: org.applicationId,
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

  public static async listUserOrganizations(userId: string) {
    const memberships = await ResilientStore.memberships.listForUser(userId);
    const active = memberships.filter((m) => m.organization.isActive);

    return Promise.all(
      active.map(async (m) => {
        const orgMembers = await ResilientStore.memberships.listByOrganization(m.organization.id);
        return {
          id: m.organization.id,
          applicationId: m.organization.applicationId,
          name: m.organization.name,
          slug: m.organization.slug,
          logoUrl: m.organization.logoUrl,
          primaryColor: m.organization.primaryColor,
          loginTitle: m.organization.loginTitle,
          requireMfa: m.organization.requireMfa,
          isActive: m.organization.isActive,
          createdAt: m.organization.createdAt,
          memberCount: orgMembers.length,
          role: m.role,
          department: m.department,
          allowedServices: m.allowedServices,
          permissions: AuthorizationService.getTenantPermissions(m.role, m.permissions),
        };
      })
    );
  }

  public static async updateOrganization(
    organizationId: string,
    actorUserId: string,
    data: {
      name?: string;
      logoUrl?: string | null;
      primaryColor?: string;
      loginTitle?: string | null;
      requireMfa?: boolean;
    },
    ipAddress?: string,
    userAgent?: string
  ) {
    const current = await ResilientStore.organizations.findById(organizationId);
    if (!current) {
      throw new NotFoundError('Organization not found.', 'TENANT_NOT_FOUND');
    }

    const updated = await ResilientStore.organizations.upsert({
      ...current,
      name: data.name !== undefined ? data.name.trim() : current.name,
      logoUrl: data.logoUrl !== undefined ? data.logoUrl : current.logoUrl,
      primaryColor: data.primaryColor !== undefined ? data.primaryColor : current.primaryColor,
      loginTitle: data.loginTitle !== undefined ? data.loginTitle : current.loginTitle,
      requireMfa: data.requireMfa !== undefined ? data.requireMfa : current.requireMfa,
      version: (current.version ?? 1) + 1,
      updatedAt: new Date(),
    });

    await AuditService.logEvent({
      actorUserId,
      action: 'ORGANIZATION_BRANDING_UPDATED',
      resourceType: 'ORGANIZATION',
      resourceId: organizationId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { fields: Object.keys(data) },
    });

    return updated;
  }

  public static async getOrganizationDetails(organizationId: string) {
    const [org, memberships] = await Promise.all([
      ResilientStore.organizations.findById(organizationId),
      ResilientStore.memberships.listByOrganization(organizationId),
    ]);

    if (!org) {
      throw new NotFoundError('Organization not found.', 'TENANT_NOT_FOUND');
    }

    return {
      id: org.id,
      applicationId: org.applicationId,
      name: org.name,
      slug: org.slug,
      logoUrl: org.logoUrl,
      primaryColor: org.primaryColor,
      loginTitle: org.loginTitle,
      requireMfa: org.requireMfa,
      isActive: org.isActive,
      createdAt: org.createdAt,
      members: memberships.map((m) => ({
        id: m.id,
        userId: m.userId,
        email: m.user.email,
        username: m.user.username,
        firstName: m.user.firstName,
        lastName: m.user.lastName,
        userStatus: m.user.status,
        systemRole: m.user.role,
        role: m.role,
        department: m.department,
        allowedServices: m.allowedServices,
        permissions: AuthorizationService.getTenantPermissions(m.role, m.permissions),
        joinedAt: m.createdAt,
      })),
    };
  }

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
    const allowedServices = options?.allowedServices ?? [];
    const membership = await ResilientStore.memberships.upsert({
      id: crypto.randomUUID(),
      userId: targetUser.id,
      organizationId,
      role,
      permissions: [],
      department: options?.department ?? null,
      allowedServices,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    // Synchronize ServiceAccess records for all existing services in the organization
    const orgServices = await ResilientStore.services.listByOrganization(organizationId);
    for (const svc of orgServices) {
      const granted = allowedServices.includes(svc.serviceKey);
      await ResilientStore.serviceAccesses.upsert({
        id: crypto.randomUUID(),
        serviceId: svc.id,
        userId: targetUser.id,
        membershipId: membership.id,
        granted,
        grantedByUserId: actorUserId,
        version: 1,
        revokedAt: granted ? null : now,
        createdAt: now,
        updatedAt: now,
      });
    }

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
      username: targetUser.username,
      firstName: targetUser.firstName,
      lastName: targetUser.lastName,
      role: membership.role,
      department: membership.department,
      allowedServices: membership.allowedServices,
      permissions: AuthorizationService.getTenantPermissions(membership.role, membership.permissions),
      joinedAt: membership.createdAt,
    };
  }

  public static async updateMemberRole(
    organizationId: string,
    actorUserId: string,
    targetUserId: string,
    newRole: TenantRole,
    ipAddress?: string,
    userAgent?: string,
    options?: { department?: string | null; allowedServices?: string[] }
  ) {
    const existing = await ResilientStore.memberships.findByUserAndOrg(targetUserId, organizationId);

    if (!existing) {
      throw new NotFoundError('Organization membership not found.', 'MEMBERSHIP_NOT_FOUND');
    }

    if (existing.role === 'OWNER' && newRole !== 'OWNER') {
      const members = await ResilientStore.memberships.listByOrganization(organizationId);
      const ownerCount = members.filter((m) => m.role === 'OWNER').length;
      if (ownerCount <= 1) {
        throw new BadRequestError(
          'Cannot demote the sole organization owner. Assign another OWNER first.',
          'SOLE_OWNER_REQUIRED'
        );
      }
    }

    const updatedAllowed =
      options?.allowedServices !== undefined ? options.allowedServices : existing.allowedServices;

    const updated = await ResilientStore.memberships.upsert({
      ...existing,
      role: newRole,
      department: options?.department !== undefined ? options.department : existing.department,
      allowedServices: updatedAllowed,
      version: (existing.version ?? 1) + 1,
      updatedAt: new Date(),
    });

    if (options?.allowedServices !== undefined) {
      await this.syncMemberServiceAccess(
        organizationId,
        targetUserId,
        existing.id,
        updatedAllowed,
        actorUserId
      );
    }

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

  public static async syncMemberServiceAccess(
    organizationId: string,
    userId: string,
    membershipId: string,
    allowedServices: string[],
    actorUserId?: string
  ) {
    const now = new Date();
    const orgServices = await ResilientStore.services.listByOrganization(organizationId);
    for (const svc of orgServices) {
      const existingAccess = await ResilientStore.serviceAccesses.findByServiceAndUser(svc.id, userId);
      const granted = allowedServices.includes(svc.serviceKey);
      await ResilientStore.serviceAccesses.upsert({
        id: existingAccess?.id ?? crypto.randomUUID(),
        serviceId: svc.id,
        userId,
        membershipId,
        granted,
        grantedByUserId: actorUserId ?? existingAccess?.grantedByUserId ?? null,
        version: (existingAccess?.version ?? 0) + 1,
        revokedAt: granted ? null : now,
        createdAt: existingAccess?.createdAt ?? now,
        updatedAt: now,
      });
    }
  }

  public static async removeMember(
    organizationId: string,
    actorUserId: string,
    targetUserId: string,
    ipAddress?: string,
    userAgent?: string
  ) {
    const existing = await ResilientStore.memberships.findByUserAndOrg(targetUserId, organizationId);

    if (!existing) {
      throw new NotFoundError('Organization membership not found.', 'MEMBERSHIP_NOT_FOUND');
    }

    if (existing.role === 'OWNER') {
      const members = await ResilientStore.memberships.listByOrganization(organizationId);
      const ownerCount = members.filter((m) => m.role === 'OWNER').length;
      if (ownerCount <= 1) {
        throw new BadRequestError(
          'Cannot remove the sole organization owner.',
          'SOLE_OWNER_REQUIRED'
        );
      }
    }

    await this.syncMemberServiceAccess(organizationId, targetUserId, existing.id, [], actorUserId);
    await ResilientStore.memberships.remove(existing.id);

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
