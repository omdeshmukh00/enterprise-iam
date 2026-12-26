import { Router, Request, Response, NextFunction } from 'express';
import { OAuthService } from '../services/oauth.service.js';
import { ClientService } from '../services/client.service.js';
import { ConsentService } from '../services/consent.service.js';
import { SessionService } from '../services/session.service.js';
import { AuthorizationService } from '../services/authorization.service.js';
import { ResilientStore } from '../db/resilientStore.js';
import { env } from '../config/env.js';
import { ForbiddenError } from '../utils/errors.js';
import { getClientIp, getUserAgent } from '../utils/helpers.js';

const router: Router = Router();

function getCentralSessionToken(req: Request): string | undefined {
  const cookieName = env.SSO_SESSION_COOKIE_NAME || env.SESSION_COOKIE_NAME || 'identityhub_sso_session';
  return req.cookies?.[cookieName] || (env.SESSION_COOKIE_NAME ? req.cookies?.[env.SESSION_COOKIE_NAME] : undefined);
}

function buildReturnToUrl(req: Request, stripPromptLogin = false): string {
  const base = env.APP_BASE_URL || 'http://localhost:5000';
  const url = new URL(req.originalUrl, base);
  if (stripPromptLogin && url.searchParams.get('prompt') === 'login') {
    url.searchParams.delete('prompt');
  }
  return url.toString();
}

/**
 * GET /oauth/authorize
 * Pure JSON + Frontend-Redirect Authorization Endpoint with PKCE, Tenant Guard, and Central SSO Session Check
 */
router.get('/authorize', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientId = req.query.client_id as string;
    const redirectUri = req.query.redirect_uri as string;
    const responseType = req.query.response_type as string;
    const scope = req.query.scope as string;
    const state = req.query.state as string;
    const codeChallenge = req.query.code_challenge as string;
    const codeChallengeMethod = (req.query.code_challenge_method as string) || 'S256';
    const nonce = req.query.nonce as string;
    const prompt = req.query.prompt as string;
    const requestedOrgSlug = typeof req.query.org === 'string' ? req.query.org.trim() : '';

    // Validate client and parameters first (never redirect to unregistered redirect URIs)
    const { client, scopes } = await OAuthService.validateAuthorizeRequest({
      clientId,
      redirectUri,
      responseType,
      scope,
      state,
      codeChallenge,
      codeChallengeMethod,
      nonce,
      prompt,
    });

    // Resolve organization slug for white-label redirect context
    const clientOrg = client.organizationId
      ? await ResilientStore.organizations.findById(client.organizationId)
      : null;
    const orgSlug = clientOrg?.slug || requestedOrgSlug;

    const frontendUrl = (env.FRONTEND_URL || env.ADMIN_CONSOLE_URL || 'http://localhost:3000').replace(/\/$/, '');

    // Check central SSO session
    const ssoToken = getCentralSessionToken(req);
    const sessionContext = ssoToken ? await SessionService.validateSession(ssoToken) : null;

    // 1. No active central SSO session (or prompt=login)
    if (!sessionContext || prompt === 'login') {
      if (prompt === 'none') {
        const errorRedirect = new URL(redirectUri);
        errorRedirect.searchParams.set('error', 'login_required');
        errorRedirect.searchParams.set('error_description', 'Active central session required.');
        if (state) errorRedirect.searchParams.set('state', state);
        return res.redirect(errorRedirect.toString());
      }

      const returnTo = buildReturnToUrl(req, prompt === 'login');
      const loginTarget = new URL(`${frontendUrl}/sso/login`);
      loginTarget.searchParams.set('client_id', client.clientId);
      if (orgSlug) loginTarget.searchParams.set('org', orgSlug);
      loginTarget.searchParams.set('return_to', returnTo);

      if (req.headers.accept?.includes('application/json')) {
        return res.status(401).json({
          error: 'login_required',
          error_description: 'Active central session required to complete authorization.',
          login_url: loginTarget.toString(),
          client_id: client.clientId,
          org: orgSlug || null,
          return_to: returnTo,
        });
      }

      return res.redirect(loginTarget.toString());
    }

    const user = sessionContext.user;

    // 2. RBAC scope check: only ADMIN users may authorize the admin scope
    if (scopes.includes('admin') && user.role !== 'ADMIN') {
      throw new ForbiddenError(
        'Administrator privileges are required to authorize the admin scope.',
        'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
      );
    }

    // 3. Tenant Guard: if client is scoped to an organization, require active membership
    if (client.organizationId) {
      await AuthorizationService.assertTenantAccess(user, client.organizationId, ['client:read'], {
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
      });
    }

    // 4. Check existing consent (or first-party client auto-approval unless prompt=consent)
    const alreadyConsented = await ConsentService.hasConsent(user.id, client.clientId, scopes);
    const shouldIssueCode =
      (alreadyConsented && prompt !== 'consent') || (client.isFirstParty && prompt !== 'consent');

    if (shouldIssueCode) {
      // Ensure first-party consent is recorded cleanly so it reflects in connected apps
      if (client.isFirstParty && !alreadyConsented) {
        await ConsentService.grantConsent(
          user.id,
          client.clientId,
          scopes,
          getClientIp(req),
          getUserAgent(req)
        );
      }

      const code = await OAuthService.createAuthorizationCode({
        clientId: client.clientId,
        userId: user.id,
        redirectUri,
        codeChallenge,
        codeChallengeMethod,
        scopes,
        nonce,
      });

      const redirectTarget = new URL(redirectUri);
      redirectTarget.searchParams.set('code', code);
      if (state) redirectTarget.searchParams.set('state', state);

      return res.redirect(redirectTarget.toString());
    }

    // 5. Missing consent for a non-first-party client (or prompt=consent)
    const returnTo = buildReturnToUrl(req, false);
    const consentTarget = new URL(`${frontendUrl}/sso/consent`);
    consentTarget.searchParams.set('client_id', client.clientId);
    consentTarget.searchParams.set('scopes', scopes.join(' '));
    if (orgSlug) consentTarget.searchParams.set('org', orgSlug);
    consentTarget.searchParams.set('return_to', returnTo);

    if (req.headers.accept?.includes('application/json')) {
      return res.status(200).json({
        requires_consent: true,
        consent_url: consentTarget.toString(),
        client: {
          clientId: client.clientId,
          name: client.name,
          organizationId: client.organizationId,
          isFirstParty: client.isFirstParty,
        },
        scopes: ConsentService.describeScopes(scopes),
        return_to: returnTo,
      });
    }

    return res.redirect(consentTarget.toString());
  } catch (err) {
    next(err);
  }
});

