import crypto from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/authenticate.js';
import { apiRateLimiter } from '../middleware/rateLimiter.js';
import { validate } from '../middleware/validate.js';
import { ResilientStore } from '../db/resilientStore.js';
import { AuthorizationService } from '../services/authorization.service.js';
import { AuditService } from '../services/audit.service.js';
import { OrganizationService } from '../services/organization.service.js';
import { generateSecureToken, hashToken } from '../utils/tokens.js';
import { getClientIp, getUserAgent } from '../utils/helpers.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { env } from '../config/env.js';

const router: Router = Router();
router.use(apiRateLimiter);
router.use(authenticate);

function slugify(input: string, fallbackPrefix = 'app'): string {
  const s = input
    .toLowerCase()
    .trim()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join('-');
  return s || `${fallbackPrefix}-${Date.now()}`;
}

async function allocateClientId(preferred: string): Promise<string> {
  const base = slugify(preferred, 'app');
  const existing = await ResilientStore.oauthClients.findByClientId(base);
  if (!existing) return base;
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base}-${suffix}`;
}

function serializeClient(client: {
  id: string;
  clientId: string;
  name: string;
  clientType: string;
  clientSecretHash: string | null;
  redirectUris: string[];
  allowedScopes: string[];
  isActive: boolean;
  isFirstParty: boolean;
  organizationId: string | null;
  ownerUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: client.id,
    clientId: client.clientId,
    name: client.name,
    clientType: client.clientType,
    redirectUris: client.redirectUris,
    allowedScopes: client.allowedScopes,
    isActive: client.isActive,
    isFirstParty: client.isFirstParty,
    organizationId: client.organizationId,
    ownerUserId: client.ownerUserId,
    hasClientSecret: Boolean(client.clientSecretHash),
    createdAt: client.createdAt,
    updatedAt: client.updatedAt,
  };
}

const orgServiceInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  serviceKey: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]+$/)
    .min(1)
    .max(40)
    .optional(),
  redirectUri: z.string().url('Invalid redirect URI'),
  clientType: z.enum(['PUBLIC', 'CONFIDENTIAL']).default('CONFIDENTIAL'),
});

const createAppSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ORGANIZATION_SUITE'),
    name: z.string().trim().min(2).max(80),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .min(2)
      .max(50)
      .optional(),
    logoUrl: z.string().url().optional().nullable(),
    primaryColor: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .default('#2563EB'),
    loginTitle: z.string().trim().max(100).optional().nullable(),
    requireMfa: z.boolean().default(false),
    services: z.array(orgServiceInputSchema).max(10).optional().default([]),
  }),
  z.object({
    kind: z.literal('PERSONAL_APP'),
    name: z.string().trim().min(2).max(80),
    redirectUri: z.string().url('Invalid redirect URI'),
    additionalRedirectUris: z.array(z.string().url()).max(10).optional().default([]),
    allowedScopes: z
      .array(z.enum(['openid', 'profile', 'email', 'offline_access']))
      .min(1)
      .optional()
      .default(['openid', 'profile', 'email']),
    clientType: z.enum(['PUBLIC', 'CONFIDENTIAL']).default('CONFIDENTIAL'),
  }),
  z.object({
    kind: z.literal('ORGANIZATION_SERVICE'),
    organizationId: z.string().min(1),
    name: z.string().trim().min(2).max(80),
    serviceKey: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_-]+$/)
      .min(1)
      .max(40)
      .optional(),
    redirectUri: z.string().url('Invalid redirect URI'),
    clientType: z.enum(['PUBLIC', 'CONFIDENTIAL']).default('CONFIDENTIAL'),
  }),
]);

const updateBrandingSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  logoUrl: z.string().url().optional().nullable(),
  primaryColor: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .optional(),
  loginTitle: z.string().trim().max(100).optional().nullable(),
  requireMfa: z.boolean().optional(),
});

const addEmployeeSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  role: z.enum(['OWNER', 'ADMIN', 'MEMBER', 'VIEWER']).default('MEMBER'),
  department: z.string().trim().max(60).optional().nullable(),
  allowedServices: z.array(z.string().trim().min(1).max(40)).optional().default([]),
});

const updateEmployeeServicesSchema = z.object({
  allowedServices: z.array(z.string().trim().min(1).max(40)),
  department: z.string().trim().max(60).optional().nullable(),
  role: z.enum(['OWNER', 'ADMIN', 'MEMBER', 'VIEWER']).optional(),
});

/**
 * GET /api/user/apps
 * Returns user's Organization Suites (with services & employees) and Personal Projects.
 */
router.get('/apps', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const [memberships, personalClients] = await Promise.all([
      ResilientStore.memberships.listForUser(userId),
      ResilientStore.oauthClients.findByOwnerUserId(userId),
    ]);

    const organizationSuites = await Promise.all(
      memberships
        .filter((m) => m.organization.isActive)
        .map(async (m) => {
          const canManage = m.role === 'OWNER' || m.role === 'ADMIN';
          const [services, rawMembers] = await Promise.all([
            ResilientStore.oauthClients.findByOrganizationId(m.organization.id),
            canManage ? ResilientStore.memberships.listByOrganization(m.organization.id) : Promise.resolve([]),
          ]);

          return {
            id: m.organization.id,
            name: m.organization.name,
            slug: m.organization.slug,
            logoUrl: m.organization.logoUrl,
            primaryColor: m.organization.primaryColor,
            loginTitle: m.organization.loginTitle,
            requireMfa: m.organization.requireMfa,
            isActive: m.organization.isActive,
            createdAt: m.organization.createdAt,
            role: m.role,
            department: m.department,
            allowedServices: m.allowedServices,
            services: services.map(serializeClient),
            members: rawMembers.map((rm) => ({
              id: rm.id,
              userId: rm.userId,
              email: rm.user.email,
              firstName: rm.user.firstName,
              lastName: rm.user.lastName,
              userStatus: rm.user.status,
              systemRole: rm.user.role,
              role: rm.role,
              department: rm.department,
              allowedServices: rm.allowedServices,
              joinedAt: rm.createdAt,
            })),
          };
        })
    );

    const issuer = env.APP_BASE_URL || 'http://localhost:5000';

    res.status(200).json({
      success: true,
      data: {
        organizationSuites,
        personalApps: personalClients.map(serializeClient),
        oidcDiscoveryUrl: `${issuer}/.well-known/openid-configuration`,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/user/apps
 * Self-serve creation of B2B Organization Suite, Organization Service, or Personal Project.
 */
router.post(
  '/apps',
  validate(createAppSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.id;
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const body = req.body as z.infer<typeof createAppSchema>;
      const now = new Date();
      const issuer = env.APP_BASE_URL || 'http://localhost:5000';

      if (body.kind === 'ORGANIZATION_SUITE') {
        const slug = body.slug || slugify(body.name, 'org');
        const existing = await ResilientStore.organizations.findBySlug(slug);
        if (existing) {
          throw new ConflictError(
            `An organization with slug '${slug}' already exists.`,
            'ORG_SLUG_EXISTS'
          );
        }

        const orgId = crypto.randomUUID();
        const org = await ResilientStore.organizations.upsert({
          id: orgId,
          applicationId: null,
          name: body.name,
          slug,
          logoUrl: body.logoUrl ?? null,
          primaryColor: body.primaryColor,
          loginTitle: body.loginTitle ?? `Sign in to ${body.name}`,
          requireMfa: body.requireMfa,
          isActive: true,
          version: 1,
          createdAt: now,
          updatedAt: now,
        });

        const serviceKeys = body.services
          .map((s) => s.serviceKey || slugify(s.name, 'service'))
          .filter(Boolean);

        const membership = await ResilientStore.memberships.upsert({
          id: crypto.randomUUID(),
          userId,
          organizationId: org.id,
          role: 'OWNER',
          permissions: [],
          department: 'Executive',
          allowedServices: serviceKeys.length > 0 ? serviceKeys : ['main'],
          version: 1,
          createdAt: now,
          updatedAt: now,
        });

        const createdServices = [];
        const clientSecrets: Record<string, string> = {};

        for (const svc of body.services) {
          const svcKey = svc.serviceKey || slugify(svc.name, 'svc');
          const clientId = await allocateClientId(`${slug}-${svcKey}`);
          const rawSecret = `ih_sec_${generateSecureToken(24)}`;
          clientSecrets[clientId] = rawSecret;

          const savedClient = await ResilientStore.oauthClients.upsert({
            id: clientId,
            clientId,
            appname: null,
            name: svc.name,
            clientSecretHash: hashToken(rawSecret),
            clientType: svc.clientType,
            redirectUris: [svc.redirectUri],
            logoutUris: [],
            allowedScopes: ['openid', 'profile', 'email'],
            isActive: true,
            isFirstParty: true,
            organizationId: org.id,
            applicationId: null,
            environmentId: null,
            ownerUserId: userId,
            version: 1,
            createdAt: now,
            updatedAt: now,
          });
          createdServices.push(serializeClient(savedClient));
        }

        await AuditService.logEvent({
          actorUserId: userId,
          action: 'SELF_SERVE_ORG_SUITE_CREATED',
          resourceType: 'ORGANIZATION',
          resourceId: org.id,
          status: 'SUCCESS',
          ipAddress: ip,
          userAgent: ua,
          metadata: { slug: org.slug, serviceCount: createdServices.length },
        });

        return res.status(201).json({
          success: true,
          data: {
            kind: 'ORGANIZATION_SUITE',
            organization: {
              ...org,
              role: membership.role,
              department: membership.department,
              allowedServices: membership.allowedServices,
              services: createdServices,
            },
            clientSecrets,
            oidcDiscoveryUrl: `${issuer}/.well-known/openid-configuration`,
          },
        });
      }

      if (body.kind === 'ORGANIZATION_SERVICE') {
        await AuthorizationService.assertTenantAccess(
          req.user!,
          body.organizationId,
          ['org:update'],
          { ipAddress: ip, userAgent: ua }
        );
        const org = await ResilientStore.organizations.findById(body.organizationId);
        if (!org) {
          throw new NotFoundError('Organization not found.', 'TENANT_NOT_FOUND');
        }

        const svcKey = body.serviceKey || slugify(body.name, 'svc');
        const clientId = await allocateClientId(`${org.slug}-${svcKey}`);
        const rawSecret = `ih_sec_${generateSecureToken(24)}`;

        const savedClient = await ResilientStore.oauthClients.upsert({
          id: clientId,
          clientId,
          appname: null,
          name: body.name,
          clientSecretHash: hashToken(rawSecret),
          clientType: body.clientType,
          redirectUris: [body.redirectUri],
          logoutUris: [],
          allowedScopes: ['openid', 'profile', 'email'],
          isActive: true,
          isFirstParty: true,
          organizationId: org.id,
          applicationId: null,
          environmentId: null,
          ownerUserId: userId,
          version: 1,
          createdAt: now,
          updatedAt: now,
        });

        await AuditService.logEvent({
          actorUserId: userId,
          action: 'SELF_SERVE_ORG_SERVICE_CREATED',
          resourceType: 'OAUTH_CLIENT',
          resourceId: savedClient.clientId,
          status: 'SUCCESS',
          ipAddress: ip,
          userAgent: ua,
          metadata: { organizationId: org.id, serviceKey: svcKey },
        });

        return res.status(201).json({
          success: true,
          data: {
            kind: 'ORGANIZATION_SERVICE',
            service: serializeClient(savedClient),
            clientSecret: rawSecret,
            oidcDiscoveryUrl: `${issuer}/.well-known/openid-configuration`,
          },
        });
      }

      // PERSONAL_APP
      const clientId = `app_${crypto.randomBytes(8).toString('hex')}`;
      const rawSecret = `ih_sec_${generateSecureToken(24)}`;
      const redirectUris = Array.from(
        new Set([body.redirectUri, ...(body.additionalRedirectUris || [])])
      );

      const savedClient = await ResilientStore.oauthClients.upsert({
        id: clientId,
        clientId,
        appname: null,
        name: body.name,
        clientSecretHash: hashToken(rawSecret),
        clientType: body.clientType,
        redirectUris,
        logoutUris: [],
        allowedScopes: body.allowedScopes,
        isActive: true,
        isFirstParty: false,
        organizationId: null,
        applicationId: null,
        environmentId: null,
        ownerUserId: userId,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });

      await AuditService.logEvent({
        actorUserId: userId,
        action: 'SELF_SERVE_PERSONAL_APP_CREATED',
        resourceType: 'OAUTH_CLIENT',
        resourceId: savedClient.clientId,
        status: 'SUCCESS',
        ipAddress: ip,
        userAgent: ua,
        metadata: { name: savedClient.name },
      });

      return res.status(201).json({
        success: true,
        data: {
          kind: 'PERSONAL_APP',
          app: serializeClient(savedClient),
          clientSecret: rawSecret,
          oidcDiscoveryUrl: `${issuer}/.well-known/openid-configuration`,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/user/apps/:id/branding
 * Updates organization white-label branding by organization ID (with OWNER/ADMIN tenant guard).
 */
router.patch(
  '/apps/:id/branding',
  validate(updateBrandingSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.params.id;
      const ip = getClientIp(req);
      const ua = getUserAgent(req);

      await AuthorizationService.assertTenantAccess(req.user!, organizationId, ['org:update'], {
        ipAddress: ip,
        userAgent: ua,
      });

      const updated = await OrganizationService.updateOrganization(
        organizationId,
        req.user!.id,
        req.body,
        ip,
        ua
      );

      res.status(200).json({
        success: true,
        data: { organization: updated },
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/user/apps/clients/:clientId/rotate-secret
 * Issues a new one-time Client Secret for an app owned by the user or their managed org.
 */
router.post(
  '/apps/clients/:clientId/rotate-secret',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = await ResilientStore.oauthClients.findByClientId(req.params.clientId);
      if (!client) {
        throw new NotFoundError('Application client not found.', 'CLIENT_NOT_FOUND');
      }

      if (client.organizationId) {
        await AuthorizationService.assertTenantAccess(req.user!, client.organizationId, [
          'org:update',
        ]);
      } else if (client.ownerUserId !== req.user!.id) {
        throw new ForbiddenError('You do not own this application.', 'FORBIDDEN');
      }

      const rawSecret = `ih_sec_${generateSecureToken(24)}`;
      const updated = await ResilientStore.oauthClients.upsert({
        ...client,
        clientSecretHash: hashToken(rawSecret),
        updatedAt: new Date(),
      });

      await AuditService.logEvent({
        actorUserId: req.user!.id,
        action: 'OAUTH_CLIENT_SECRET_ROTATED',
        resourceType: 'OAUTH_CLIENT',
        resourceId: client.clientId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
      });

      res.status(200).json({
        success: true,
        data: {
          client: serializeClient(updated),
          clientSecret: rawSecret,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/user/orgs/:orgId/employees
 * Invites/assigns an existing IdentityHub account into the org with department & allowedServices.
 */
router.post(
  '/orgs/:orgId/employees',
  validate(addEmployeeSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { orgId } = req.params;
      const ip = getClientIp(req);
      const ua = getUserAgent(req);

      await AuthorizationService.assertTenantAccess(req.user!, orgId, ['member:invite'], {
        ipAddress: ip,
        userAgent: ua,
      });

      const member = await OrganizationService.addMember(
        orgId,
        req.user!.id,
        req.body.email,
        req.body.role,
        ip,
        ua,
        {
          department: req.body.department ?? null,
          allowedServices: req.body.allowedServices ?? [],
        }
      );

      res.status(201).json({
        success: true,
        data: { employee: member },
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/user/orgs/:orgId/employees/:userId/services
 * Updates an employee's allowedServices (and optional department / role) via ResilientStore.
 */
router.patch(
  '/orgs/:orgId/employees/:userId/services',
  validate(updateEmployeeServicesSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { orgId, userId } = req.params;
      const ip = getClientIp(req);
      const ua = getUserAgent(req);

      await AuthorizationService.assertTenantAccess(req.user!, orgId, ['member:update_role'], {
        ipAddress: ip,
        userAgent: ua,
      });

      const existing = await ResilientStore.memberships.findByUserAndOrg(userId, orgId);
      if (!existing) {
        throw new NotFoundError('Employee membership not found in this organization.', 'MEMBERSHIP_NOT_FOUND');
      }

      const nextRole = req.body.role ?? existing.role;
      if (existing.role === 'OWNER' && nextRole !== 'OWNER') {
        const orgMembers = await ResilientStore.memberships.listByOrganization(orgId);
        const ownerCount = orgMembers.filter((m) => m.role === 'OWNER').length;
        if (ownerCount <= 1) {
          throw new BadRequestError(
            'Cannot demote the sole organization owner.',
            'SOLE_OWNER_REQUIRED'
          );
        }
      }

      const normalizedServices = Array.from(
        new Set((req.body.allowedServices as string[]).map((s) => s.trim().toLowerCase()).filter(Boolean))
      );

      const updated = await ResilientStore.memberships.upsert({
        ...existing,
        role: nextRole,
        department: req.body.department !== undefined ? req.body.department : existing.department,
        allowedServices: normalizedServices,
        version: (existing.version ?? 1) + 1,
        updatedAt: new Date(),
      });

      await OrganizationService.syncMemberServiceAccess(
        orgId,
        userId,
        updated.id,
        normalizedServices,
        req.user!.id
      );

      await AuditService.logEvent({
        actorUserId: req.user!.id,
        action: 'TENANT_MEMBER_SERVICES_UPDATED',
        resourceType: 'ORGANIZATION',
        resourceId: orgId,
        status: 'SUCCESS',
        ipAddress: ip,
        userAgent: ua,
        metadata: {
          targetUserId: userId,
          allowedServices: normalizedServices,
          department: updated.department,
        },
      });

      res.status(200).json({
        success: true,
        data: { membership: updated },
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
