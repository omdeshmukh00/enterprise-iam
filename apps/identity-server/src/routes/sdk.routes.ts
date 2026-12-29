import { Router, Request, Response, NextFunction } from 'express';
import { ResilientStore } from '../db/resilientStore.js';
import { AuthorizationService } from '../services/authorization.service.js';
import { SessionService } from '../services/session.service.js';
import { verifyJwt } from '../crypto/jwt.js';
import { hashToken } from '../utils/tokens.js';
import { toSafeUser } from '../utils/helpers.js';
import { AppError, ForbiddenError, UnauthorizedError } from '../utils/errors.js';
import { apiRateLimiter } from '../middleware/rateLimiter.js';
import { env } from '../config/env.js';

const router: Router = Router();
router.use(apiRateLimiter);
const ISSUER = process.env.OIDC_ISSUER || env.APP_BASE_URL || 'http://localhost:5000';

async function authenticateSdkSecret(req: Request) {
  const authHeader = req.headers.authorization;
  const headerSecret = typeof req.headers['x-iam-secret-key'] === 'string' ? req.headers['x-iam-secret-key'] : '';
  const rawSecret = authHeader?.startsWith('Bearer ') ? authHeader.substring(7).trim() : headerSecret.trim();

  if (!rawSecret) {
    throw new UnauthorizedError('IAM_SECRET_KEY Bearer credential is required.', 'SDK_AUTH_REQUIRED');
  }

  const secretHash = hashToken(rawSecret);
  const cred = await ResilientStore.credentials.findBySecretHash(secretHash);
  if (!cred || !cred.isActive || cred.revokedAt !== null) {
    throw new UnauthorizedError('Invalid or revoked IAM_SECRET_KEY.', 'INVALID_SDK_CREDENTIAL');
  }

  const client = await ResilientStore.oauthClients.findByClientId(cred.clientId);
  if (!client || !client.isActive) {
    throw new ForbiddenError('Associated OAuth client is disabled.', 'CLIENT_DISABLED');
  }

  void ResilientStore.credentials.upsert({
    ...cred,
    lastUsedAt: new Date(),
    updatedAt: new Date(),
  });

  return { cred, client };
}

/**
 * GET /api/sdk/client
 * Resolves the registered OAuth client metadata authenticated by IAM_SECRET_KEY.
 */
router.get('/client', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { client } = await authenticateSdkSecret(req);
    return res.status(200).json({
      success: true,
      data: {
        clientId: client.clientId,
        appname: client.appname,
        name: client.name,
        applicationId: client.applicationId,
        organizationId: client.organizationId,
        redirectUris: client.redirectUris,
        logoutUris: client.logoutUris,
        issuer: ISSUER,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/sdk/verify
 * Authoritative live check for protected application routes using @identityhub/node:
 * verifies RS256 token signature, live user status, ApplicationSession revocation, and B2B ServiceAccess.
 */
router.post('/verify', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { client } = await authenticateSdkSecret(req);
    const rawTokenInput = req.body?.accessToken ?? req.body?.token;
    const token = typeof rawTokenInput === 'string' ? rawTokenInput.trim() : '';
    const appSessionId = typeof req.body?.appSessionId === 'string' ? req.body.appSessionId.trim() : '';
    const bodyUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
    const requestedServiceKey = typeof req.body?.serviceKey === 'string' ? req.body.serviceKey.trim().toLowerCase() : '';

    if (!token && !appSessionId && !bodyUserId) {
      throw new UnauthorizedError('accessToken, appSessionId, or userId is required.', 'INVALID_SESSION');
    }

    let userId = bodyUserId;
    let resolvedAppSessionId = appSessionId;
    let appSess: Awaited<ReturnType<typeof ResilientStore.applicationSessions.findById>> = null;

    if (token) {
      const payload = verifyJwt(token, {
        issuer: ISSUER,
        audience: [client.clientId, 'identityhub-api', ...(client.appname ? [client.appname] : [])] as any,
      });
      userId = payload.sub;
      resolvedAppSessionId = resolvedAppSessionId || String(payload.app_sid || '');
    }

    if (resolvedAppSessionId) {
      appSess = await ResilientStore.applicationSessions.findById(resolvedAppSessionId);
      if (appSess && appSess.clientId !== client.clientId) {
        throw new ForbiddenError('Session does not belong to this application client.', 'CLIENT_MISMATCH');
      }
      userId = userId || appSess?.userId || '';
    }

    const user = await ResilientStore.users.findById(userId);
    if (!user || user.status === 'SUSPENDED') {
      throw new ForbiddenError('Account is suspended or missing.', 'ACCOUNT_SUSPENDED');
    }

    const accessCtx = await AuthorizationService.assertServiceAccess(user, client);

    if (
      requestedServiceKey &&
      accessCtx.organization &&
      !accessCtx.allowedServices.some((s) => s.toLowerCase() === requestedServiceKey)
    ) {
      throw new ForbiddenError(
        `You don't have permission to access service "${requestedServiceKey}". Contact your organization administrator to request access.`,
        'SERVICE_ACCESS_DENIED'
      );
    }

    if (resolvedAppSessionId && (!appSess || appSess.revokedAt !== null || new Date(appSess.expiresAt) <= new Date())) {
      throw new UnauthorizedError('Application session has expired or been revoked.', 'SESSION_REVOKED');
    }

    return res.status(200).json({
      success: true,
      data: {
        active: true,
        authenticated: true,
        userId: user.id,
        clientId: client.clientId,
        appname: client.appname ?? null,
        organizationId: accessCtx.organization?.id ?? null,
        orgRole: accessCtx.membership?.role ?? null,
        user: toSafeUser(user),
        organization: accessCtx.organization
          ? {
              id: accessCtx.organization.id,
              slug: accessCtx.organization.slug,
              name: accessCtx.organization.name,
              role: accessCtx.membership?.role,
              department: accessCtx.membership?.department ?? null,
            }
          : null,
        allowedServices: accessCtx.allowedServices,
        appSessionId: resolvedAppSessionId || null,
      },
    });
  } catch (err) {
    if (err instanceof AppError && (err.statusCode === 401 || err.statusCode === 403)) {
      return res.status(err.statusCode).json({
        success: false,
        data: { active: false },
        error: { code: err.code, message: err.message },
      });
    }
    next(err);
  }
});

/**
 * POST /api/sdk/logout-app
 * Server-to-server isolated local app session logout for @identityhub/node.
 */
router.post('/logout-app', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { client } = await authenticateSdkSecret(req);
    const appSessionId = typeof req.body?.appSessionId === 'string' ? req.body.appSessionId : undefined;
    const userId = typeof req.body?.userId === 'string' ? req.body.userId : undefined;

    const revoked = await SessionService.revokeApplicationSession({
      clientId: client.clientId,
      appSessionId,
      userId,
    });

    return res.status(200).json({ success: true, data: { revoked, revokedCount: revoked } });
  } catch (err) {
    next(err);
  }
});

export default router;
