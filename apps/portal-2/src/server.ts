import dotenv from 'dotenv';
import express, { Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import { IdentityHub } from '@identityhub/node';
import { type PortalSessionPayload, renderPortalPage } from './render.js';

dotenv.config();

const PORT = Number(process.env.PORT || 5174);
const PORTAL_NAME = process.env.PORTAL_NAME || 'Testing Portal 2';
const PORTAL_SUBTITLE =
  process.env.PORTAL_SUBTITLE ||
  'Connected secondary portal sharing IdentityHub central SSO session.';
const PORTAL_APPNAME = process.env.PORTAL_APPNAME || 'TESTING-P2-C';
const PORTAL_ACCENT = process.env.PORTAL_ACCENT || '#0D9488';
const PEER_PORTAL_NAME = process.env.PEER_PORTAL_NAME || 'Testing Portal 1';
const PEER_PORTAL_URL = (process.env.PEER_PORTAL_URL || 'http://localhost:5173').replace(/\/$/, '');

const IAM_IDENTITY_URL = (
  process.env.IAM_IDENTITY_URL || `http://localhost:5000/oauth/authorize?appname=${PORTAL_APPNAME}`
).trim();
const IDP_URL = (() => {
  if (process.env.IDENTITY_SERVER_URL) {
    return process.env.IDENTITY_SERVER_URL.replace(/\/$/, '');
  }
  try {
    return new URL(IAM_IDENTITY_URL).origin;
  } catch {
    return 'http://localhost:5000';
  }
})();
const WEB_URL = (process.env.WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
const DASHBOARD_URL = (process.env.DASHBOARD_URL || 'http://localhost:3002').replace(/\/$/, '');
const IAM_SECRET_KEY = (process.env.IAM_SECRET_KEY || '').trim();

const ORIGIN = `http://localhost:${PORT}`;
const SESSION_COOKIE = 'portal2_session';
const PKCE_COOKIE = 'portal2_pkce';
const SSO_SESSION_COOKIE = process.env.APP_SSO_SESSION_COOKIE_NAME || 'identityhub_app_sso_session';
const USE_SECURE_COOKIE = process.env.COOKIE_SECURE === 'true';

const sdk = new IdentityHub({
  secretKey: IAM_SECRET_KEY,
  identityUrl: IAM_IDENTITY_URL,
  appname: PORTAL_APPNAME,
});

function readJsonCookie<T>(req: Request, name: string): T | null {
  const raw = req.cookies?.[name];
  if (!raw || typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function isSameOriginPost(req: Request): boolean {
  const originHeader = req.get('origin');
  if (!originHeader) return true;
  return originHeader === ORIGIN;
}

function mergeCookieHeaders(existingHeader: string, setCookieHeaders: string[]): string {
  const jar = new Map<string, string>();
  for (const part of existingHeader.split(';')) {
    const trimmed = part.trim();
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      jar.set(trimmed.slice(0, eqIdx).trim(), trimmed.slice(eqIdx + 1).trim());
    }
  }
  for (const line of setCookieHeaders) {
    const pair = line.split(';')[0]?.trim() || '';
    const eqIdx = pair.indexOf('=');
    if (eqIdx > 0) {
      jar.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
    }
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function isSessionExpiredOrRevokedError(message?: string): boolean {
  if (!message) return false;
  return /(revoked|expired)/i.test(message);
}

const app = express();
app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, portal: PORTAL_NAME, appname: PORTAL_APPNAME, port: PORT });
});

app.get('/api/auth/login', (req: Request, res: Response) => {
  const promptParam =
    typeof req.query.prompt === 'string' &&
    (req.query.prompt === 'none' || req.query.prompt === 'login' || req.query.prompt === 'consent')
      ? req.query.prompt
      : undefined;

  const { url, state, nonce, codeVerifier } = sdk.createAuthorizationUrl({
    redirectUri: `${ORIGIN}/api/auth/callback`,
    scope: 'openid profile email',
    ...(promptParam ? { prompt: promptParam } : {}),
  });

  res.cookie(PKCE_COOKIE, JSON.stringify({ state, nonce, codeVerifier }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: USE_SECURE_COOKIE,
    path: '/',
    maxAge: 600_000,
  });

  return res.redirect(url);
});

app.get('/api/auth/callback', async (req: Request, res: Response) => {
  const error = typeof req.query.error === 'string' ? req.query.error : '';
  const errorDesc =
    typeof req.query.error_description === 'string' ? req.query.error_description : '';

  if (error === 'login_required') {
    res.clearCookie(PKCE_COOKIE, { path: '/' });
    return res.redirect('/?signin=1');
  }

  if (error) {
    res.clearCookie(PKCE_COOKIE, { path: '/' });
    if (error === 'access_denied') {
      return res.redirect(`/?denied=${encodeURIComponent(errorDesc || 'Access denied by organization policy.')}`);
    }
    return res.redirect(`/?error=${encodeURIComponent(errorDesc || error)}`);
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const pkce = readJsonCookie<{ state: string; nonce: string; codeVerifier: string }>(
    req,
    PKCE_COOKIE
  );
  res.clearCookie(PKCE_COOKIE, { path: '/' });

  if (!code || !pkce) {
    return res.redirect('/?signin=1&error=Invalid+or+expired+OAuth+session+state.');
  }

  try {
    const meta = await sdk.resolveClientMetadata();
    const result = await sdk.handleCallback({
      code,
      codeVerifier: pkce.codeVerifier,
      redirectUri: `${ORIGIN}/api/auth/callback`,
      state,
      expectedState: pkce.state,
      expectedNonce: pkce.nonce,
    });

    const payload: PortalSessionPayload = {
      clientId: meta.clientId,
      accessToken: result.accessToken,
      claims: result.claims,
      loggedInAt: new Date().toISOString(),
    };

    res.cookie(SESSION_COOKIE, JSON.stringify(payload), {
      httpOnly: true,
      sameSite: 'lax',
      secure: USE_SECURE_COOKIE,
      path: '/',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return res.redirect('/');
  } catch (err) {
    return res.redirect(
      `/?signin=1&error=${encodeURIComponent(
        err instanceof Error ? err.message : 'Callback verification failed.'
      )}`
    );
  }
});

app.get('/api/auth/status', async (req: Request, res: Response) => {
  const session = readJsonCookie<PortalSessionPayload>(req, SESSION_COOKIE);
  if (!session?.claims?.sub) {
    return res.json({ authenticated: false });
  }
  if (IAM_SECRET_KEY) {
    const liveCheck = await sdk
      .verifyLiveAccess({
        userId: session.claims.sub,
        accessToken: session.accessToken,
      })
      .catch(() => null);
    if (liveCheck && !liveCheck.active) {
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      return res.json({
        authenticated: false,
        revoked: isSessionExpiredOrRevokedError(liveCheck.error),
        error: liveCheck.error,
      });
    }
  }
  return res.json({ authenticated: true });
});

app.post('/api/auth/logout', async (req: Request, res: Response) => {
  if (!isSameOriginPost(req)) {
    return res.status(403).send('Forbidden cross-origin request.');
  }
  const session = readJsonCookie<PortalSessionPayload>(req, SESSION_COOKIE);
  if (session?.claims?.sub) {
    await sdk.logout({ userId: session.claims.sub }).catch(() => {});
  }
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  return res.redirect('/?logged_out=1');
});

async function handleRevokeSession(req: Request, res: Response) {
  if (!isSameOriginPost(req)) {
    return res.status(403).send('Forbidden cross-origin request.');
  }
  const session = readJsonCookie<PortalSessionPayload>(req, SESSION_COOKIE);
  const cookieHeader = req.headers.cookie || '';
  if (cookieHeader) {
    let mergedCookieHeader = cookieHeader;
    let csrfToken = '';
    try {
      const csrfRes = await fetch(`${IDP_URL}/api/public/csrf-token`, {
        headers: { Cookie: cookieHeader },
      });
      if (csrfRes.ok) {
        const csrfJson = (await csrfRes.json().catch(() => ({}))) as {
          data?: { csrfToken?: string };
        };
        csrfToken = csrfJson?.data?.csrfToken || '';
        const setCookies =
          typeof (csrfRes.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie ===
          'function'
            ? (csrfRes.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
            : [];
        if (setCookies.length > 0) {
          mergedCookieHeader = mergeCookieHeaders(cookieHeader, setCookies);
        }
      }
    } catch {
      // Fallback best-effort
    }

    await fetch(`${IDP_URL}/api/app-auth/logout-all`, {
      method: 'POST',
      headers: {
        Cookie: mergedCookieHeader,
        ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        'X-IdentityHub-Client': 'true',
      },
    }).catch(() => {});
  }

  if (session?.claims?.sub) {
    await sdk.revokeAllSessions({ userId: session.claims.sub }).catch(() => {});
  }
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.clearCookie(SSO_SESSION_COOKIE, { path: '/' });
  return res.redirect('/?revoked=1');
}

app.post('/api/auth/revoke-session', handleRevokeSession);
app.post('/api/auth/logout-all', handleRevokeSession);

app.get('/', async (req: Request, res: Response) => {
  const session = readJsonCookie<PortalSessionPayload>(req, SESSION_COOKIE);
  const errorMsg = typeof req.query.error === 'string' ? req.query.error : undefined;
  const deniedMsg = typeof req.query.denied === 'string' ? req.query.denied : undefined;
  const loggedOut = req.query.logged_out === '1';
  const revoked = req.query.revoked === '1';
  const showSigninModal = req.query.signin === '1';

  const baseVm = {
    port: PORT,
    portalName: PORTAL_NAME,
    portalSubtitle: PORTAL_SUBTITLE,
    appname: PORTAL_APPNAME,
    accentColor: PORTAL_ACCENT,
    sessionCookieName: SESSION_COOKIE,
    peerPortalName: PEER_PORTAL_NAME,
    peerPortalUrl: PEER_PORTAL_URL,
    idpOrigin: new URL(IDP_URL).origin,
    dashboardUrl: DASHBOARD_URL,
    webUrl: WEB_URL,
  };

  if (deniedMsg) {
    return res.status(403).send(
      renderPortalPage({
        ...baseVm,
        session: null,
        accessDeniedReason: deniedMsg,
      })
    );
  }

  if (session?.claims?.sub && IAM_SECRET_KEY) {
    const liveCheck = await sdk
      .verifyLiveAccess({
        userId: session.claims.sub,
        accessToken: session.accessToken,
      })
      .catch(() => null);

    if (liveCheck && !liveCheck.active) {
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      if (isSessionExpiredOrRevokedError(liveCheck.error)) {
        return res.redirect('/api/auth/login?prompt=none');
      }
      return res.status(403).send(
        renderPortalPage({
          ...baseVm,
          session: null,
          accessDeniedReason:
            liveCheck.error ||
            `You don't have permission to access ${PORTAL_NAME}. Contact your organization administrator to request access.`,
        })
      );
    }
  }

  // Automatic silent SSO probe: if central SSO session is active (user logged into Portal 1),
  // auto-log in silently without showing a password prompt; otherwise return with ?signin=1 to display the Login Modal.
  if (!session && !showSigninModal && !loggedOut && !revoked && !errorMsg) {
    return res.redirect('/api/auth/login?prompt=none');
  }

  return res.send(
    renderPortalPage({
      ...baseVm,
      session,
      errorMsg,
      loggedOut,
      revoked,
    })
  );
});

app.listen(PORT, () => {
  console.log(`[portal-2] ${PORTAL_NAME} (${PORTAL_APPNAME}) listening on ${ORIGIN}`);
});
