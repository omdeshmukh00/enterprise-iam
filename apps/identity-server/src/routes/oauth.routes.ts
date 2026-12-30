import { Router, Request, Response, NextFunction } from 'express';
import { OAuthService } from '../services/oauth.service.js';
import { ClientService } from '../services/client.service.js';
import { ConsentService } from '../services/consent.service.js';
import { SessionService } from '../services/session.service.js';
import { AuthorizationService } from '../services/authorization.service.js';
import { AppAuthService } from '../services/appAuth.service.js';
import { ResilientStore } from '../db/resilientStore.js';
import { apiRateLimiter } from '../middleware/rateLimiter.js';
import { env } from '../config/env.js';
import { ForbiddenError } from '../utils/errors.js';
import { getClientIp, getUserAgent } from '../utils/helpers.js';

const router: Router = Router();
router.use(apiRateLimiter);

function getCentralSessionToken(req: Request): string | undefined {
  const cookieName = env.SSO_SESSION_COOKIE_NAME || env.SESSION_COOKIE_NAME || 'identityhub_sso_session';
  return req.cookies?.[cookieName] || (env.SESSION_COOKIE_NAME ? req.cookies?.[env.SESSION_COOKIE_NAME] : undefined);
}

function getAppSessionToken(req: Request): string | undefined {
  return req.cookies?.[AppAuthService.getCookieName()];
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
 * Supports both ?client_id=... and ?appname=... with PKCE, Tenant + Service Guard,
 * friendly browser Access Denied redirect, and Central SSO Session check.
 */
router.get('/authorize', async (req: Request, res: Response, next: NextFunction) => {
  const frontendUrl = (env.FRONTEND_URL || 'http://localhost:3001').replace(/\/$/, '');

  try {
    const clientIdentifier = ((req.query.client_id || req.query.appname) as string) || '';
    const redirectUri = req.query.redirect_uri as string;
    const responseType = req.query.response_type as string;
    const scope = req.query.scope as string;
    const state = req.query.state as string;
    const codeChallenge = req.query.code_challenge as string;
    const codeChallengeMethod = (req.query.code_challenge_method as string) || 'S256';
    const nonce = req.query.nonce as string;
    const prompt = req.query.prompt as string;
    const requestedOrgSlug = typeof req.query.org === 'string' ? req.query.org.trim() : '';

    const { client, scopes } = await OAuthService.validateAuthorizeRequest({
      clientId: clientIdentifier,
      redirectUri,
      responseType,
      scope,
      state,
      codeChallenge,
      codeChallengeMethod,
      nonce,
      prompt,
    });

    const clientOrg = client.organizationId
      ? await ResilientStore.organizations.findById(client.organizationId)
      : null;
    const orgSlug = clientOrg?.slug || requestedOrgSlug;

    // Downstream Application clients (client.applicationId !== null) strictly authenticate via
    // isolated AppServices directory sessions (`identityhub_app_sso_session`), NEVER Developer Dashboard cookies.
    const usesIsolatedAppDirectory = Boolean(client.applicationId);
    const appSessionContext = usesIsolatedAppDirectory
      ? await (async () => {
          const t = getAppSessionToken(req);
          return t ? AppAuthService.validateSession(t, client.applicationId!) : null;
        })()
      : null;
    const legacySessionContext = !usesIsolatedAppDirectory
      ? await (async () => {
          const t = getCentralSessionToken(req);
          return t ? SessionService.validateSession(t) : null;
        })()
      : null;

    const authenticated = usesIsolatedAppDirectory
      ? Boolean(appSessionContext)
      : Boolean(legacySessionContext);

    if (!authenticated || prompt === 'login') {
      if (prompt === 'none') {
        const errorRedirect = new URL(redirectUri);
        errorRedirect.searchParams.set('error', 'login_required');
        errorRedirect.searchParams.set('error_description', 'Active session required.');
        if (state) errorRedirect.searchParams.set('state', state);
        return res.redirect(errorRedirect.toString());
      }

      const returnTo = buildReturnToUrl(req, prompt === 'login');
      const loginTarget = new URL(`${frontendUrl}/sso/login`);
      loginTarget.searchParams.set('client_id', client.clientId);
      if (client.appname) loginTarget.searchParams.set('appname', client.appname);
      if (orgSlug) loginTarget.searchParams.set('org', orgSlug);
      if (prompt === 'login') loginTarget.searchParams.set('switch_account', '1');
      loginTarget.searchParams.set('return_to', returnTo);

      if (req.headers.accept?.includes('application/json')) {
        return res.status(401).json({
          error: 'login_required',
          error_description: 'Active session required to complete authorization.',
          login_url: loginTarget.toString(),
          client_id: client.clientId,
          appname: client.appname ?? null,
          org: orgSlug || null,
          return_to: returnTo,
        });
      }

      return res.redirect(loginTarget.toString());
    }

    if (usesIsolatedAppDirectory && appSessionContext) {
      const appUser = appSessionContext.appUser;
      try {
        await AuthorizationService.assertAppServiceAccess(appUser, client, {
          ipAddress: getClientIp(req),
          userAgent: getUserAgent(req),
        });
      } catch (authErr) {
        if (
          authErr instanceof ForbiddenError &&
          Boolean(req.headers.accept?.includes('text/html')) &&
          (authErr.code === 'SERVICE_ACCESS_DENIED' ||
            authErr.code === 'TENANT_ACCESS_DENIED' ||
            authErr.code === 'APPLICATION_ACCESS_DENIED' ||
            authErr.code === 'SERVICE_DISABLED')
        ) {
          const denyUrl = new URL(`${frontendUrl}/access-denied`);
          denyUrl.searchParams.set('scope', 'app');
          denyUrl.searchParams.set('app', client.name);
          denyUrl.searchParams.set('client_id', client.clientId);
          if (client.appname) denyUrl.searchParams.set('appname', client.appname);
          if (orgSlug) denyUrl.searchParams.set('org_slug', orgSlug);
          if (clientOrg?.name) denyUrl.searchParams.set('org', clientOrg.name);
          try {
            denyUrl.searchParams.set('app_url', new URL(redirectUri).origin);
          } catch {
            // Skip invalid origin
          }
          denyUrl.searchParams.set('return_to', buildReturnToUrl(req, true));
          denyUrl.searchParams.set('message', authErr.message);
          return res.redirect(denyUrl.toString());
        }
        throw authErr;
      }

      const alreadyConsented = await ConsentService.hasActorConsent(
        { appUserId: appUser.id },
        client.clientId,
        scopes
      );
      const shouldIssueCode =
        (alreadyConsented && prompt !== 'consent') || (client.isFirstParty && prompt !== 'consent');

      if (shouldIssueCode) {
        if (client.isFirstParty && !alreadyConsented) {
          await ConsentService.grantActorConsent(
            { appUserId: appUser.id },
            client.clientId,
            scopes,
            getClientIp(req),
            getUserAgent(req)
          );
        }

        const code = await OAuthService.createAuthorizationCode({
          clientId: client.clientId,
          appUserId: appUser.id,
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

      const returnTo = buildReturnToUrl(req, false);
      const consentTarget = new URL(`${frontendUrl}/sso/consent`);
      consentTarget.searchParams.set('client_id', client.clientId);
      if (client.appname) consentTarget.searchParams.set('appname', client.appname);
      consentTarget.searchParams.set('scopes', scopes.join(' '));
      if (orgSlug) consentTarget.searchParams.set('org', orgSlug);
      consentTarget.searchParams.set('return_to', returnTo);

      if (req.headers.accept?.includes('application/json')) {
        return res.status(200).json({
          requires_consent: true,
          consent_url: consentTarget.toString(),
          client: {
            clientId: client.clientId,
            appname: client.appname ?? null,
            name: client.name,
            organizationId: client.organizationId,
            isFirstParty: client.isFirstParty,
          },
          scopes: ConsentService.describeScopes(scopes),
          return_to: returnTo,
        });
      }

      return res.redirect(consentTarget.toString());
    }

    const user = legacySessionContext!.user;

    if (scopes.includes('admin') && user.role !== 'ADMIN') {
      throw new ForbiddenError(
        'Administrator privileges are required to authorize the admin scope.',
        'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
      );
    }

    // Authoritative Tenant + Service-Level Permission Check
    try {
      await AuthorizationService.assertServiceAccess(user, client, {
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
      });
    } catch (authErr) {
      if (
        authErr instanceof ForbiddenError &&
        Boolean(req.headers.accept?.includes('text/html')) &&
        (authErr.code === 'SERVICE_ACCESS_DENIED' ||
          authErr.code === 'TENANT_ACCESS_DENIED' ||
          authErr.code === 'SERVICE_DISABLED')
      ) {
        const denyUrl = new URL(`${frontendUrl}/access-denied`);
        denyUrl.searchParams.set('app', client.name);
        if (clientOrg?.name) denyUrl.searchParams.set('org', clientOrg.name);
        denyUrl.searchParams.set('message', authErr.message);
        return res.redirect(denyUrl.toString());
      }
      throw authErr;
    }

    const alreadyConsented = await ConsentService.hasConsent(user.id, client.clientId, scopes);
    const shouldIssueCode =
      (alreadyConsented && prompt !== 'consent') || (client.isFirstParty && prompt !== 'consent');

    if (shouldIssueCode) {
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
          appname: client.appname ?? null,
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

router.post('/consent', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      action,
      client_id,
      appname,
      redirect_uri,
      scope,
      state,
      code_challenge,
      code_challenge_method,
      nonce,
    } = req.body;
    const ip = getClientIp(req);
    const ua = getUserAgent(req);

    const client = await ClientService.validateClient(client_id || appname);
    if (!ClientService.validateRedirectUri(client, redirect_uri)) {
      return res
        .status(400)
        .json({ error: 'invalid_redirect_uri', error_description: 'Redirect URI is invalid.' });
    }

    const usesIsolatedAppDirectory = Boolean(client.applicationId);
    const appSessionContext = usesIsolatedAppDirectory
      ? await (async () => {
          const t = getAppSessionToken(req);
          return t ? AppAuthService.validateSession(t, client.applicationId!) : null;
        })()
      : null;
    const legacySessionContext = !usesIsolatedAppDirectory
      ? await (async () => {
          const t = getCentralSessionToken(req);
          return t ? SessionService.validateSession(t) : null;
        })()
      : null;

    if (!appSessionContext && !legacySessionContext) {
      return res.status(401).json({
        success: false,
        error: { code: 'SESSION_REQUIRED', message: 'Active IdentityHub SSO session required.' },
      });
    }

    const redirectTarget = new URL(redirect_uri);
    if (state) redirectTarget.searchParams.set('state', state);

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

    const scopes = scope
      ? String(scope)
          .split(' ')
          .map((s) => s.trim())
          .filter(Boolean)
      : ['openid', 'profile', 'email'];

    if (appSessionContext) {
      await AuthorizationService.assertAppServiceAccess(appSessionContext.appUser, client, {
        ipAddress: ip,
        userAgent: ua,
      });
      await ConsentService.grantActorConsent(
        { appUserId: appSessionContext.appUser.id },
        client.clientId,
        scopes,
        ip,
        ua
      );

      const code = await OAuthService.createAuthorizationCode({
        clientId: client.clientId,
        appUserId: appSessionContext.appUser.id,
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
    }

    const sessionContext = legacySessionContext!;

    if (scopes.includes('admin') && sessionContext.user.role !== 'ADMIN') {
      throw new ForbiddenError(
        'Administrator privileges are required to authorize the admin scope.',
        'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
      );
    }

    await AuthorizationService.assertServiceAccess(sessionContext.user, client, {
      ipAddress: ip,
      userAgent: ua,
    });

    await ConsentService.grantConsent(sessionContext.user.id, client.clientId, scopes, ip, ua);

    const code = await OAuthService.createAuthorizationCode({
      clientId: client.clientId,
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

router.post('/token', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ip = getClientIp(req);
    const ua = getUserAgent(req);

    let clientId = req.body.client_id || req.body.appname;
    let clientSecret = req.body.client_secret;

    if (!clientId && req.headers.authorization?.startsWith('Basic ')) {
      const basicStr = Buffer.from(req.headers.authorization.substring(6), 'base64').toString('utf-8');
      const [u, p] = basicStr.split(':');
      clientId = decodeURIComponent(u);
      clientSecret = decodeURIComponent(p || '');
    } else if (!clientSecret && req.headers.authorization?.startsWith('Bearer ')) {
      clientSecret = req.headers.authorization.substring(7).trim();
    } else if (!clientSecret && typeof req.headers['x-iam-secret-key'] === 'string') {
      clientSecret = req.headers['x-iam-secret-key'].trim();
    }

    const appToken = getAppSessionToken(req);
    const centralToken = getCentralSessionToken(req);
    const client = clientId ? await ResilientStore.oauthClients.findByClientIdOrAppname(clientId) : null;
    const isAppFlow = Boolean(client?.applicationId);

    const appSessionCtx =
      isAppFlow && appToken
        ? await AppAuthService.validateSession(appToken, client!.applicationId!)
        : null;
    const centralCtx =
      !isAppFlow && centralToken ? await SessionService.validateSession(centralToken) : null;

    const tokenResponse = await OAuthService.exchangeAuthorizationCode(
      {
        grantType: req.body.grant_type,
        clientId,
        clientSecret,
        code: req.body.code,
        redirectUri: req.body.redirect_uri,
        codeVerifier: req.body.code_verifier,
        refreshToken: req.body.refresh_token,
      },
      ip,
      ua,
      (appSessionCtx?.session.id ?? centralCtx?.session.id) ?? null
    );

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    return res.status(200).json(tokenResponse);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /oauth/app-logout
 * Revokes ONLY the target application's local ApplicationSession, preserving the central SSO session and other apps.
 */
router.post('/app-logout', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientIdentifier = req.body.clientId || req.body.client_id || req.body.appname;
    const appSessionId = req.body.appSessionId || req.body.app_sid;

    const client = clientIdentifier
      ? await ResilientStore.oauthClients.findByClientIdOrAppname(String(clientIdentifier))
      : null;

    const appToken = getAppSessionToken(req);
    const ssoToken = getCentralSessionToken(req);
    const appCtx =
      client?.applicationId && appToken
        ? await AppAuthService.validateSession(appToken, client.applicationId)
        : null;
    const sessionContext = !client?.applicationId && ssoToken
      ? await SessionService.validateSession(ssoToken)
      : null;

    const revoked = await SessionService.revokeApplicationSession({
      userId: sessionContext?.user.id,
      appUserId: appCtx?.appUser.id,
      clientId: client?.clientId || String(clientIdentifier || ''),
      appSessionId: appSessionId ? String(appSessionId) : undefined,
    });

    return res.status(200).json({
      success: true,
      data: {
        revoked,
        message: 'Application session ended. Central SSO session preserved.',
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/revoke', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { clientId } = req.body;
    if (!clientId) {
      return res.status(400).json({ success: false, error: 'clientId is required' });
    }

    const client = await ResilientStore.oauthClients.findByClientIdOrAppname(String(clientId));
    if (client?.applicationId) {
      const appToken = getAppSessionToken(req);
      const appCtx = appToken ? await AppAuthService.validateSession(appToken, client.applicationId) : null;
      if (!appCtx) {
        return res.status(401).json({ success: false, error: 'Authentication required' });
      }
      const success = await ConsentService.revokeActorConsent(
        { appUserId: appCtx.appUser.id },
        client.clientId,
        getClientIp(req),
        getUserAgent(req)
      );
      return res.json({ success, message: 'Application access revoked successfully.' });
    }

    const ssoToken = getCentralSessionToken(req);
    const sessionContext = ssoToken ? await SessionService.validateSession(ssoToken) : null;

    if (!sessionContext) {
      return res.status(401).json({ success: false, error: 'Authentication required' });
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
