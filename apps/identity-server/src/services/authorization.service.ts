import {
  AppServiceUser,
  Membership,
  OAuthClient,
  Organization,
  Role,
  Service,
  TenantRole,
  User,
} from '@prisma/client';
import { ResilientStore } from '../db/resilientStore.js';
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
    'admin:orgs:manage',
    'admin:db:sync',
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
   * SystemRole.ADMIN never bypasses private tenant membership requirements.
   */
  public static async assertTenantAccess(
    user: User,
    organizationId: string,
    requiredPermissions: string[] = [],
    context?: { ipAddress?: string; userAgent?: string }
  ): Promise<{ organization: Organization; membership: Membership; permissions: string[] }> {
    const organization = await ResilientStore.organizations.findById(organizationId);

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

    const membership = await ResilientStore.memberships.findByUserAndOrg(user.id, organizationId);

    if (!membership) {
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'TENANT_ACCESS_DENIED',
        resourceType: 'ORGANIZATION',
        resourceId: organizationId,
        status: 'FAILURE',
        ipAddress: context?.ipAddress,
        userAgent: context?.userAgent,
        metadata: { reason: 'NOT_A_MEMBER', organizationName: organization.name },
      });
      throw new ForbiddenError(
        `You do not belong to organization "${organization.name}".`,
        'TENANT_ACCESS_DENIED'
      );
    }

    const permissions = this.getTenantPermissions(membership.role, membership.permissions);

    if (!this.hasAllPermissions(permissions, requiredPermissions)) {
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'TENANT_RBAC_DENIED',
        resourceType: 'ORGANIZATION',
        resourceId: organizationId,
        status: 'FAILURE',
        ipAddress: context?.ipAddress,
        userAgent: context?.userAgent,
        metadata: {
          role: membership.role,
          requiredPermissions,
        },
      });
      throw new ForbiddenError(
        'Insufficient organization permissions for this operation.',
        'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
      );
    }

    return { organization, membership, permissions };
  }

  /**
   * Resolves effective allowed service keys for a user inside a B2B organization,
   * combining Membership.allowedServices with explicit ServiceAccess grants/revocations.
   */
  public static async resolveUserServiceKeys(
    userId: string,
    organizationId: string,
    membershipAllowedServices: string[]
  ): Promise<string[]> {
    const services = await ResilientStore.services.listByOrganization(organizationId);
    if (services.length === 0) {
      return membershipAllowedServices;
    }

    const accesses = await ResilientStore.serviceAccesses.listByServiceIds(services.map((s) => s.id));
    const userAccessMap = new Map(
      accesses.filter((a) => a.userId === userId).map((a) => [a.serviceId, a])
    );

    const effective = new Set<string>(membershipAllowedServices);
    for (const svc of services) {
      if (svc.accessPolicy === 'ALL_MEMBERS') {
        effective.add(svc.serviceKey);
        continue;
      }
      const explicit = userAccessMap.get(svc.id);
      if (explicit) {
        if (explicit.revokedAt !== null || !explicit.granted) {
          effective.delete(svc.serviceKey);
        } else {
          effective.add(svc.serviceKey);
        }
      }
    }

    return Array.from(effective);
  }

  /**
   * Authoritative server-side enforcement for OAuth client / B2B service access.
   * Called during /oauth/authorize, /oauth/consent, /oauth/token, /oauth/token refresh,
   * /oidc/userinfo, and /api/sdk/verify.
   */
  public static async assertServiceAccess(
    user: User,
    client: OAuthClient,
    context?: { ipAddress?: string; userAgent?: string }
  ): Promise<{
    organization: Organization | null;
    membership: Membership | null;
    service: Service | null;
    allowedServices: string[];
  }> {
    if (user.status === 'SUSPENDED') {
      throw new ForbiddenError('Account has been suspended.', 'ACCOUNT_SUSPENDED');
    }

    if (client.applicationId) {
      const parentApp = await ResilientStore.applications.findById(client.applicationId);
      if (parentApp && !parentApp.isActive) {
        throw new ForbiddenError(`Application "${parentApp.name}" is currently disabled.`, 'APPLICATION_DISABLED');
      }
    }

    if (!client.organizationId) {
      return {
        organization: null,
        membership: null,
        service: null,
        allowedServices: [],
      };
    }

    const { organization, membership } = await this.assertTenantAccess(
      user,
      client.organizationId,
      ['client:read'],
      context
    );

    const service = await ResilientStore.services.findByClientId(client.clientId);

    if (service && !service.isActive) {
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'SERVICE_ACCESS_DENIED',
        resourceType: 'SERVICE',
        resourceId: service.id,
        status: 'FAILURE',
        ipAddress: context?.ipAddress,
        userAgent: context?.userAgent,
        metadata: { reason: 'SERVICE_INACTIVE', appname: service.appname },
      });
      throw new ForbiddenError(
        `Service "${service.name}" is currently suspended by ${organization.name}.`,
        'SERVICE_DISABLED'
      );
    }

    const allowedServices = await this.resolveUserServiceKeys(
      user.id,
      organization.id,
      membership.allowedServices ?? []
    );

    // Enforce explicit service access when a Service record exists
    if (service && service.accessPolicy !== 'ALL_MEMBERS') {
      const access = await ResilientStore.serviceAccesses.findByServiceAndUser(service.id, user.id);
      const isPermitted = access
        ? access.granted && access.revokedAt === null
        : allowedServices.includes(service.serviceKey);

      if (!isPermitted) {
        await AuditService.logEvent({
          actorUserId: user.id,
          action: 'SERVICE_ACCESS_DENIED',
          resourceType: 'SERVICE',
          resourceId: service.id,
          status: 'FAILURE',
          ipAddress: context?.ipAddress,
          userAgent: context?.userAgent,
          metadata: {
            reason: 'SERVICE_PERMISSION_NOT_GRANTED',
            serviceKey: service.serviceKey,
            serviceName: service.name,
            organizationName: organization.name,
          },
        });
        const err = new ForbiddenError(
          `You don't have permission to access ${service.name}. Contact your organization administrator to request access.`,
          'SERVICE_ACCESS_DENIED'
        ) as ForbiddenError & { details?: Record<string, unknown> };
        err.details = {
          serviceName: service.name,
          serviceKey: service.serviceKey,
          organizationName: organization.name,
          organizationSlug: organization.slug,
        };
        throw err;
      }
    }

    return { organization, membership, service, allowedServices };
  }

  public static async resolveAppUserServiceKeys(
    appUser: AppServiceUser,
    organizationId: string
  ): Promise<string[]> {
    const services = await ResilientStore.services.listByOrganization(organizationId);
    if (services.length === 0) {
      return appUser.allowedServices ?? [];
    }

    const accesses = await ResilientStore.serviceAccesses.listByServiceIds(services.map((s) => s.id));
    const userAccessMap = new Map(
      accesses.filter((a) => a.appUserId === appUser.id).map((a) => [a.serviceId, a])
    );

    const effective = new Set<string>(appUser.allowedServices ?? []);
    for (const svc of services) {
      if (svc.accessPolicy === 'ALL_MEMBERS') {
        effective.add(svc.serviceKey);
        continue;
      }
      const explicit = userAccessMap.get(svc.id);
      if (explicit) {
        if (explicit.revokedAt !== null || !explicit.granted) {
          effective.delete(svc.serviceKey);
        } else {
          effective.add(svc.serviceKey);
        }
      }
    }

    return Array.from(effective);
  }

  /**
   * Authoritative server-side enforcement for isolated AppServices users (app_service_users).
   * Enforces application scoping, account suspension, active tenant/service, and RBAC ServiceAccess.
   */
  public static async assertAppServiceAccess(
    appUser: AppServiceUser,
    client: OAuthClient,
    context?: { ipAddress?: string; userAgent?: string }
  ): Promise<{
    organization: Organization | null;
    service: Service | null;
    allowedServices: string[];
  }> {
    if (appUser.status === 'SUSPENDED') {
      throw new ForbiddenError('Account has been suspended.', 'ACCOUNT_SUSPENDED');
    }

    if (!client.applicationId || appUser.applicationId !== client.applicationId) {
      throw new ForbiddenError(
        'Your session belongs to a different application directory.',
        'APPLICATION_ACCESS_DENIED'
      );
    }

    const parentApp = await ResilientStore.applications.findById(client.applicationId);
    if (!parentApp || !parentApp.isActive) {
      throw new ForbiddenError('This application is currently disabled.', 'APPLICATION_DISABLED');
    }

    const organization = client.organizationId
      ? await ResilientStore.organizations.findById(client.organizationId)
      : null;

    if (organization && !organization.isActive) {
      throw new ForbiddenError('This organization tenant is currently inactive.', 'TENANT_INACTIVE');
    }

    if (organization && appUser.organizationId && appUser.organizationId !== organization.id) {
      throw new ForbiddenError(
        `You do not belong to organization "${organization.name}".`,
        'TENANT_ACCESS_DENIED'
      );
    }

    const service = await ResilientStore.services.findByClientId(client.clientId);
    if (service && !service.isActive) {
      await AuditService.logEvent({
        actorAppUserId: appUser.id,
        action: 'SERVICE_ACCESS_DENIED',
        resourceType: 'SERVICE',
        resourceId: service.id,
        status: 'FAILURE',
        ipAddress: context?.ipAddress,
        userAgent: context?.userAgent,
        metadata: { reason: 'SERVICE_INACTIVE', appname: service.appname },
      });
      throw new ForbiddenError(
        `Service "${service.name}" is currently suspended${organization ? ` by ${organization.name}` : ''}.`,
        'SERVICE_DISABLED'
      );
    }

    const allowedServices = organization
      ? await this.resolveAppUserServiceKeys(appUser, organization.id)
      : (appUser.allowedServices ?? []);

    if (service && service.accessPolicy !== 'ALL_MEMBERS') {
      const access = await ResilientStore.serviceAccesses.findByServiceAndAppUser(service.id, appUser.id);
      const isPermitted = access
        ? access.granted && access.revokedAt === null
        : allowedServices.includes(service.serviceKey);

      if (!isPermitted) {
        await AuditService.logEvent({
          actorAppUserId: appUser.id,
          action: 'SERVICE_ACCESS_DENIED',
          resourceType: 'SERVICE',
          resourceId: service.id,
          status: 'FAILURE',
          ipAddress: context?.ipAddress,
          userAgent: context?.userAgent,
          metadata: {
            reason: 'SERVICE_PERMISSION_NOT_GRANTED',
            serviceKey: service.serviceKey,
            serviceName: service.name,
            organizationName: organization?.name ?? null,
          },
        });
        const err = new ForbiddenError(
          `You don't have permission to access ${service.name}. Contact your organization administrator to request access.`,
          'SERVICE_ACCESS_DENIED'
        ) as ForbiddenError & { details?: Record<string, unknown> };
        err.details = {
          serviceName: service.name,
          serviceKey: service.serviceKey,
          organizationName: organization?.name ?? null,
          organizationSlug: organization?.slug ?? null,
        };
        throw err;
      }
    }

    return { organization, service, allowedServices };
  }
}