/**
 * POST /oauth/consent
 * Handles user approval or denial from the frontend consent screen.
 */
router.post('/consent', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      action,
      client_id,
      redirect_uri,
      scope,
      state,
      code_challenge,
      code_challenge_method,
      nonce,
    } = req.body;
    const ip = getClientIp(req);
    const ua = getUserAgent(req);

    // Validate client & redirect URI before redirecting
    const client = await ClientService.validateClient(client_id);
    if (!ClientService.validateRedirectUri(client, redirect_uri)) {
      return res
        .status(400)
        .json({ error: 'invalid_redirect_uri', error_description: 'Redirect URI is invalid.' });
    }

    // Must have active central session
    const ssoToken = getCentralSessionToken(req);
    const sessionContext = ssoToken ? await SessionService.validateSession(ssoToken) : null;

    if (!sessionContext) {
      return res.status(401).json({
        success: false,
        error: { code: 'SESSION_REQUIRED', message: 'Active IdentityHub SSO session required.' },
      });
    }

    const redirectTarget = new URL(redirect_uri);
    if (state) redirectTarget.searchParams.set('state', state);

    // Handle Denial
    if (action !== 'allow') {
      redirectTarget.searchParams.set('error', 'access_denied');
      redirectTarget.searchParams.set('error_description', 'User denied application consent.');

      if (req.headers.accept?.includes('application/json') && req.headers['x-identityhub-client']) {
        return res.status(200).json({
          success: true,
          data: { redirectTo: redirectTarget.toString() },
        });
      }
      return res.redirect(redirectTarget.toString());
    }

    // Handle Approval
    const scopes = scope
      ? String(scope)
          .split(' ')
          .map((s) => s.trim())
          .filter(Boolean)
      : ['openid', 'profile', 'email'];

    if (scopes.includes('admin') && sessionContext.user.role !== 'ADMIN') {
      throw new ForbiddenError(
        'Administrator privileges are required to authorize the admin scope.',
        'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
      );
    }

    if (client.organizationId) {
      await AuthorizationService.assertTenantAccess(
        sessionContext.user,
        client.organizationId,
        ['client:read'],
        { ipAddress: ip, userAgent: ua }
      );
    }

    await ConsentService.grantConsent(sessionContext.user.id, client_id, scopes, ip, ua);

    const code = await OAuthService.createAuthorizationCode({
      clientId: client_id,
      userId: sessionContext.user.id,
      redirectUri: redirect_uri,
      codeChallenge: code_challenge,
      codeChallengeMethod: code_challenge_method || 'S256',
      scopes,
      nonce,
    });

    redirectTarget.searchParams.set('code', code);

    if (req.headers.accept?.includes('application/json') && req.headers['x-identityhub-client']) {
      return res.status(200).json({
        success: true,
        data: { redirectTo: redirectTarget.toString(), code },
      });
    }

    return res.redirect(redirectTarget.toString());
  } catch (err) {
    next(err);
  }
});

/**
 * POST /oauth/token
 * Token Endpoint for Authorization Code + PKCE verification
 */
router.post('/token', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ip = getClientIp(req);
    const ua = getUserAgent(req);

    // Support both JSON and URL-encoded bodies, as well as HTTP Basic Client Auth
    let clientId = req.body.client_id;
    let clientSecret = req.body.client_secret;

    if (!clientId && req.headers.authorization?.startsWith('Basic ')) {
      const basicStr = Buffer.from(req.headers.authorization.substring(6), 'base64').toString('utf-8');
      const [u, p] = basicStr.split(':');
      clientId = decodeURIComponent(u);
      clientSecret = decodeURIComponent(p || '');
    }

    const grantType = req.body.grant_type;
    const code = req.body.code;
    const redirectUri = req.body.redirect_uri;
    const codeVerifier = req.body.code_verifier;

    const tokenResponse = await OAuthService.exchangeAuthorizationCode(
      {
        grantType,
        clientId,
        clientSecret,
        code,
        redirectUri,
        codeVerifier,
      },
      ip,
      ua
    );

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    return res.status(200).json(tokenResponse);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /oauth/revoke
 * Application Access Revocation Endpoint
 */
router.post('/revoke', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ssoToken = getCentralSessionToken(req);
    const sessionContext = ssoToken ? await SessionService.validateSession(ssoToken) : null;

    if (!sessionContext) {
      return res.status(401).json({ success: false, error: 'Authentication required' });
    }

    const { clientId } = req.body;
    if (!clientId) {
      return res.status(400).json({ success: false, error: 'clientId is required' });
    }

    const success = await ConsentService.revokeConsent(
      sessionContext.user.id,
      clientId,
      getClientIp(req),
      getUserAgent(req)
    );

    return res.json({ success, message: 'Application access revoked successfully.' });
  } catch (err) {
    next(err);
  }
});

export default router;
