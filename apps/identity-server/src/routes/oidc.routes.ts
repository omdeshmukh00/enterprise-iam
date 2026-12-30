import { Router, Request, Response } from 'express';
import { getJwks } from '../crypto/keys.js';
import { verifyJwt } from '../crypto/jwt.js';
import { ResilientStore } from '../db/resilientStore.js';
import { AuthorizationService } from '../services/authorization.service.js';
import { apiRateLimiter } from '../middleware/rateLimiter.js';

const router: Router = Router();
router.use(apiRateLimiter);

const ISSUER = process.env.OIDC_ISSUER || 'http://localhost:5000';

router.get(['/.well-known/openid-configuration', '/oidc/.well-known/openid-configuration'], (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.json({
    issuer: ISSUER,
    authorization_endpoint: `${ISSUER}/oauth/authorize`,
    token_endpoint: `${ISSUER}/oauth/token`,
    userinfo_endpoint: `${ISSUER}/oidc/userinfo`,
    jwks_uri: `${ISSUER}/.well-known/jwks.json`,
    revocation_endpoint: `${ISSUER}/oauth/revoke`,
    end_session_endpoint: `${ISSUER}/oauth/app-logout`,
    response_types_supported: ['code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    scopes_supported: ['openid', 'profile', 'email', 'offline_access', 'admin'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    claims_supported: [
      'sub',
      'iss',
      'aud',
      'exp',
      'iat',
      'email',
      'username',
      'email_verified',
      'name',
      'given_name',
      'family_name',
      'picture',
      'role',
      'app_sid',
      'appname',
      'application_id',
      'org_id',
      'org_slug',
      'org_role',
      'department',
      'allowed_services',
    ],
    code_challenge_methods_supported: ['S256'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
  });
});

router.get(['/.well-known/jwks.json', '/oidc/.well-known/jwks.json'], (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.json(getJwks());
});

router.get('/oidc/userinfo', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'invalid_token', error_description: 'Bearer token required' });
    }

    const token = authHeader.substring(7).trim();
    const payload = verifyJwt(token, {
      issuer: ISSUER,
      audience: 'identityhub-api',
    });

    const isAppAccount = payload.account_type === 'APP_SERVICE_USER';
    const appUser = isAppAccount
      ? await ResilientStore.appServiceUsers.findById(payload.sub)
      : null;
    const user = !isAppAccount ? await ResilientStore.users.findById(payload.sub) : null;
    const resolvedAppUser =
      appUser ?? (!user ? await ResilientStore.appServiceUsers.findById(payload.sub) : null);

    const actor = resolvedAppUser ?? user;
    if (!actor || actor.status === 'SUSPENDED') {
      return res.status(401).json({ error: 'invalid_token', error_description: 'User not found or suspended' });
    }

    let orgClaims: Record<string, unknown> = {};
    if (payload.client_id) {
      const client = await ResilientStore.oauthClients.findByClientId(String(payload.client_id));
      if (client) {
        try {
          if (resolvedAppUser) {
            const { organization, allowedServices } =
              await AuthorizationService.assertAppServiceAccess(resolvedAppUser, client);
            if (organization) {
              orgClaims = {
                org_id: organization.id,
                org_slug: organization.slug,
                org_role: resolvedAppUser.role,
                department: resolvedAppUser.department ?? null,
                allowed_services: allowedServices,
              };
            }
          } else if (user) {
            const { organization, membership, allowedServices } =
              await AuthorizationService.assertServiceAccess(user, client);
            if (organization && membership) {
              orgClaims = {
                org_id: organization.id,
                org_slug: organization.slug,
                org_role: membership.role,
                department: membership.department ?? null,
                allowed_services: allowedServices,
              };
            }
          }
        } catch (err: any) {
          return res.status(403).json({
            error: 'access_denied',
            error_description: err?.message || 'Service access revoked',
          });
        }
      }
    } else if (payload.org_id && user) {
      const [org, membership] = await Promise.all([
        ResilientStore.organizations.findById(String(payload.org_id)),
        ResilientStore.memberships.findByUserAndOrg(user.id, String(payload.org_id)),
      ]);
      if (org && membership) {
        const allowedServices = await AuthorizationService.resolveUserServiceKeys(
          user.id,
          org.id,
          membership.allowedServices ?? []
        );
        orgClaims = {
          org_id: org.id,
          org_slug: org.slug,
          org_role: membership.role,
          department: membership.department ?? null,
          allowed_services: allowedServices,
        };
      }
    } else if (resolvedAppUser && resolvedAppUser.organizationId) {
      const org = await ResilientStore.organizations.findById(resolvedAppUser.organizationId);
      if (org) {
        const allowedServices = await AuthorizationService.resolveAppUserServiceKeys(resolvedAppUser, org.id);
        orgClaims = {
          org_id: org.id,
          org_slug: org.slug,
          org_role: resolvedAppUser.role,
          department: resolvedAppUser.department ?? null,
          allowed_services: allowedServices,
        };
      }
    }

    if (payload.app_sid) {
      const appSess = await ResilientStore.applicationSessions.findById(String(payload.app_sid));
      if (appSess && appSess.revokedAt !== null) {
        return res.status(401).json({ error: 'session_revoked', error_description: 'Application session was revoked' });
      }
    }

    return res.json({
      sub: actor.id,
      email: actor.email,
      username: actor.username ?? null,
      email_verified: actor.emailVerified,
      name: `${actor.firstName} ${actor.lastName}`.trim(),
      given_name: actor.firstName,
      family_name: actor.lastName,
      picture: actor.avatarUrl ?? null,
      role: actor.role,
      ...orgClaims,
    });
  } catch (err) {
    return res.status(401).json({
      error: 'invalid_token',
      error_description: err instanceof Error ? err.message : 'Invalid token',
    });
  }
});

export default router;
