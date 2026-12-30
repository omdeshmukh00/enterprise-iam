import crypto from 'crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { getPendingSyncCount, ResilientStore } from '../db/resilientStore.js';
import { ReadCache } from '../db/readCache.js';
import { AuditService } from '../services/audit.service.js';
import { CSRF_SID_COOKIE_NAME, generateCsrfToken } from '../middleware/csrf.js';
import { apiRateLimiter } from '../middleware/rateLimiter.js';
import { getClientIp, getUserAgent } from '../utils/helpers.js';
import { env } from '../config/env.js';

const router: Router = Router();

/**
 * GET /api/public/csrf-token
 * Issues a signed double-submit CSRF cookie + header token pair for browser SPAs.
 * Mounted before apiRateLimiter so rate-limit activity never locks out auth/CSRF handshakes.
 */
router.get('/csrf-token', (req: Request, res: Response) => {
  let csrfSid = req.cookies?.[CSRF_SID_COOKIE_NAME];
  if (typeof csrfSid !== 'string' || !csrfSid) {
    csrfSid = crypto.randomUUID();
    res.cookie(CSRF_SID_COOKIE_NAME, csrfSid, {
      httpOnly: true,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      path: '/',
      ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
    });
    req.cookies = { ...(req.cookies || {}), [CSRF_SID_COOKIE_NAME]: csrfSid };
  }

  const csrfToken = generateCsrfToken(req, res, {
    overwrite: req.query.refresh === '1',
  });
  return res.status(200).json({
    success: true,
    data: { csrfToken },
  });
});

router.use(apiRateLimiter);

const waitlistJoinSchema = z.object({
  email: z.string().trim().email('Valid email address required').toLowerCase(),
  firstName: z.string().trim().max(50).optional().nullable(),
  lastName: z.string().trim().max(50).optional().nullable(),
  clientId: z.string().trim().optional(),
  appname: z.string().trim().optional(),
  appId: z.string().trim().optional(),
});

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
    const [application, appAuthCfg, appBranding, orgBranding, googleConn] = await Promise.all([
      applicationId ? ResilientStore.applications.findById(applicationId) : Promise.resolve(null),
      applicationId ? ResilientStore.authConfigs.findByApplicationId(applicationId) : Promise.resolve(null),
      applicationId ? ResilientStore.brandings.findByApplicationId(applicationId) : Promise.resolve(null),
      organization ? ResilientStore.brandings.findByOrganizationId(organization.id) : Promise.resolve(null),
      applicationId
        ? ResilientStore.ssoConnections.findByApplicationAndProvider(applicationId, 'google')
        : Promise.resolve(null),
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
      accessMode: ((appAuthCfg?.accessMode || 'OPEN').toUpperCase() as 'OPEN' | 'INVITE_ONLY' | 'WAITLIST'),
      allowlistEnabled: Boolean(appAuthCfg?.allowlistEnabled),
      googleUseCustomCredentials: Boolean(
        googleConn?.useCustomCredentials && googleConn.customClientId && googleConn.customClientSecretEncrypted
      ),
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

router.post('/waitlist', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = waitlistJoinSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message || 'Invalid waitlist request.',
        },
      });
    }

    const { email, firstName, lastName, clientId, appname, appId } = parsed.data;
    const client =
      clientId || appname
        ? await ResilientStore.oauthClients.findByClientIdOrAppname(clientId || appname || '')
        : null;
    const resolvedAppId = appId || client?.applicationId || null;

    if (!resolvedAppId) {
      return res.status(400).json({
        success: false,
        error: { code: 'APPLICATION_REQUIRED', message: 'Application identifier is required to join the waitlist.' },
      });
    }

    const [application, authCfg] = await Promise.all([
      ResilientStore.applications.findById(resolvedAppId),
      ResilientStore.authConfigs.findByApplicationId(resolvedAppId),
    ]);

    if (!application) {
      return res.status(404).json({
        success: false,
        error: { code: 'APPLICATION_NOT_FOUND', message: 'Application not found.' },
      });
    }

    if ((authCfg?.accessMode || 'OPEN').toUpperCase() !== 'WAITLIST') {
      return res.status(400).json({
        success: false,
        error: { code: 'WAITLIST_NOT_ENABLED', message: 'Waitlist mode is not active for this application.' },
      });
    }

    const existing = await ResilientStore.waitlistEntries.findByApplicationAndEmail(application.id, email);
    const now = new Date();
    const entry = await ResilientStore.waitlistEntries.upsert({
      id: existing?.id ?? crypto.randomUUID(),
      applicationId: application.id,
      email,
      firstName: firstName?.trim() || existing?.firstName || null,
      lastName: lastName?.trim() || existing?.lastName || null,
      status: existing?.status === 'APPROVED' ? 'APPROVED' : 'PENDING',
      version: (existing?.version ?? 0) + 1,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });

    await AuditService.logEvent({
      action: 'WAITLIST_JOINED',
      resourceType: 'APPLICATION',
      resourceId: application.id,
      status: 'SUCCESS',
      ipAddress: getClientIp(req),
      userAgent: getUserAgent(req),
      metadata: { email, status: entry.status },
    });

    return res.status(201).json({
      success: true,
      data: {
        joined: true,
        status: entry.status,
        message:
          entry.status === 'APPROVED'
            ? `Your email (${email}) is already approved! You can sign up or sign in now.`
            : `You have been added to the waitlist for ${application.name}.`,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
