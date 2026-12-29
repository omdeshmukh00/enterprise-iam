import { Router, Request, Response, NextFunction } from 'express';
import { getPendingSyncCount, ResilientStore } from '../db/resilientStore.js';
import { ReadCache } from '../db/readCache.js';
import { env } from '../config/env.js';

const router: Router = Router();

/**
 * GET /api/public/branding?org=<slug>&client_id=<id>&appname=<appname>&app_id=<id>
 * Returns safe, sanitized white-label branding + AuthenticationConfiguration for login/consent UI.
 */
router.get('/branding', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgSlug = typeof req.query.org === 'string' ? req.query.org.trim().toLowerCase() : '';
    const clientIdentifier =
      (typeof req.query.client_id === 'string' && req.query.client_id.trim()) ||
      (typeof req.query.appname === 'string' && req.query.appname.trim()) ||
      '';
    const appIdParam = typeof req.query.app_id === 'string' ? req.query.app_id.trim() : '';
    const cacheKey = `public:${orgSlug}:${clientIdentifier}:${appIdParam}`;

    if (ReadCache.isEnabled() && getPendingSyncCount() === 0) {
      const cachedBranding = ReadCache.get<Record<string, unknown>>('application_brandings', cacheKey);
      if (cachedBranding) {
        return res.status(200).json({
          success: true,
          data: { branding: cachedBranding },
        });
      }
    }

    const client = clientIdentifier
      ? await ResilientStore.oauthClients.findByClientIdOrAppname(clientIdentifier)
      : null;

    let organization = orgSlug ? await ResilientStore.organizations.findBySlug(orgSlug) : null;
    if (!organization && client?.organizationId) {
      organization = await ResilientStore.organizations.findById(client.organizationId);
    }

    const applicationId = appIdParam || client?.applicationId || organization?.applicationId || null;
    const [application, appAuthCfg, appBranding, orgBranding] = await Promise.all([
      applicationId ? ResilientStore.applications.findById(applicationId) : Promise.resolve(null),
      applicationId ? ResilientStore.authConfigs.findByApplicationId(applicationId) : Promise.resolve(null),
      applicationId ? ResilientStore.brandings.findByApplicationId(applicationId) : Promise.resolve(null),
      organization ? ResilientStore.brandings.findByOrganizationId(organization.id) : Promise.resolve(null),
    ]);

    const brandingDoc = orgBranding || appBranding;

    const authConfig = appAuthCfg
      ? {
          identifiers: {
            email: appAuthCfg.identifiersEmail,
            username: appAuthCfg.identifiersUsername,
          },
          methods: {
            password: appAuthCfg.methodPassword,
            emailOtp: appAuthCfg.methodEmailOtp,
            authenticator: appAuthCfg.methodAuthenticator,
            google: appAuthCfg.methodGoogle,
          },
          mfa: {
            enabled: appAuthCfg.mfaEnabled,
            required: appAuthCfg.mfaRequired || Boolean(organization?.requireMfa),
          },
        }
      : {
          identifiers: { email: true, username: true },
          methods: {
            password: true,
            emailOtp: true,
            authenticator: true,
            google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
          },
          mfa: { enabled: true, required: Boolean(organization?.requireMfa) },
        };

    const resolvedName =
      brandingDoc?.appName ||
      client?.name ||
      organization?.name ||
      application?.name ||
      'IdentityHub';

    const activeOrg = organization && organization.isActive ? organization : null;

    const brandingPayload = {
      organizationId: activeOrg ? activeOrg.id : null,
      applicationId: application?.id ?? null,
      slug: activeOrg ? activeOrg.slug : null,
      name: activeOrg ? activeOrg.name : resolvedName,
      logoUrl: brandingDoc?.logoUrl ?? (activeOrg ? activeOrg.logoUrl : application?.logoUrl) ?? null,
      faviconUrl: brandingDoc?.faviconUrl ?? null,
      primaryColor:
        brandingDoc?.primaryColor || (activeOrg ? activeOrg.primaryColor : '#6C47FF'),
      buttonColor:
        brandingDoc?.buttonColor || brandingDoc?.primaryColor || (activeOrg ? activeOrg.primaryColor : '#6C47FF'),
      backgroundColor: brandingDoc?.backgroundColor || '#F6F6F6',
      borderRadius: brandingDoc?.borderRadius || '12px',
      loginTitle:
        brandingDoc?.cardTitle ||
        (activeOrg && activeOrg.loginTitle) ||
        `Sign in to ${resolvedName}`,
      loginSubtitle: brandingDoc?.cardSubtitle || 'Welcome back! Please sign in to continue.',
      requireMfa: Boolean(activeOrg ? activeOrg.requireMfa : appAuthCfg?.mfaRequired),
      allowSignup: brandingDoc?.allowSignup ?? true,
      allowForgotPassword: brandingDoc?.allowForgotPassword ?? true,
      authConfig,
      clientId: client?.clientId ?? null,
      appname: client?.appname ?? null,
      clientName: client?.name ?? null,
      isDefaultBranding: !(activeOrg || brandingDoc || application),
    };

    if (ReadCache.isEnabled() && getPendingSyncCount() === 0) {
      ReadCache.set('application_brandings', cacheKey, brandingPayload, 10_000);
    }

    return res.status(200).json({
      success: true,
      data: {
        branding: brandingPayload,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
