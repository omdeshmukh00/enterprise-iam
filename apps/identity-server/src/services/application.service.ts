import crypto from 'crypto';
import {
  Application,
  ApplicationAuthenticationConfig,
  ApplicationBranding,
  ApplicationCredential,
  ApplicationEnvironment,
  ApplicationSsoConnection,
  OAuthClient,
  Service,
  TenantRole,
  User,
} from '@prisma/client';
import { ResilientStore } from '../db/resilientStore.js';
import { ReadCache } from '../db/readCache.js';
import { AuthorizationService } from './authorization.service.js';
import { OrganizationService } from './organization.service.js';
import { AuditService } from './audit.service.js';
import { SessionService } from './session.service.js';
import { PasswordService } from './password.service.js';
import { EmailService } from './email.service.js';
import { DEFAULT_GOOGLE_SCOPES, normalizeDomain } from './accessPolicy.service.js';
import { encryptSecret } from '../crypto/encryption.js';
import { env } from '../config/env.js';
import { generateSecureToken, hashToken } from '../utils/tokens.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';

function slugify(input: string, fallback = 'app'): string {
  const s = input
    .toLowerCase()
    .trim()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join('-');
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

function toAccessPolicyDto(cfg: ApplicationAuthenticationConfig | null) {
  return {
    accessMode: ((cfg?.accessMode || 'OPEN').toUpperCase() as 'OPEN' | 'INVITE_ONLY' | 'WAITLIST'),
    allowlistEnabled: Boolean(cfg?.allowlistEnabled),
    allowlistIdentifiers: cfg?.allowlistIdentifiers ?? [],
  };
}

function serializeSsoConnection(conn: ApplicationSsoConnection) {
  return {
    id: conn.id,
    applicationId: conn.applicationId,
    provider: conn.provider,
    type: conn.type,
    enabled: conn.enabled,
    useCustomCredentials: conn.useCustomCredentials,
    customClientId: conn.customClientId,
    hasCustomClientSecret: Boolean(conn.customClientSecretEncrypted),
    customClientSecretMask: conn.customClientSecretMask,
    customAppName: conn.customAppName ?? null,
    allowedDomains: conn.allowedDomains ?? [],
    scopes: conn.scopes && conn.scopes.length > 0 ? conn.scopes : DEFAULT_GOOGLE_SCOPES,
    alwaysSelectAccount: Boolean(conn.alwaysSelectAccount),
    linkEmailToExisting: Boolean(conn.linkEmailToExisting),
    authorizedRedirectUri: env.GOOGLE_REDIRECT_URI || 'http://localhost:5000/auth/google/callback',
    updatedAt: conn.updatedAt,
  };
}

function maskOAuthSecret(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 8) return '••••' + trimmed.slice(-2);
  return `${trimmed.slice(0, 7)}••••${trimmed.slice(-4)}`;
}

