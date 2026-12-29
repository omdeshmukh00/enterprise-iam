import crypto from 'crypto';
import {
  Application,
  ApplicationAuthenticationConfig,
  ApplicationBranding,
  ApplicationCredential,
  ApplicationEnvironment,
  OAuthClient,
  Service,
  TenantRole,
  User,
} from '@prisma/client';
import { ResilientStore } from '../db/resilientStore.js';
import { AuthorizationService } from './authorization.service.js';
import { OrganizationService } from './organization.service.js';
import { AuditService } from './audit.service.js';
import { SessionService } from './session.service.js';
import { EmailService } from './email.service.js';
import { env } from '../config/env.js';
import { generateSecureToken, hashToken } from '../utils/tokens.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';

function slugify(input: string, fallback = 'app'): string {
  const s = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || `${fallback}-${Date.now()}`;
}

function buildSecretPair() {
  const rawSecret = `ih_sk_test_${generateSecureToken(24)}`;
  const secretHash = hashToken(rawSecret);
  const secretPrefix = rawSecret.slice(0, 15);
  const secretMask = `ih_sk_test_••••${rawSecret.slice(-4)}`;
  return { rawSecret, secretHash, secretPrefix, secretMask };
}

function sanitizeBrandingText(val: string | null | undefined): string | null {
  if (val === null || val === undefined) return null;
  return val.replace(/[<>]/g, '').trim();
}

function toAuthConfigDto(cfg: ApplicationAuthenticationConfig | null) {
  if (!cfg) {
    return {
      identifiers: { email: true, username: false },
      methods: { password: true, emailOtp: true, authenticator: false, google: false },
      mfa: { enabled: false, required: false },
    };
  }
  return {
    identifiers: { email: cfg.identifiersEmail, username: cfg.identifiersUsername },
    methods: {
      password: cfg.methodPassword,
      emailOtp: cfg.methodEmailOtp,
      authenticator: cfg.methodAuthenticator,
      google: cfg.methodGoogle,
    },
    mfa: { enabled: cfg.mfaEnabled, required: cfg.mfaRequired },
  };
}

function serializeCred(c: ApplicationCredential) {
  return {
    id: c.id,
    clientId: c.clientId,
    name: c.name,
    secretPrefix: c.secretPrefix,
    secretMask: c.secretMask,
    isActive: c.isActive,
    lastUsedAt: c.lastUsedAt,
    rotatedAt: c.rotatedAt,
    revokedAt: c.revokedAt,
    createdAt: c.createdAt,
  };
}

export class ApplicationService {
  private static async assertManageApplication(user: User, appId: string): Promise<Application> {
    const app = await ResilientStore.applications.findById(appId);
    if (!app) {
      throw new NotFoundError('Application not found.', 'APPLICATION_NOT_FOUND');
    }

    if (app.ownerUserId === user.id) {
      return app;
    }

    // For B2B apps, OWNER/ADMIN of linked org can also manage
    if (app.applicationType === 'B2B') {
      const memberships = await ResilientStore.memberships.listForUser(user.id);
      const allowed = memberships.some(
        (m) => m.organization.applicationId === app.id && (m.role === 'OWNER' || m.role === 'ADMIN')
      );
      if (allowed) return app;
    }

    throw new ForbiddenError('You do not have permission to manage this application.', 'FORBIDDEN');
  }

  private static async allocateUniqueAppSlug(preferred: string): Promise<string> {
    const base = slugify(preferred, 'app');
    const existing = await ResilientStore.applications.findBySlug(base);
    if (!existing) return base;
    return `${base}-${crypto.randomBytes(3).toString('hex')}`;
  }

  public static async listApplicationsForUser(user: User) {
    const ownedApps = await ResilientStore.applications.listByOwner(user.id);
    const memberships = await ResilientStore.memberships.listForUser(user.id);

    const orgAppIds = new Set(
      memberships
        .filter((m) => m.organization.isActive && m.organization.applicationId && (m.role === 'OWNER' || m.role === 'ADMIN'))
        .map((m) => m.organization.applicationId!)
    );

    const appMap = new Map<string, Application>();
    for (const a of ownedApps) appMap.set(a.id, a);
    for (const appId of orgAppIds) {
      if (!appMap.has(appId)) {
        const found = await ResilientStore.applications.findById(appId);
        if (found) appMap.set(found.id, found);
      }
    }

    const apps = Array.from(appMap.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );

    return Promise.all(apps.map((app) => this.buildSummary(app)));
  }

