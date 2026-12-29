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

    const user = await ResilientStore.users.findById(payload.sub);

    if (!user || user.status === 'SUSPENDED') {
      return res.status(401).json({ error: 'invalid_token', error_description: 'User not found or suspended' });
    }

    // Re-enforce live service access on UserInfo requests BEFORE session revocation check
    // so mid-session permission revocation returns 403 access_denied rather than 401 session_revoked.
    let orgClaims: Record<string, unknown> = {};
    if (payload.client_id) {
      const client = await ResilientStore.oauthClients.findByClientId(String(payload.client_id));
      if (client) {
        try {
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
        } catch (err: any) {
          return res.status(403).json({
            error: 'access_denied',
            error_description: err?.message || 'Service access revoked',
          });
        }
      }
    } else if (payload.org_id) {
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
    }

    // Check if per-application session has been revoked via app logout
    if (payload.app_sid) {
      const appSess = await ResilientStore.applicationSessions.findById(String(payload.app_sid));
      if (appSess && appSess.revokedAt !== null) {
        return res.status(401).json({ error: 'session_revoked', error_description: 'Application session was revoked' });
      }
    }

    return res.json({
      sub: user.id,
      email: user.email,
      username: user.username ?? null,
      email_verified: user.emailVerified,
      name: `${user.firstName} ${user.lastName}`.trim(),
      given_name: user.firstName,
      family_name: user.lastName,
      role: user.role,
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
