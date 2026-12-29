import dotenv from 'dotenv';
import express, { Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import { IdentityHub } from '@identityhub/node';
import { DEMO_APPS, type DemoAppConfig, type DemoSessionPayload, renderPage } from './render.js';

dotenv.config();

const IDP_URL = (process.env.IDENTITY_SERVER_URL || 'http://localhost:5000').replace(/\/$/, '');
const WEB_URL = (process.env.WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
const DASHBOARD_URL = (process.env.DASHBOARD_URL || 'http://localhost:3002').replace(/\/$/, '');

function readJsonCookie<T>(req: Request, name: string): T | null {
  const raw = req.cookies?.[name];
  if (!raw || typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function buildSdkInstance(service: DemoAppConfig): IdentityHub {
  const secretKey = (process.env[service.secretEnvKey] || '').trim();
  const identityUrl = (
    process.env[service.identityUrlEnvKey] || service.defaultIdentityUrl
  ).trim();
  return new IdentityHub({
    secretKey,
    identityUrl,
    clientId: service.clientId,
    appname: service.appname,
  });
}

function createServiceServer(service: DemoAppConfig) {
  const app = express();
  app.use(cookieParser());
  app.use(express.urlencoded({ extended: true }));

  const origin = `http://localhost:${service.port}`;
  const sdk = buildSdkInstance(service);

  app.get('/api/auth/login', (req: Request, res: Response) => {
    const promptParam =
      typeof req.query.prompt === 'string' &&
      (req.query.prompt === 'none' || req.query.prompt === 'login' || req.query.prompt === 'consent')
        ? req.query.prompt
        : undefined;

    const { url, state, nonce, codeVerifier } = sdk.createAuthorizationUrl({
      redirectUri: `${origin}/api/auth/callback`,
      scope: service.kind === 'CONSUMER' ? 'openid profile email offline_access' : 'openid profile email',
      ...(service.kind === 'B2B_SERVICE' ? { org: 'neon' } : {}),
      ...(promptParam ? { prompt: promptParam } : {}),
    });

    res.cookie(service.pkceCookie, JSON.stringify({ state, nonce, codeVerifier }), {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 600_000,
    });

    return res.redirect(url);
  });

  app.get('/api/auth/callback', async (req: Request, res: Response) => {
    const error = typeof req.query.error === 'string' ? req.query.error : '';
    const errorDesc =
      typeof req.query.error_description === 'string' ? req.query.error_description : '';
    if (error) {
      return res.redirect(`/?error=${encodeURIComponent(errorDesc || error)}`);
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const pkce = readJsonCookie<{ state: string; nonce: string; codeVerifier: string }>(
      req,
      service.pkceCookie
    );
    res.clearCookie(service.pkceCookie, { path: '/' });

    if (!code || !pkce) {
      return res.redirect('/?error=Invalid+or+expired+OAuth+session+state.');
    }

    try {
      const result = await sdk.handleCallback({
        code,
        codeVerifier: pkce.codeVerifier,
        redirectUri: `${origin}/api/auth/callback`,
        state,
        expectedState: pkce.state,
        expectedNonce: pkce.nonce,
      });

      if (
        service.kind === 'B2B_SERVICE' &&
        !sdk.hasPermission(result.claims, service.serviceKey)
      ) {
        return res.redirect(
          `/?denied=${encodeURIComponent(
            `You don't have permission to access ${service.title}. Contact your organization administrator to request access.`
          )}`
        );
      }

      const payload: DemoSessionPayload = {
        clientId: service.clientId,
        accessToken: result.accessToken,
        claims: result.claims,
        loggedInAt: new Date().toISOString(),
      };

      res.cookie(service.sessionCookie, JSON.stringify(payload), {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      return res.redirect('/');
    } catch (err) {
      return res.redirect(
        `/?error=${encodeURIComponent(err instanceof Error ? err.message : 'Callback verification failed.')}`
      );
    }
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    const session = readJsonCookie<DemoSessionPayload>(req, service.sessionCookie);
    if (session?.claims?.sub) {
      await sdk.logout({ userId: session.claims.sub }).catch(() => {});
    }
    res.clearCookie(service.sessionCookie, { path: '/' });
    return res.redirect('/?logged_out=1');
  });

  app.post('/api/auth/logout-all', async (req: Request, res: Response) => {
    const session = readJsonCookie<DemoSessionPayload>(req, service.sessionCookie);
    const cookieHeader = req.headers.cookie || '';
    if (cookieHeader) {
      let mergedCookieHeader = cookieHeader;
      let csrfToken = '';
      try {
        const csrfRes = await fetch(`${IDP_URL}/api/public/csrf-token`, {
          headers: { Cookie: cookieHeader },
        });
        if (csrfRes.ok) {
          const csrfJson = (await csrfRes.json().catch(() => ({}))) as { data?: { csrfToken?: string } };
          csrfToken = csrfJson?.data?.csrfToken || '';
          const setCookies =
            typeof (csrfRes.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === 'function'
              ? (csrfRes.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
              : [];
          if (setCookies.length > 0) {
            const cookiePairs = setCookies
              .map((line) => line.split(';')[0]?.trim())
              .filter(Boolean);
            mergedCookieHeader = [cookieHeader, ...cookiePairs].filter(Boolean).join('; ');
          }
        }
      } catch {
        // Fallback best-effort
      }

      await fetch(`${IDP_URL}/auth/logout-all`, {
        method: 'POST',
        headers: {
          Cookie: mergedCookieHeader,
          ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
          'X-IdentityHub-Client': 'true',
        },
      }).catch(() => {});
    }
    if (session?.claims?.sub) {
      await sdk.logout({ userId: session.claims.sub }).catch(() => {});
    }
    res.clearCookie(service.sessionCookie, { path: '/' });
    return res.redirect('/?logged_out=1');
  });

  app.get('/', async (req: Request, res: Response) => {
    const session = readJsonCookie<DemoSessionPayload>(req, service.sessionCookie);
    const errorMsg = typeof req.query.error === 'string' ? req.query.error : undefined;
    const deniedMsg = typeof req.query.denied === 'string' ? req.query.denied : undefined;
    const loggedOut = req.query.logged_out === '1';

    if (deniedMsg) {
      return res.status(403).send(
        renderPage({
          service,
          session: null,
          accessDeniedReason: deniedMsg,
          dashboardUrl: DASHBOARD_URL,
          webUrl: WEB_URL,
        })
      );
    }

    // Live server-side permission & session check on every visit (Section 15 revocation enforcement)
    if (session?.claims?.sub && process.env[service.secretEnvKey]) {
      const liveCheck = await sdk
        .verifyLiveAccess({
          userId: session.claims.sub,
          accessToken: session.accessToken,
          ...(service.kind === 'B2B_SERVICE' ? { serviceKey: service.serviceKey } : {}),
        })
        .catch(() => null);

      if (liveCheck && !liveCheck.active) {
        res.clearCookie(service.sessionCookie, { path: '/' });
        return res.status(403).send(
          renderPage({
            service,
            session: null,
            accessDeniedReason:
              liveCheck.error ||
              `You don't have permission to access ${service.title}. Contact your organization administrator to request access.`,
            dashboardUrl: DASHBOARD_URL,
            webUrl: WEB_URL,
          })
        );
      }
    }

    // Seamless silent SSO on visit for Neon HRM (:5174) and Neon Finance (:5175)
    if (!session && service.autoSsoOnVisit && !errorMsg && !loggedOut) {
      return res.redirect('/api/auth/login');
    }

    return res.send(
      renderPage({
        service,
        session,
        errorMsg,
        dashboardUrl: DASHBOARD_URL,
        webUrl: WEB_URL,
        loggedOut,
      })
    );
  });

  app.listen(service.port, () => {
    console.log(`[neon-demo] ${service.title} (${service.appname}) listening on http://localhost:${service.port}`);
  });
}

for (const svc of DEMO_APPS) {
  createServiceServer(svc);
}