async function ensureGoogleSsoConnection(
  applicationId: string,
  enabled: boolean
): Promise<ApplicationSsoConnection> {
  const existing = await ResilientStore.ssoConnections.findByApplicationAndProvider(
    applicationId,
    'google'
  );
  const now = new Date();
  if (existing) {
    if (existing.enabled === enabled) return existing;
    return ResilientStore.ssoConnections.upsert({
      ...existing,
      enabled,
      version: (existing.version ?? 1) + 1,
      updatedAt: now,
    });
  }
  return ResilientStore.ssoConnections.upsert({
    id: crypto.randomUUID(),
    applicationId,
    provider: 'google',
    type: 'SOCIAL',
    enabled,
    useCustomCredentials: false,
    customClientId: null,
    customClientSecretEncrypted: null,
    customClientSecretMask: null,
    customAppName: null,
    allowedDomains: [],
    scopes: DEFAULT_GOOGLE_SCOPES,
    alwaysSelectAccount: false,
    linkEmailToExisting: true,
    version: 1,
    createdAt: now,
    updatedAt: now,
  });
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

  private static async buildSummaryBundle(app: Application) {
    const [envs, authCfg, branding, clients, ssoConnections, appUsers] = await Promise.all([
      ResilientStore.applicationEnvironments.listByApplication(app.id),
      ResilientStore.authConfigs.findByApplicationId(app.id),
      ResilientStore.brandings.findByApplicationId(app.id),
      ResilientStore.oauthClients.findByApplicationId(app.id),
      ResilientStore.ssoConnections.listByApplication(app.id),
      ResilientStore.appServiceUsers.listByApplication(app.id),
    ]);

    const primaryClient = clients[0] || null;
    const orgId = primaryClient?.organizationId || null;
    const [org, services, members] = await Promise.all([
      orgId ? ResilientStore.organizations.findById(orgId) : Promise.resolve(null),
      orgId ? ResilientStore.services.listByOrganization(orgId) : Promise.resolve([]),
      orgId ? ResilientStore.memberships.listByOrganization(orgId) : Promise.resolve([]),
    ]);

    const summary = {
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
      memberCount: appUsers.length > 0 ? appUsers.length : members.length,
      hasProductionEnvironment: envs.some((e) => e.slug === 'prod' && e.isActive),
      authConfig: toAuthConfigDto(authCfg),
      accessPolicy: toAccessPolicyDto(authCfg),
      ssoConnections: ssoConnections.map(serializeSsoConnection),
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

    return { summary, envs, clients, services, appUsers };
  }

  private static async buildSummary(app: Application) {
    const bundle = await this.buildSummaryBundle(app);
    return bundle.summary;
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

    const [devEnv] = await Promise.all([
      ResilientStore.applicationEnvironments.upsert({
        id: crypto.randomUUID(),
        applicationId: app.id,
        name: 'development',
        slug: 'dev',
        domain: `${appSlug}.identityhub.local`,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      }),
      ResilientStore.applicationEnvironments.upsert({
        id: crypto.randomUUID(),
        applicationId: app.id,
        name: 'production',
        slug: 'prod',
        domain: null,
        isActive: false,
        createdAt: now,
        updatedAt: now,
      }),
    ]);

    const ac = input.authConfig || {
      identifiers: { email: true, username: false },
      methods: { password: true, emailOtp: true, authenticator: false, google: false },
      mfa: { enabled: false, required: false },
    };

    await Promise.all([
      ResilientStore.authConfigs.upsert({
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
        accessMode: 'OPEN',
        allowlistEnabled: false,
        allowlistIdentifiers: [],
        version: 1,
        createdAt: now,
        updatedAt: now,
      }),
      ensureGoogleSsoConnection(app.id, ac.methods.google),
    ]);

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

      const clientId = `app_${crypto.randomBytes(6).toString('hex')}`;
      const { rawSecret, secretHash, secretPrefix, secretMask } = buildSecretPair();
      rawSecrets[clientId] = rawSecret;

      const [, client] = await Promise.all([
        ResilientStore.brandings.upsert({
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
        }),
        ResilientStore.oauthClients.upsert({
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
        }),
      ]);

      const [, service, creatorMem] = await Promise.all([
        ResilientStore.credentials.upsert({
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
        }),
        ResilientStore.services.upsert({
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
        }),
        ResilientStore.memberships.findByUserAndOrg(user.id, createdOrg.id),
      ]);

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
    const clientId = `app_${crypto.randomBytes(6).toString('hex')}`;
    const { rawSecret, secretHash, secretPrefix, secretMask } = buildSecretPair();
    rawSecrets[clientId] = rawSecret;
    const redirectUri = input.redirectUri || 'http://localhost:4000/api/auth/callback';

    const [, client] = await Promise.all([
      ResilientStore.brandings.upsert({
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
      }),
      ResilientStore.oauthClients.upsert({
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
      }),
    ]);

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
    const cacheKey = `details:${user.id}:${appId}`;
    if (ReadCache.isEnabled()) {
      const cached = ReadCache.get<Awaited<ReturnType<typeof ApplicationService.computeApplicationDetails>>>(
        'application_details',
        cacheKey
      );
      if (cached) return cached;
    }

    const result = await this.computeApplicationDetails(user, appId);
    ReadCache.set('application_details', cacheKey, result, 60_000);
    return result;
  }

  private static async computeApplicationDetails(user: User, appId: string) {
    const app = await this.assertManageApplication(user, appId);
    const { summary, envs, clients, services: rawServices } = await this.buildSummaryBundle(app);

    const clientIds = clients.map((c) => c.clientId);
    const [creds, appSessions, recentLogs] = await Promise.all([
      ResilientStore.credentials.listByClientIds(clientIds),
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
    const uniqueUsers = new Set(appSessions.map((s) => s.appUserId || s.userId).filter(Boolean));

    const result = {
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
    return result;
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
      accessMode: existing?.accessMode ?? 'OPEN',
      allowlistEnabled: existing?.allowlistEnabled ?? false,
      allowlistIdentifiers: existing?.allowlistIdentifiers ?? [],
      version: (existing?.version ?? 0) + 1,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });

    await ensureGoogleSsoConnection(app.id, cfg.methods.google);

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
    const { summary, clients, services, appUsers } = await this.buildSummaryBundle(app);
    const clientIds = clients.map((c) => c.clientId);
    const activeSessions = await ResilientStore.applicationSessions.listActiveForClientIds(clientIds);

    if (!summary.organizationId) {
      return {
        mode: 'CONSUMER' as const,
        services: [],
        employees: appUsers.map((u) => ({
          id: u.id,
          userId: u.id,
          email: u.email,
          username: u.username,
          firstName: u.firstName,
          lastName: u.lastName,
          userStatus: u.status,
          systemRole: 'USER' as const,
          role: u.role,
          department: u.department,
          allowedServices: u.allowedServices ?? [],
          joinedAt: u.createdAt,
        })),
        invitations: [],
        activeSessions,
      };
    }

    const [invitations, accesses] = await Promise.all([
      ResilientStore.invitations.listByOrganization(summary.organizationId),
      ResilientStore.serviceAccesses.listByServiceIds(services.map((s) => s.id)),
    ]);

    const employees = appUsers.map((u) => {
      const grantedSet = new Set<string>(u.allowedServices ?? []);
      for (const svc of services) {
        const explicit = accesses.find((a) => a.serviceId === svc.id && a.appUserId === u.id);
        if (explicit) {
          if (explicit.revokedAt === null && explicit.granted) {
            grantedSet.add(svc.serviceKey);
          } else {
            grantedSet.delete(svc.serviceKey);
          }
        }
      }

      return {
        id: u.id,
        userId: u.id,
        email: u.email,
        username: u.username,
        firstName: u.firstName,
        lastName: u.lastName,
        userStatus: u.status,
        systemRole: 'USER' as const,
        role: u.role,
        department: u.department,
        allowedServices: Array.from(grantedSet),
        joinedAt: u.createdAt,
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
      firstName?: string;
      lastName?: string;
      username?: string;
      password?: string;
      role: TenantRole;
      department?: string | null;
      allowedServices: string[];
    },
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const summary = await this.buildSummary(app);
    const emailLower = payload.email.toLowerCase().trim();
    const existingAppUser = await ResilientStore.appServiceUsers.findByEmail(app.id, emailLower);
    const services = summary.organizationId
      ? await ResilientStore.services.listByOrganization(summary.organizationId)
      : [];

    const syncAppUserServiceAccesses = async (appUserId: string, allowed: string[]) => {
      const now = new Date();
      for (const svc of services) {
        const granted = allowed.includes(svc.serviceKey);
        await ResilientStore.serviceAccesses.upsert({
          id: crypto.randomUUID(),
          serviceId: svc.id,
          userId: null,
          appUserId,
          membershipId: null,
          granted,
          grantedByUserId: user.id,
          version: 1,
          revokedAt: granted ? null : now,
          createdAt: now,
          updatedAt: now,
        });
      }
    };

    if (existingAppUser) {
      const patch: Partial<typeof existingAppUser> = {
        role: payload.role,
        department: payload.department !== undefined ? payload.department : existingAppUser.department,
        allowedServices: payload.allowedServices,
      };
      if (payload.password) {
        patch.passwordHash = await PasswordService.hashPassword(payload.password);
      }
      const updated = await ResilientStore.appServiceUsers.update(existingAppUser.id, patch);
      await syncAppUserServiceAccesses(updated.id, payload.allowedServices);
      return { status: 'ADDED', appUser: updated };
    }

    if (payload.password) {
      const passwordHash = await PasswordService.hashPassword(payload.password);
      const localPart = emailLower.split('@')[0] || 'User';
      const created = await ResilientStore.appServiceUsers.create({
        applicationId: app.id,
        organizationId: summary.organizationId ?? null,
        email: emailLower,
        username: payload.username?.toLowerCase().trim() ?? null,
        passwordHash,
        firstName: (payload.firstName || localPart).trim(),
        lastName: (payload.lastName || 'User').trim(),
        role: payload.role,
        department: payload.department ?? null,
        allowedServices: payload.allowedServices,
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: new Date(),
      });
      await syncAppUserServiceAccesses(created.id, payload.allowedServices);

      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'APP_USER_CREATED',
        resourceType: 'APP_SERVICE_USER',
        resourceId: created.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
        metadata: { applicationId: app.id, email: created.email, allowedServices: payload.allowedServices },
      });

      return { status: 'CREATED', appUser: created };
    }

    if (!summary.organizationId) {
      throw new BadRequestError(
        'Initial password is required when adding users to a Consumer application directly.',
        'PASSWORD_REQUIRED'
      );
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

    const signupUrl = `${(env.FRONTEND_URL || 'http://localhost:3001').replace(/\/$/, '')}/signup?app_id=${app.id}&invite=${rawToken}`;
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

    const appUser = await ResilientStore.appServiceUsers.findById(targetUserId);
    if (appUser && appUser.applicationId === app.id) {
      const updated = await ResilientStore.appServiceUsers.update(appUser.id, {
        role: payload.role ?? appUser.role,
        department: payload.department !== undefined ? payload.department : appUser.department,
        allowedServices: payload.allowedServices,
      });

      if (summary.organizationId) {
        const services = await ResilientStore.services.listByOrganization(summary.organizationId);
        const now = new Date();
        for (const svc of services) {
          const granted = payload.allowedServices.includes(svc.serviceKey);
          await ResilientStore.serviceAccesses.upsert({
            id: crypto.randomUUID(),
            serviceId: svc.id,
            userId: null,
            appUserId: appUser.id,
            membershipId: null,
            granted,
            grantedByUserId: user.id,
            version: 1,
            revokedAt: granted ? null : now,
            createdAt: now,
            updatedAt: now,
          });
        }

        const removedServices = services.filter(
          (svc) => !payload.allowedServices.includes(svc.serviceKey) && svc.oauthClientId
        );
        await Promise.all(
          removedServices.flatMap((svc) => [
            SessionService.revokeApplicationSession({
              appUserId: appUser.id,
              clientId: svc.oauthClientId!,
            }),
            ResilientStore.oauthRefreshTokens.revokeForActorAndClient(
              { appUserId: appUser.id },
              svc.oauthClientId!
            ),
          ])
        );
      }

      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'APP_USER_PERMISSIONS_UPDATED',
        resourceType: 'APP_SERVICE_USER',
        resourceId: appUser.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
        metadata: { allowedServices: payload.allowedServices, role: updated.role },
      });

      return updated;
    }

    if (!summary.organizationId) {
      throw new NotFoundError('Application user not found.', 'USER_NOT_FOUND');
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

  public static async updateAppUserStatus(
    user: User,
    appId: string,
    targetUserId: string,
    status: 'ACTIVE' | 'SUSPENDED',
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const appUser = await ResilientStore.appServiceUsers.findById(targetUserId);
    if (!appUser || appUser.applicationId !== app.id) {
      throw new NotFoundError('Application user not found.', 'USER_NOT_FOUND');
    }

    const updated = await ResilientStore.appServiceUsers.update(appUser.id, { status });
    if (status === 'SUSPENDED') {
      await Promise.all([
        ResilientStore.appServiceSessions.revokeAllForUser(appUser.id),
        ResilientStore.applicationSessions.revokeAllForActor({ appUserId: appUser.id }),
        ResilientStore.oauthRefreshTokens.revokeForActorAndClient({ appUserId: appUser.id }),
      ]);
    }

    await AuditService.logEvent({
      actorUserId: user.id,
      action: status === 'SUSPENDED' ? 'APP_USER_SUSPENDED' : 'APP_USER_RESTORED',
      resourceType: 'APP_SERVICE_USER',
      resourceId: appUser.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    return updated;
  }

  public static async revokeAppUserSessions(
    user: User,
    appId: string,
    targetUserId: string,
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const appUser = await ResilientStore.appServiceUsers.findById(targetUserId);
    if (!appUser || appUser.applicationId !== app.id) {
      throw new NotFoundError('Application user not found.', 'USER_NOT_FOUND');
    }

    const [centralRevoked, appSessRevoked] = await Promise.all([
      ResilientStore.appServiceSessions.revokeAllForUser(appUser.id),
      ResilientStore.applicationSessions.revokeAllForActor({ appUserId: appUser.id }),
      ResilientStore.oauthRefreshTokens.revokeForActorAndClient({ appUserId: appUser.id }),
    ]);

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'APP_USER_SESSIONS_REVOKED',
      resourceType: 'APP_SERVICE_USER',
      resourceId: appUser.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    return { revokedCount: centralRevoked + appSessRevoked };
  }

  public static async removeEmployee(
    user: User,
    appId: string,
    targetUserId: string,
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const appUser = await ResilientStore.appServiceUsers.findById(targetUserId);
    if (appUser && appUser.applicationId === app.id) {
      await Promise.all([
        ResilientStore.appServiceSessions.revokeAllForUser(appUser.id),
        ResilientStore.applicationSessions.revokeAllForActor({ appUserId: appUser.id }),
        ResilientStore.oauthRefreshTokens.revokeForActorAndClient({ appUserId: appUser.id }),
      ]);
      await ResilientStore.appServiceUsers.delete(appUser.id);

      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'APP_USER_REMOVED',
        resourceType: 'APP_SERVICE_USER',
        resourceId: appUser.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
        metadata: { email: appUser.email },
      });

      return { removed: true };
    }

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

  public static async getAccessMode(user: User, appId: string) {
    const app = await this.assertManageApplication(user, appId);
    const [cfg, waitlistEntries] = await Promise.all([
      ResilientStore.authConfigs.findByApplicationId(app.id),
      ResilientStore.waitlistEntries.listByApplication(app.id),
    ]);
    return {
      accessPolicy: toAccessPolicyDto(cfg),
      waitlistEntries,
    };
  }

  public static async updateAccessMode(
    user: User,
    appId: string,
    payload: {
      accessMode: 'OPEN' | 'INVITE_ONLY' | 'WAITLIST';
      allowlistEnabled: boolean;
      allowlistIdentifiers: string[];
    },
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const existing = await ResilientStore.authConfigs.findByApplicationId(app.id);
    const now = new Date();
    const normalizedIdentifiers = Array.from(
      new Set(
        (payload.allowlistIdentifiers || [])
          .map((item) => item.trim().toLowerCase())
          .filter(Boolean)
      )
    );

    const saved = await ResilientStore.authConfigs.upsert({
      id: existing?.id ?? crypto.randomUUID(),
      applicationId: app.id,
      identifiersEmail: existing?.identifiersEmail ?? true,
      identifiersUsername: existing?.identifiersUsername ?? false,
      methodPassword: existing?.methodPassword ?? true,
      methodEmailOtp: existing?.methodEmailOtp ?? true,
      methodAuthenticator: existing?.methodAuthenticator ?? false,
      methodGoogle: existing?.methodGoogle ?? false,
      mfaEnabled: existing?.mfaEnabled ?? false,
      mfaRequired: existing?.mfaRequired ?? false,
      accessMode: payload.accessMode,
      allowlistEnabled: payload.allowlistEnabled,
      allowlistIdentifiers: normalizedIdentifiers,
      version: (existing?.version ?? 0) + 1,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'APPLICATION_ACCESS_MODE_UPDATED',
      resourceType: 'APPLICATION',
      resourceId: app.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: {
        accessMode: saved.accessMode,
        allowlistEnabled: saved.allowlistEnabled,
        allowlistCount: saved.allowlistIdentifiers.length,
      },
    });

    return { accessPolicy: toAccessPolicyDto(saved) };
  }

  public static async approveWaitlistEntry(
    user: User,
    appId: string,
    entryId: string,
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const entries = await ResilientStore.waitlistEntries.listByApplication(app.id);
    const entry = entries.find((e) => e.id === entryId);
    if (!entry) {
      throw new NotFoundError('Waitlist entry not found.', 'WAITLIST_ENTRY_NOT_FOUND');
    }

    const now = new Date();
    const updated = await ResilientStore.waitlistEntries.upsert({
      ...entry,
      status: 'APPROVED',
      version: (entry.version ?? 1) + 1,
      updatedAt: now,
    });

    // Also add approved email to allowlistIdentifiers so allowlisted flows succeed cleanly
    const cfg = await ResilientStore.authConfigs.findByApplicationId(app.id);
    if (cfg && !cfg.allowlistIdentifiers.includes(entry.email.toLowerCase())) {
      await ResilientStore.authConfigs.upsert({
        ...cfg,
        allowlistIdentifiers: [...cfg.allowlistIdentifiers, entry.email.toLowerCase()],
        version: (cfg.version ?? 1) + 1,
        updatedAt: now,
      });
    }

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'WAITLIST_ENTRY_APPROVED',
      resourceType: 'APPLICATION',
      resourceId: app.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { email: entry.email },
    });

    return { entry: updated };
  }

  public static async deleteWaitlistEntry(user: User, appId: string, entryId: string) {
    const app = await this.assertManageApplication(user, appId);
    const entries = await ResilientStore.waitlistEntries.listByApplication(app.id);
    const entry = entries.find((e) => e.id === entryId);
    if (!entry) {
      throw new NotFoundError('Waitlist entry not found.', 'WAITLIST_ENTRY_NOT_FOUND');
    }
    await ResilientStore.waitlistEntries.deleteById(entry.id);
    return { deleted: true };
  }

  public static async getSsoConnections(user: User, appId: string) {
    const app = await this.assertManageApplication(user, appId);
    const authCfg = await ResilientStore.authConfigs.findByApplicationId(app.id);
    await ensureGoogleSsoConnection(app.id, Boolean(authCfg?.methodGoogle));
    const list = await ResilientStore.ssoConnections.listByApplication(app.id);
    return {
      ssoConnections: list.map(serializeSsoConnection),
      authorizedRedirectUri: env.GOOGLE_REDIRECT_URI || 'http://localhost:5000/auth/google/callback',
    };
  }

  public static async updateGoogleSsoConnection(
    user: User,
    appId: string,
    payload: {
      enabled: boolean;
      useCustomCredentials: boolean;
      customClientId?: string | null;
      customClientSecret?: string | null;
      customAppName?: string | null;
      allowedDomains?: string[];
      scopes?: string[];
      alwaysSelectAccount?: boolean;
      linkEmailToExisting?: boolean;
    },
    ipAddress?: string,
    userAgent?: string
  ) {
    const app = await this.assertManageApplication(user, appId);
    const existing = await ResilientStore.ssoConnections.findByApplicationAndProvider(
      app.id,
      'google'
    );
    const existingAuthCfg = await ResilientStore.authConfigs.findByApplicationId(app.id);

    // Enforce anti-lockout guard when disabling Google as the sole enabled login method
    if (!payload.enabled && existingAuthCfg) {
      const otherMethod =
        existingAuthCfg.methodPassword ||
        existingAuthCfg.methodEmailOtp ||
        existingAuthCfg.methodAuthenticator;
      if (!otherMethod) {
        throw new BadRequestError(
          'At least one authentication method must remain enabled before disabling Google.',
          'ANTI_LOCKOUT_VIOLATION'
        );
      }
    }

    const trimmedClientId = payload.customClientId?.trim() || existing?.customClientId || null;
    const rawNewSecret = payload.customClientSecret?.trim() || '';

    if (payload.enabled && payload.useCustomCredentials) {
      if (!trimmedClientId) {
        throw new BadRequestError(
          'Google Client ID is required when using custom credentials.',
          'GOOGLE_CLIENT_ID_REQUIRED'
        );
      }
      if (!rawNewSecret && !existing?.customClientSecretEncrypted) {
        throw new BadRequestError(
          'Google Client Secret is required when enabling custom credentials.',
          'GOOGLE_CLIENT_SECRET_REQUIRED'
        );
      }
    }

    let encryptedSecret = existing?.customClientSecretEncrypted ?? null;
    let secretMask = existing?.customClientSecretMask ?? null;
    if (rawNewSecret) {
      encryptedSecret = encryptSecret(rawNewSecret);
      secretMask = maskOAuthSecret(rawNewSecret);
    }

    const cleanedDomains = Array.from(
      new Set((payload.allowedDomains || []).map((d) => normalizeDomain(d)).filter(Boolean))
    ).slice(0, 10);

    const cleanedScopes = Array.from(
      new Set(
        (payload.scopes && payload.scopes.length > 0 ? payload.scopes : DEFAULT_GOOGLE_SCOPES)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );

    const now = new Date();
    const saved = await ResilientStore.ssoConnections.upsert({
      id: existing?.id ?? crypto.randomUUID(),
      applicationId: app.id,
      provider: 'google',
      type: 'SOCIAL',
      enabled: payload.enabled,
      useCustomCredentials: payload.useCustomCredentials,
      customClientId: trimmedClientId,
      customClientSecretEncrypted: encryptedSecret,
      customClientSecretMask: secretMask,
      customAppName: payload.customAppName !== undefined ? sanitizeBrandingText(payload.customAppName) : existing?.customAppName ?? null,
      allowedDomains: cleanedDomains,
      scopes: cleanedScopes,
      alwaysSelectAccount: Boolean(payload.alwaysSelectAccount),
      linkEmailToExisting: payload.linkEmailToExisting ?? true,
      version: (existing?.version ?? 0) + 1,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });

    await ResilientStore.authConfigs.upsert({
      id: existingAuthCfg?.id ?? crypto.randomUUID(),
      applicationId: app.id,
      identifiersEmail: existingAuthCfg?.identifiersEmail ?? true,
      identifiersUsername: existingAuthCfg?.identifiersUsername ?? false,
      methodPassword: existingAuthCfg?.methodPassword ?? true,
      methodEmailOtp: existingAuthCfg?.methodEmailOtp ?? true,
      methodAuthenticator: existingAuthCfg?.methodAuthenticator ?? false,
      methodGoogle: payload.enabled,
      mfaEnabled: existingAuthCfg?.mfaEnabled ?? false,
      mfaRequired: existingAuthCfg?.mfaRequired ?? false,
      accessMode: existingAuthCfg?.accessMode ?? 'OPEN',
      allowlistEnabled: existingAuthCfg?.allowlistEnabled ?? false,
      allowlistIdentifiers: existingAuthCfg?.allowlistIdentifiers ?? [],
      version: (existingAuthCfg?.version ?? 0) + 1,
      createdAt: existingAuthCfg?.createdAt ?? now,
      updatedAt: now,
    });

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'SSO_CONNECTION_UPDATED',
      resourceType: 'APPLICATION',
      resourceId: app.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: {
        provider: 'google',
        enabled: saved.enabled,
        useCustomCredentials: saved.useCustomCredentials,
        allowedDomainsCount: saved.allowedDomains.length,
      },
    });

    return { connection: serializeSsoConnection(saved) };
  }
}