  private static async buildSummary(app: Application) {
    const [envs, authCfg, branding, clients] = await Promise.all([
      ResilientStore.applicationEnvironments.listByApplication(app.id),
      ResilientStore.authConfigs.findByApplicationId(app.id),
      ResilientStore.brandings.findByApplicationId(app.id),
      ResilientStore.oauthClients.findByApplicationId(app.id),
    ]);

    const primaryClient = clients[0] || null;
    const orgId = primaryClient?.organizationId || null;
    const [org, services, members] = await Promise.all([
      orgId ? ResilientStore.organizations.findById(orgId) : Promise.resolve(null),
      orgId ? ResilientStore.services.listByOrganization(orgId) : Promise.resolve([]),
      orgId ? ResilientStore.memberships.listByOrganization(orgId) : Promise.resolve([]),
    ]);

    return {
      id: app.id,
      name: app.name,
      slug: app.slug,
      applicationType: app.applicationType as 'CONSUMER' | 'B2B',
      logoUrl: branding?.logoUrl ?? app.logoUrl ?? org?.logoUrl ?? null,
      isActive: app.isActive,
      primaryClientId: primaryClient?.clientId ?? null,
      primaryAppname: primaryClient?.appname ?? null,
      developmentHost: envs.find((e) => e.slug === 'dev')?.domain || `${app.slug}.identityhub.local`,
      organizationId: org?.id ?? null,
      organizationSlug: org?.slug ?? null,
      serviceCount: services.length || clients.length,
      memberCount: members.length,
      hasProductionEnvironment: envs.some((e) => e.slug === 'prod' && e.isActive),
      authConfig: toAuthConfigDto(authCfg),
      branding: {
        id: branding?.id ?? null,
        applicationId: app.id,
        organizationId: org?.id ?? null,
        appName: branding?.appName || app.name,
        orgName: branding?.orgName || org?.name || null,
        logoUrl: branding?.logoUrl ?? app.logoUrl ?? org?.logoUrl ?? null,
        faviconUrl: branding?.faviconUrl ?? null,
        primaryColor: branding?.primaryColor || org?.primaryColor || '#6C47FF',
        buttonColor: branding?.buttonColor || branding?.primaryColor || org?.primaryColor || '#6C47FF',
        cardTitle: branding?.cardTitle || (org ? `Sign in to ${org.name}` : `Sign in to ${app.name}`),
        cardSubtitle: branding?.cardSubtitle || 'Welcome back! Please sign in to continue.',
        backgroundColor: branding?.backgroundColor || '#F6F6F6',
        borderRadius: branding?.borderRadius || '12px',
        allowSignup: branding?.allowSignup ?? true,
        allowForgotPassword: branding?.allowForgotPassword ?? true,
        requireMfa: Boolean(authCfg?.mfaRequired || org?.requireMfa),
      },
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
    };
  }

  public static async createApplication(
    user: User,
    input: {
      name: string;
      slug?: string;
      applicationType: 'CONSUMER' | 'B2B';
      logoUrl?: string | null;
      redirectUri?: string;
      authConfig?: {
        identifiers: { email: boolean; username: boolean };
        methods: { password: boolean; emailOtp: boolean; authenticator: boolean; google: boolean };
        mfa: { enabled: boolean; required: boolean };
      };
      organization?: {
        name: string;
        slug?: string;
        logoUrl?: string | null;
        primaryServiceName?: string;
        primaryServiceKey?: string;
        primaryServiceAppUrl?: string;
        primaryServiceRedirectUri?: string;
      };
    },
    ipAddress?: string,
    userAgent?: string
  ) {
    const now = new Date();
    const appId = crypto.randomUUID();
    const appSlug = await this.allocateUniqueAppSlug(input.slug || input.name);

    const app: Application = await ResilientStore.applications.upsert({
      id: appId,
      ownerUserId: user.id,
      name: input.name.trim(),
      slug: appSlug,
      applicationType: input.applicationType,
      logoUrl: input.logoUrl ?? input.organization?.logoUrl ?? null,
      isActive: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    const devEnv: ApplicationEnvironment = await ResilientStore.applicationEnvironments.upsert({
      id: crypto.randomUUID(),
      applicationId: app.id,
      name: 'development',
      slug: 'dev',
      domain: `${appSlug}.identityhub.local`,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    await ResilientStore.applicationEnvironments.upsert({
      id: crypto.randomUUID(),
      applicationId: app.id,
      name: 'production',
      slug: 'prod',
      domain: null,
      isActive: false,
      createdAt: now,
      updatedAt: now,
    });

    const ac = input.authConfig || {
      identifiers: { email: true, username: false },
      methods: { password: true, emailOtp: true, authenticator: false, google: false },
      mfa: { enabled: false, required: false },
    };

    await ResilientStore.authConfigs.upsert({
      id: crypto.randomUUID(),
      applicationId: app.id,
      identifiersEmail: ac.identifiers.email,
      identifiersUsername: ac.identifiers.username,
      methodPassword: ac.methods.password,
      methodEmailOtp: ac.methods.emailOtp,
      methodAuthenticator: ac.methods.authenticator,
      methodGoogle: ac.methods.google,
      mfaEnabled: ac.mfa.enabled,
      mfaRequired: ac.mfa.required,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    const rawSecrets: Record<string, string> = {};
    const baseUrl = (env.APP_BASE_URL || 'http://localhost:5000').replace(/\/$/, '');

    if (input.applicationType === 'B2B') {
      const orgName = input.organization?.name?.trim() || `${input.name.trim()} Workspace`;
      const orgSlug = slugify(input.organization?.slug || orgName, 'org');
      const primaryKey = slugify(input.organization?.primaryServiceKey || 'main', 'main');
      const svcName = input.organization?.primaryServiceName?.trim() || `${orgName} Main Portal`;
      const appname = `${orgSlug.toUpperCase()}-${primaryKey.toUpperCase()}`;
      const svcRedirect =
        input.organization?.primaryServiceRedirectUri ||
        input.redirectUri ||
        'http://localhost:5173/api/auth/callback';
      const svcAppUrl =
        input.organization?.primaryServiceAppUrl || new URL(svcRedirect).origin;

      const createdOrg = await OrganizationService.createOrganization(
        user.id,
        {
          name: orgName,
          slug: orgSlug,
          applicationId: app.id,
          logoUrl: input.organization?.logoUrl ?? input.logoUrl ?? null,
          primaryColor: '#6C47FF',
          loginTitle: `Sign in to ${orgName}`,
          requireMfa: ac.mfa.required,
          initialServices: [primaryKey],
        },
        ipAddress,
        userAgent
      );

      await ResilientStore.brandings.upsert({
        id: crypto.randomUUID(),
        applicationId: app.id,
        organizationId: createdOrg.id,
        appName: app.name,
        orgName: createdOrg.name,
        logoUrl: createdOrg.logoUrl,
        faviconUrl: null,
        primaryColor: '#6C47FF',
        buttonColor: '#6C47FF',
        cardTitle: `Sign in to ${createdOrg.name}`,
        cardSubtitle: 'Welcome back! Please sign in to continue.',
        backgroundColor: '#F6F6F6',
        borderRadius: '12px',
        enabledMethods: ac as any,
        allowSignup: true,
        allowForgotPassword: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });

      const clientId = `app_${crypto.randomBytes(6).toString('hex')}`;
      const { rawSecret, secretHash, secretPrefix, secretMask } = buildSecretPair();
      rawSecrets[clientId] = rawSecret;

      const client: OAuthClient = await ResilientStore.oauthClients.upsert({
        id: clientId,
        clientId,
        appname,
        clientSecretHash: secretHash,
        name: svcName,
        clientType: 'CONFIDENTIAL',
        redirectUris: [svcRedirect],
        logoutUris: [svcAppUrl],
        allowedScopes: ['openid', 'profile', 'email', 'offline_access'],
        isActive: true,
        isFirstParty: true,
        organizationId: createdOrg.id,
        applicationId: app.id,
        environmentId: devEnv.id,
        ownerUserId: user.id,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });

      await ResilientStore.credentials.upsert({
        id: crypto.randomUUID(),
        clientId: client.clientId,
        environmentId: devEnv.id,
        name: `${svcName} Secret`,
        secretPrefix,
        secretMask,
        secretHash,
        isActive: true,
        lastUsedAt: null,
        rotatedAt: null,
        revokedAt: null,
        createdByUserId: user.id,
        createdAt: now,
        updatedAt: now,
      });

      const service: Service = await ResilientStore.services.upsert({
        id: crypto.randomUUID(),
        organizationId: createdOrg.id,
        applicationId: app.id,
        oauthClientId: client.clientId,
        name: svcName,
        serviceKey: primaryKey,
        appname,
        appUrl: svcAppUrl,
        logoutUrl: svcAppUrl,
        logoUrl: createdOrg.logoUrl,
        accessPolicy: 'RBAC',
        isActive: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });

      const creatorMem = await ResilientStore.memberships.findByUserAndOrg(user.id, createdOrg.id);
      await ResilientStore.serviceAccesses.upsert({
        id: crypto.randomUUID(),
        serviceId: service.id,
        userId: user.id,
        membershipId: creatorMem?.id ?? null,
        granted: true,
        grantedByUserId: user.id,
        version: 1,
        revokedAt: null,
        createdAt: now,
        updatedAt: now,
      });

      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'B2B_APPLICATION_CREATED',
        resourceType: 'APPLICATION',
        resourceId: app.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
        metadata: { name: app.name, orgSlug: createdOrg.slug, appname },
      });

      const details = await this.getApplicationDetails(user, app.id);
      return {
        application: details,
        initialSecrets: rawSecrets,
        iamSecretKey: rawSecret,
        iamIdentityUrl: `${baseUrl}/oauth/authorize?appname=${encodeURIComponent(appname)}`,
      };
    }

    // CONSUMER Application
    await ResilientStore.brandings.upsert({
      id: crypto.randomUUID(),
      applicationId: app.id,
      organizationId: null,
      appName: app.name,
      orgName: null,
      logoUrl: app.logoUrl,
      faviconUrl: null,
      primaryColor: '#6C47FF',
      buttonColor: '#6C47FF',
      cardTitle: `Sign in to ${app.name}`,
      cardSubtitle: 'Welcome back! Please sign in to continue.',
      backgroundColor: '#F6F6F6',
      borderRadius: '12px',
      enabledMethods: ac as any,
      allowSignup: true,
      allowForgotPassword: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    const clientId = `app_${crypto.randomBytes(6).toString('hex')}`;
    const { rawSecret, secretHash, secretPrefix, secretMask } = buildSecretPair();
    rawSecrets[clientId] = rawSecret;
    const redirectUri = input.redirectUri || 'http://localhost:4000/api/auth/callback';

    const client = await ResilientStore.oauthClients.upsert({
      id: clientId,
      clientId,
      appname: null,
      clientSecretHash: secretHash,
      name: app.name,
      clientType: 'CONFIDENTIAL',
      redirectUris: [redirectUri],
      logoutUris: [new URL(redirectUri).origin],
      allowedScopes: ['openid', 'profile', 'email', 'offline_access'],
      isActive: true,
      isFirstParty: false,
      organizationId: null,
      applicationId: app.id,
      environmentId: devEnv.id,
      ownerUserId: user.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    await ResilientStore.credentials.upsert({
      id: crypto.randomUUID(),
      clientId: client.clientId,
      environmentId: devEnv.id,
      name: 'Primary Secret',
      secretPrefix,
      secretMask,
      secretHash,
      isActive: true,
      lastUsedAt: null,
      rotatedAt: null,
      revokedAt: null,
      createdByUserId: user.id,
      createdAt: now,
      updatedAt: now,
    });

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'CONSUMER_APPLICATION_CREATED',
      resourceType: 'APPLICATION',
      resourceId: app.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { name: app.name, clientId },
    });

    const details = await this.getApplicationDetails(user, app.id);
    return {
      application: details,
      initialSecrets: rawSecrets,
      iamSecretKey: rawSecret,
      iamIdentityUrl: `${baseUrl}/oauth/authorize?client_id=${encodeURIComponent(client.clientId)}`,
    };
  }

  public static async getApplicationDetails(user: User, appId: string) {
    const app = await this.assertManageApplication(user, appId);
    const summary = await this.buildSummary(app);
    const [envs, clients] = await Promise.all([
      ResilientStore.applicationEnvironments.listByApplication(app.id),
      ResilientStore.oauthClients.findByApplicationId(app.id),
    ]);

    const clientIds = clients.map((c) => c.clientId);
    const [creds, rawServices, appSessions, recentLogs] = await Promise.all([
      ResilientStore.credentials.listByClientIds(clientIds),
      summary.organizationId ? ResilientStore.services.listByOrganization(summary.organizationId) : Promise.resolve([]),
      ResilientStore.applicationSessions.listActiveForClientIds(clientIds),
      ResilientStore.auditLogs.findForResourceIds([app.id, ...clientIds], 30),
    ]);

    const issuer = (env.APP_BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
    const clientMap = new Map(clients.map((c) => [c.clientId, c]));

    const services = rawServices.map((svc) => {
      const cli = svc.oauthClientId ? clientMap.get(svc.oauthClientId) : undefined;
      return {
        id: svc.id,
        organizationId: svc.organizationId,
        applicationId: svc.applicationId,
        oauthClientId: svc.oauthClientId,
        name: svc.name,
        serviceKey: svc.serviceKey,
        appname: svc.appname,
        appUrl: svc.appUrl,
        logoutUrl: svc.logoutUrl,
        logoUrl: svc.logoUrl,
        accessPolicy: svc.accessPolicy,
        isActive: svc.isActive,
        redirectUris: cli?.redirectUris || [],
        iamIdentityUrl: `${issuer}/oauth/authorize?appname=${encodeURIComponent(svc.appname)}`,
        credentials: creds.filter((cr) => cr.clientId === svc.oauthClientId).map(serializeCred),
        createdAt: svc.createdAt,
        updatedAt: svc.updatedAt,
      };
    });

    const primaryClient = clients[0];
    const iamIdentityUrl = primaryClient?.appname
      ? `${issuer}/oauth/authorize?appname=${encodeURIComponent(primaryClient.appname)}`
      : primaryClient
      ? `${issuer}/oauth/authorize?client_id=${encodeURIComponent(primaryClient.clientId)}`
      : `${issuer}/oauth/authorize`;

    const successfulLogins = recentLogs.filter((l) => l.action === 'OAUTH_TOKEN_ISSUED').length;
    const failedLogins = recentLogs.filter((l) => l.status === 'FAILURE').length;
    const uniqueUsers = new Set(appSessions.map((s) => s.userId));

    return {
      ...summary,
      environments: envs.map((e) => ({
        id: e.id,
        name: e.name,
        slug: e.slug,
        domain: e.domain,
        isActive: e.isActive,
      })),
      clients: clients.map((c) => ({
        id: c.id,
        clientId: c.clientId,
        appname: c.appname,
        name: c.name,
        clientType: c.clientType,
        redirectUris: c.redirectUris,
        logoutUris: c.logoutUris,
        allowedScopes: c.allowedScopes,
        isActive: c.isActive,
        isFirstParty: c.isFirstParty,
        organizationId: c.organizationId,
        applicationId: c.applicationId,
        ownerUserId: c.ownerUserId,
        hasClientSecret: Boolean(c.clientSecretHash) || creds.some((cr) => cr.clientId === c.clientId && cr.isActive),
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      })),
      services,
      credentials: creds.map(serializeCred),
      iamIdentityUrl,
      oidcDiscoveryUrl: `${issuer}/.well-known/openid-configuration`,
      redirectUris: primaryClient?.redirectUris || [],
      logoutUris: primaryClient?.logoutUris || [],
      stats: {
        totalUsers: Math.max(uniqueUsers.size, summary.memberCount),
        activeUsers: uniqueUsers.size,
        successfulLogins,
        failedLogins,
        activeSessions: appSessions.length,
      },
      recentActivity: recentLogs.map((l) => ({
        id: l.id,
        action: l.action,
        status: l.status,
        timestamp: l.timestamp,
        ipAddress: l.ipAddress,
        userAgent: l.userAgent,
      })),
    };
  }

  public static async updateApplication(
    user: User,
    appId: string,
    patch: { name?: string; logoUrl?: string | null; isActive?: boolean },
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const now = new Date();
    const updated = await ResilientStore.applications.upsert({
      ...app,
      name: patch.name !== undefined ? patch.name.trim() : app.name,
      logoUrl: patch.logoUrl !== undefined ? patch.logoUrl : app.logoUrl,
      isActive: patch.isActive !== undefined ? patch.isActive : app.isActive,
      version: (app.version ?? 1) + 1,
      updatedAt: now,
    });

    if (patch.logoUrl !== undefined) {
      const existingBranding = await ResilientStore.brandings.findByApplicationId(app.id);
      if (existingBranding) {
        await ResilientStore.brandings.upsert({
          ...existingBranding,
          logoUrl: patch.logoUrl,
          version: (existingBranding.version ?? 1) + 1,
          updatedAt: now,
        });
      }
      const currentSummary = await this.buildSummary(updated);
      if (currentSummary.organizationId) {
        await OrganizationService.updateOrganization(
          currentSummary.organizationId,
          user.id,
          { logoUrl: patch.logoUrl },
          ipAddress,
          userAgent
        );
      }
    }

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'APPLICATION_UPDATED',
      resourceType: 'APPLICATION',
      resourceId: app.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { fields: Object.keys(patch) },
    });

    return this.buildSummary(updated);
  }

  public static async deleteApplication(
    user: User,
    appId: string,
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    await ResilientStore.applications.deleteById(app.id);

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'APPLICATION_DELETED',
      resourceType: 'APPLICATION',
      resourceId: app.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { name: app.name },
    });

    return { deleted: true };
  }

  public static async updateAuthenticationConfig(
    user: User,
    appId: string,
    cfg: {
      identifiers: { email: boolean; username: boolean };
      methods: { password: boolean; emailOtp: boolean; authenticator: boolean; google: boolean };
      mfa: { enabled: boolean; required: boolean };
    },
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const existing = await ResilientStore.authConfigs.findByApplicationId(app.id);
    const now = new Date();

    const saved = await ResilientStore.authConfigs.upsert({
      id: existing?.id ?? crypto.randomUUID(),
      applicationId: app.id,
      identifiersEmail: cfg.identifiers.email,
      identifiersUsername: cfg.identifiers.username,
      methodPassword: cfg.methods.password,
      methodEmailOtp: cfg.methods.emailOtp,
      methodAuthenticator: cfg.methods.authenticator,
      methodGoogle: cfg.methods.google,
      mfaEnabled: cfg.mfa.enabled,
      mfaRequired: cfg.mfa.required,
      version: (existing?.version ?? 0) + 1,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });

    // Propagate mfaRequired to B2B org if linked
    const summary = await this.buildSummary(app);

    if (summary.organizationId) {
      await OrganizationService.updateOrganization(
        summary.organizationId,
        user.id,
        { requireMfa: cfg.mfa.required },
        ipAddress,
        userAgent
      );
    }

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'APPLICATION_AUTH_CONFIG_UPDATED',
      resourceType: 'APPLICATION',
      resourceId: app.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    return toAuthConfigDto(saved);
  }

  public static async updateBranding(
    user: User,
    appId: string,
    data: {
      appName?: string | null;
      orgName?: string | null;
      logoUrl?: string | null;
      faviconUrl?: string | null;
      primaryColor?: string;
      buttonColor?: string;
      cardTitle?: string | null;
      cardSubtitle?: string | null;
      backgroundColor?: string;
      borderRadius?: string;
      allowSignup?: boolean;
      allowForgotPassword?: boolean;
      requireMfa?: boolean;
    },
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const summary = await this.buildSummary(app);
    const existing = await ResilientStore.brandings.findByApplicationId(app.id);
    const now = new Date();

    const saved: ApplicationBranding = await ResilientStore.brandings.upsert({
      id: existing?.id ?? crypto.randomUUID(),
      applicationId: app.id,
      organizationId: summary.organizationId ?? existing?.organizationId ?? null,
      appName: data.appName !== undefined ? sanitizeBrandingText(data.appName) : existing?.appName ?? app.name,
      orgName: data.orgName !== undefined ? sanitizeBrandingText(data.orgName) : existing?.orgName ?? summary.organizationSlug,
      logoUrl: data.logoUrl !== undefined ? data.logoUrl : existing?.logoUrl ?? app.logoUrl,
      faviconUrl: data.faviconUrl !== undefined ? data.faviconUrl : existing?.faviconUrl ?? null,
      primaryColor: data.primaryColor ?? existing?.primaryColor ?? '#6C47FF',
      buttonColor: data.buttonColor ?? existing?.buttonColor ?? data.primaryColor ?? '#6C47FF',
      cardTitle: data.cardTitle !== undefined ? sanitizeBrandingText(data.cardTitle) : existing?.cardTitle ?? `Sign in to ${app.name}`,
      cardSubtitle: data.cardSubtitle !== undefined ? sanitizeBrandingText(data.cardSubtitle) : existing?.cardSubtitle ?? 'Welcome back! Please sign in to continue.',
      backgroundColor: data.backgroundColor ?? existing?.backgroundColor ?? '#F6F6F6',
      borderRadius: data.borderRadius ?? existing?.borderRadius ?? '12px',
      enabledMethods: existing?.enabledMethods ?? null,
      allowSignup: data.allowSignup ?? existing?.allowSignup ?? true,
      allowForgotPassword: data.allowForgotPassword ?? existing?.allowForgotPassword ?? true,
      version: (existing?.version ?? 0) + 1,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });

    if (data.logoUrl !== undefined) {
      await ResilientStore.applications.upsert({
        ...app,
        logoUrl: data.logoUrl,
        version: (app.version ?? 1) + 1,
        updatedAt: now,
      });
    }

    if (summary.organizationId) {
      await OrganizationService.updateOrganization(
        summary.organizationId,
        user.id,
        {
          ...(data.orgName ? { name: data.orgName } : {}),
          ...(data.logoUrl !== undefined ? { logoUrl: data.logoUrl } : {}),
          ...(data.primaryColor ? { primaryColor: data.primaryColor } : {}),
          ...(data.cardTitle !== undefined ? { loginTitle: data.cardTitle } : {}),
          ...(data.requireMfa !== undefined ? { requireMfa: data.requireMfa } : {}),
        },
        ipAddress,
        userAgent
      );
    }

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'APPLICATION_BRANDING_UPDATED',
      resourceType: 'APPLICATION',
      resourceId: app.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    return saved;
  }

  public static async updateRedirects(
    user: User,
    appId: string,
    payload: { clientId?: string; redirectUris: string[]; logoutUris: string[] },
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const clients = await ResilientStore.oauthClients.findByApplicationId(app.id);
    const target = payload.clientId
      ? clients.find((c) => c.clientId === payload.clientId)
      : clients[0];

    if (!target) {
      throw new NotFoundError('OAuth client not found for this application.', 'CLIENT_NOT_FOUND');
    }

    const updated = await ResilientStore.oauthClients.upsert({
      ...target,
      redirectUris: payload.redirectUris,
      logoutUris: payload.logoutUris,
      version: (target.version ?? 1) + 1,
      updatedAt: new Date(),
    });

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'APPLICATION_REDIRECTS_UPDATED',
      resourceType: 'OAUTH_CLIENT',
      resourceId: updated.clientId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    return updated;
  }

  public static async createCredential(
    user: User,
    appId: string,
    options: { clientId?: string; name?: string },
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const clients = await ResilientStore.oauthClients.findByApplicationId(app.id);
    const target = options.clientId
      ? clients.find((c) => c.clientId === options.clientId)
      : clients[0];
    if (!target) throw new NotFoundError('Client not found.', 'CLIENT_NOT_FOUND');

    const { rawSecret, secretHash, secretPrefix, secretMask } = buildSecretPair();
    const now = new Date();
    const cred = await ResilientStore.credentials.upsert({
      id: crypto.randomUUID(),
      clientId: target.clientId,
      environmentId: target.environmentId,
      name: options.name?.trim() || 'Secret Key',
      secretPrefix,
      secretMask,
      secretHash,
      isActive: true,
      lastUsedAt: null,
      rotatedAt: null,
      revokedAt: null,
      createdByUserId: user.id,
      createdAt: now,
      updatedAt: now,
    });

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'CREDENTIAL_CREATED',
      resourceType: 'OAUTH_CLIENT',
      resourceId: target.clientId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { secretMask },
    });

    return { credential: serializeCred(cred), rawSecret };
  }

  public static async rotateCredential(
    user: User,
    appId: string,
    credId: string,
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const clients = await ResilientStore.oauthClients.findByApplicationId(app.id);
    const creds = await ResilientStore.credentials.listByClientIds(clients.map((c) => c.clientId));
    const existing = creds.find((c) => c.id === credId);
    if (!existing) throw new NotFoundError('Credential not found.', 'CREDENTIAL_NOT_FOUND');

    const now = new Date();
    await ResilientStore.credentials.upsert({
      ...existing,
      isActive: false,
      rotatedAt: now,
      revokedAt: now,
      updatedAt: now,
    });

    const { rawSecret, secretHash, secretPrefix, secretMask } = buildSecretPair();
    const created = await ResilientStore.credentials.upsert({
      id: crypto.randomUUID(),
      clientId: existing.clientId,
      environmentId: existing.environmentId,
      name: existing.name,
      secretPrefix,
      secretMask,
      secretHash,
      isActive: true,
      lastUsedAt: null,
      rotatedAt: now,
      revokedAt: null,
      createdByUserId: user.id,
      createdAt: now,
      updatedAt: now,
    });

    const client = clients.find((c) => c.clientId === existing.clientId);
    if (client) {
      await ResilientStore.oauthClients.upsert({
        ...client,
        clientSecretHash: secretHash,
        version: (client.version ?? 1) + 1,
        updatedAt: now,
      });
    }

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'CREDENTIAL_ROTATED',
      resourceType: 'OAUTH_CLIENT',
      resourceId: existing.clientId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { oldSecretMask: existing.secretMask, newSecretMask: secretMask },
    });

    return { credential: serializeCred(created), rawSecret };
  }

  public static async revokeCredential(
    user: User,
    appId: string,
    credId: string,
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const clients = await ResilientStore.oauthClients.findByApplicationId(app.id);
    const creds = await ResilientStore.credentials.listByClientIds(clients.map((c) => c.clientId));
    const existing = creds.find((c) => c.id === credId);
    if (!existing) throw new NotFoundError('Credential not found.', 'CREDENTIAL_NOT_FOUND');

    const now = new Date();
    const updated = await ResilientStore.credentials.upsert({
      ...existing,
      isActive: false,
      revokedAt: now,
      updatedAt: now,
    });

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'CREDENTIAL_REVOKED',
      resourceType: 'OAUTH_CLIENT',
      resourceId: existing.clientId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { secretMask: existing.secretMask },
    });

    return serializeCred(updated);
  }

  public static async addServiceToB2BApp(
    user: User,
    appId: string,
    input: {
      name: string;
      serviceKey: string;
      appname: string;
      appUrl: string;
      redirectUri: string;
      logoutUrl?: string | null;
      logoUrl?: string | null;
      accessPolicy: 'RBAC' | 'ALL_MEMBERS';
      clientType: 'CONFIDENTIAL' | 'PUBLIC';
    },
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    if (app.applicationType !== 'B2B') {
      throw new BadRequestError('Services can only be added to B2B organization applications.', 'B2B_ONLY');
    }

    const summary = await this.buildSummary(app);
    if (!summary.organizationId) {
      throw new BadRequestError('No organization is linked to this B2B application.', 'TENANT_NOT_FOUND');
    }

    const existingAppname = await ResilientStore.oauthClients.findByClientIdOrAppname(input.appname);
    if (existingAppname) {
      throw new ConflictError(`Service identifier '${input.appname}' already exists.`, 'APPNAME_EXISTS');
    }

    const envs = await ResilientStore.applicationEnvironments.listByApplication(app.id);
    const devEnv = envs.find((e) => e.slug === 'dev');
    const now = new Date();
    const clientId = `app_${crypto.randomBytes(6).toString('hex')}`;
    const { rawSecret, secretHash, secretPrefix, secretMask } = buildSecretPair();

    const client = await ResilientStore.oauthClients.upsert({
      id: clientId,
      clientId,
      appname: input.appname.toUpperCase(),
      clientSecretHash: input.clientType === 'CONFIDENTIAL' ? secretHash : null,
      name: input.name.trim(),
      clientType: input.clientType,
      redirectUris: [input.redirectUri],
      logoutUris: input.logoutUrl ? [input.logoutUrl] : [input.appUrl],
      allowedScopes: ['openid', 'profile', 'email', 'offline_access'],
      isActive: true,
      isFirstParty: true,
      organizationId: summary.organizationId,
      applicationId: app.id,
      environmentId: devEnv?.id ?? null,
      ownerUserId: user.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    const cred = await ResilientStore.credentials.upsert({
      id: crypto.randomUUID(),
      clientId: client.clientId,
      environmentId: devEnv?.id ?? null,
      name: `${input.name.trim()} Secret`,
      secretPrefix,
      secretMask,
      secretHash,
      isActive: true,
      lastUsedAt: null,
      rotatedAt: null,
      revokedAt: null,
      createdByUserId: user.id,
      createdAt: now,
      updatedAt: now,
    });

    const service = await ResilientStore.services.upsert({
      id: crypto.randomUUID(),
      organizationId: summary.organizationId,
      applicationId: app.id,
      oauthClientId: client.clientId,
      name: input.name.trim(),
      serviceKey: input.serviceKey,
      appname: input.appname.toUpperCase(),
      appUrl: input.appUrl,
      logoutUrl: input.logoutUrl ?? input.appUrl,
      logoUrl: input.logoUrl ?? summary.logoUrl,
      accessPolicy: input.accessPolicy,
      isActive: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    // Grant creator access automatically
    const creatorMem = await ResilientStore.memberships.findByUserAndOrg(user.id, summary.organizationId);
    if (creatorMem) {
      await ResilientStore.serviceAccesses.upsert({
        id: crypto.randomUUID(),
        serviceId: service.id,
        userId: user.id,
        membershipId: creatorMem.id,
        granted: true,
        grantedByUserId: user.id,
        version: 1,
        revokedAt: null,
        createdAt: now,
        updatedAt: now,
      });
    }

    const base = (env.APP_BASE_URL || 'http://localhost:5000').replace(/\/$/, '');
    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'B2B_SERVICE_CREATED',
      resourceType: 'SERVICE',
      resourceId: service.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { appname: service.appname, serviceKey: service.serviceKey },
    });

    return {
      service,
      credential: serializeCred(cred),
      iamSecretKey: rawSecret,
      iamIdentityUrl: `${base}/oauth/authorize?appname=${encodeURIComponent(service.appname)}`,
    };
  }

  public static async getApplicationUsersAndMatrix(user: User, appId: string) {
    const app = await this.assertManageApplication(user, appId);
    const summary = await this.buildSummary(app);

    if (!summary.organizationId) {
      const clients = await ResilientStore.oauthClients.findByApplicationId(app.id);
      const clientIds = clients.map((c) => c.clientId);
      const sessions = await ResilientStore.applicationSessions.listActiveForClientIds(clientIds);
      const userIds = Array.from(new Set(sessions.map((s) => s.userId)));
      const users = (await Promise.all(userIds.map((uid) => ResilientStore.users.findById(uid)))).filter(
        (u): u is User => Boolean(u)
      );
      return {
        mode: 'CONSUMER' as const,
        services: [],
        employees: users.map((u) => ({
          userId: u.id,
          email: u.email,
          username: u.username,
          firstName: u.firstName,
          lastName: u.lastName,
          userStatus: u.status,
          role: 'MEMBER' as TenantRole,
          department: null,
          allowedServices: [],
          joinedAt: u.createdAt,
        })),
        invitations: [],
        activeSessions: sessions,
      };
    }

    const [members, services, invitations, clients] = await Promise.all([
      ResilientStore.memberships.listByOrganization(summary.organizationId),
      ResilientStore.services.listByOrganization(summary.organizationId),
      ResilientStore.invitations.listByOrganization(summary.organizationId),
      ResilientStore.oauthClients.findByApplicationId(app.id),
    ]);

    const serviceIds = services.map((s) => s.id);
    const accesses = await ResilientStore.serviceAccesses.listByServiceIds(serviceIds);
    const activeSessions = await ResilientStore.applicationSessions.listActiveForClientIds(
      clients.map((c) => c.clientId)
    );

    const employees = members.map((m) => {
      const grantedSet = new Set<string>(m.allowedServices ?? []);
      for (const svc of services) {
        const explicit = accesses.find((a) => a.serviceId === svc.id && a.userId === m.userId);
        if (explicit) {
          if (explicit.revokedAt === null && explicit.granted) {
            grantedSet.add(svc.serviceKey);
          } else {
            grantedSet.delete(svc.serviceKey);
          }
        }
      }

      return {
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
        allowedServices: Array.from(grantedSet),
        joinedAt: m.createdAt,
      };
    });

    return {
      mode: 'B2B' as const,
      organizationId: summary.organizationId,
      services,
      employees,
      invitations,
      activeSessions,
    };
  }

  public static async inviteEmployeeToApp(
    user: User,
    appId: string,
    payload: {
      email: string;
      role: TenantRole;
      department?: string | null;
      allowedServices: string[];
    },
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const summary = await this.buildSummary(app);
    if (!summary.organizationId) {
      throw new BadRequestError('Invitations require a B2B Organization application.', 'B2B_ONLY');
    }

    const emailLower = payload.email.toLowerCase().trim();
    const existingUser = await ResilientStore.users.findByEmail(emailLower);

    if (existingUser) {
      const member = await OrganizationService.addMember(
        summary.organizationId,
        user.id,
        emailLower,
        payload.role,
        ipAddress,
        userAgent,
        { department: payload.department ?? null, allowedServices: payload.allowedServices }
      );
      return { status: 'ADDED', member };
    }

    const now = new Date();
    const rawToken = generateSecureToken(24);
    const inv = await ResilientStore.invitations.upsert({
      id: crypto.randomUUID(),
      organizationId: summary.organizationId,
      email: emailLower,
      role: payload.role,
      department: payload.department ?? null,
      allowedServices: payload.allowedServices,
      tokenHash: hashToken(rawToken),
      status: 'PENDING',
      invitedByUserId: user.id,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      acceptedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    const signupUrl = `${(env.FRONTEND_URL || 'http://localhost:3001').replace(/\/$/, '')}/signup?invite=${rawToken}`;
    await EmailService.sendSecurityNotificationEmail(emailLower, emailLower.split('@')[0], {
      action: `Invited to ${summary.branding.orgName || app.name} (${signupUrl})`,
      timestamp: now,
      ipAddress,
      userAgent,
    });

    return { status: 'INVITED', invitation: inv };
  }

  public static async updateEmployeeServices(
    user: User,
    appId: string,
    targetUserId: string,
    payload: { role?: TenantRole; department?: string | null; allowedServices: string[] },
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const summary = await this.buildSummary(app);
    if (!summary.organizationId) {
      throw new BadRequestError('Service permissions require a B2B organization.', 'B2B_ONLY');
    }

    await AuthorizationService.assertTenantAccess(user, summary.organizationId, ['member:update_role'], {
      ipAddress,
      userAgent,
    });

    const existing = await ResilientStore.memberships.findByUserAndOrg(targetUserId, summary.organizationId);
    if (!existing) throw new NotFoundError('Employee membership not found.', 'MEMBERSHIP_NOT_FOUND');

    const updated = await OrganizationService.updateMemberRole(
      summary.organizationId,
      user.id,
      targetUserId,
      payload.role ?? existing.role,
      ipAddress,
      userAgent,
      {
        department: payload.department !== undefined ? payload.department : existing.department,
        allowedServices: payload.allowedServices,
      }
    );

    // Revoke active application sessions & refresh tokens concurrently for removed services
    const services = await ResilientStore.services.listByOrganization(summary.organizationId);
    const removedServices = services.filter(
      (svc) => !payload.allowedServices.includes(svc.serviceKey) && svc.oauthClientId
    );
    await Promise.all(
      removedServices.flatMap((svc) => [
        SessionService.revokeApplicationSession({ userId: targetUserId, clientId: svc.oauthClientId! }),
        ResilientStore.oauthRefreshTokens.revokeForUserAndClient(targetUserId, svc.oauthClientId!),
      ])
    );

    return updated;
  }

  public static async removeEmployee(
    user: User,
    appId: string,
    targetUserId: string,
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const summary = await this.buildSummary(app);
    if (!summary.organizationId) throw new BadRequestError('B2B organization required.', 'B2B_ONLY');

    await AuthorizationService.assertTenantAccess(user, summary.organizationId, ['member:remove'], {
      ipAddress,
      userAgent,
    });

    const clients = await ResilientStore.oauthClients.findByApplicationId(app.id);
    for (const c of clients) {
      await Promise.all([
        SessionService.revokeApplicationSession({ userId: targetUserId, clientId: c.clientId }),
        ResilientStore.oauthRefreshTokens.revokeForUserAndClient(targetUserId, c.clientId),
      ]);
    }

    return OrganizationService.removeMember(
      summary.organizationId,
      user.id,
      targetUserId,
      ipAddress,
      userAgent
    );
  }
}
