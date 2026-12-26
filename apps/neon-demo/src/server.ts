import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import type { OidcClaims } from '@identityhub/shared-types';
import {
  EXTERNAL_DEMO_APPS,
  NEON_SERVICES,
  type NeonServiceConfig,
  type NeonSessionPayload,
  renderPage,
} from './render.js';

dotenv.config();

const IDP_URL = (process.env.IDENTITY_SERVER_URL || 'http://localhost:5000').replace(/\/$/, '');
const WEB_URL = (process.env.WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
const DASHBOARD_URL = (process.env.DASHBOARD_URL || 'http://localhost:3002').replace(/\/$/, '');

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeJwtPayload(jwt: string): OidcClaims | null {
  try {
    const parts = jwt.split('.');
    if (parts.length < 2) return null;
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    return JSON.parse(json) as OidcClaims;
  } catch {
    return null;
  }
}

function readJsonCookie<T>(req: Request, name: string): T | null {
  const raw = req.cookies?.[name];
  if (!raw || typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function createServiceServer(service: NeonServiceConfig) {
  const app = express();
  app.use(cookieParser());
  app.use(express.urlencoded({ extended: true }));

  const origin = `http://localhost:${service.port}`;

  app.get('/api/auth/login', (req: Request, res: Response) => {
    const requestedClientId =
      typeof req.query.client_id === 'string' ? req.query.client_id.trim() : service.clientId;
    const externalApp = EXTERNAL_DEMO_APPS.find((e) => e.clientId === requestedClientId);
    const targetClientId = externalApp ? externalApp.clientId : service.clientId;
    const scope = externalApp ? externalApp.scopes : 'openid profile email';
    const prompt = typeof req.query.prompt === 'string' ? req.query.prompt.trim() : '';

    const codeVerifier = toBase64Url(crypto.randomBytes(32));
    const codeChallenge = toBase64Url(crypto.createHash('sha256').update(codeVerifier).digest());
    const state = toBase64Url(crypto.randomBytes(16));

    const authorizeUrl = new URL(`${IDP_URL}/oauth/authorize`);
    authorizeUrl.searchParams.set('client_id', targetClientId);
    authorizeUrl.searchParams.set('redirect_uri', `${origin}/api/auth/callback`);
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('scope', scope);
    authorizeUrl.searchParams.set('state', state);
    authorizeUrl.searchParams.set('code_challenge', codeChallenge);
    authorizeUrl.searchParams.set('code_challenge_method', 'S256');
    if (!externalApp) {
      authorizeUrl.searchParams.set('org', 'neon-org');
    }
    if (prompt) {
      authorizeUrl.searchParams.set('prompt', prompt);
    }

    res.cookie(
      service.pkceCookie,
      JSON.stringify({ state, codeVerifier, clientId: targetClientId, isExternal: Boolean(externalApp) }),
      {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 600_000,
      }
    );

    return res.redirect(authorizeUrl.toString());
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
    const pkce = readJsonCookie<{
      state: string;
      codeVerifier: string;
      clientId: string;
      isExternal: boolean;
    }>(req, service.pkceCookie);

    if (!code || !state || !pkce || pkce.state !== state) {
      return res.redirect('/?error=Invalid+or+expired+PKCE+state');
    }

    try {
      const tokenRes = await fetch(`${IDP_URL}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          client_id: pkce.clientId,
          code,
          redirect_uri: `${origin}/api/auth/callback`,
          code_verifier: pkce.codeVerifier,
        }),
      });

      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        id_token?: string;
        scope?: string;
        message?: string;
        error?: string;
      };

      if (!tokenRes.ok || !tokenJson.access_token) {
        return res.redirect(
          `/?error=${encodeURIComponent(tokenJson.message || tokenJson.error || 'Token exchange failed')}`
        );
      }

      const claims =
        (tokenJson.id_token ? decodeJwtPayload(tokenJson.id_token) : null) ||
        ({ sub: 'unknown' } as OidcClaims);

      const sessionData: NeonSessionPayload = {
        clientId: pkce.clientId,
        claims,
        scope: tokenJson.scope || 'openid profile email',
        loggedInAt: new Date().toISOString(),
      };

      const cookieName = pkce.isExternal
        ? `neon_ext_${pkce.clientId.replace(/[^a-zA-Z0-9_-]/g, '_')}`
        : service.sessionCookie;

      res.clearCookie(service.pkceCookie, { path: '/' });
      res.cookie(cookieName, JSON.stringify(sessionData), {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 24 * 60 * 60 * 1000,
      });

      return res.redirect('/?sso=ok');
    } catch (err) {
      return res.redirect(
        `/?error=${encodeURIComponent(err instanceof Error ? err.message : 'OAuth callback error')}`
      );
    }
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    res.clearCookie(service.sessionCookie, { path: '/' });
    res.clearCookie(service.pkceCookie, { path: '/' });
    return res.redirect('/?signed_out=1');
  });

  app.get(['/', '/external'], (req: Request, res: Response) => {
    const error = typeof req.query.error === 'string' ? req.query.error : undefined;
    const signedOut = req.query.signed_out === '1';
    const session = readJsonCookie<NeonSessionPayload>(req, service.sessionCookie);

    // Silent auto-SSO trigger on HRM (:5174) and Finance (:5175) when visiting directly
    if (service.autoSsoOnVisit && !session && !error && !signedOut) {
      return res.redirect('/api/auth/login');
    }

    const externalSessions: Record<string, NeonSessionPayload> = {};
    for (const ext of EXTERNAL_DEMO_APPS) {
      const s = readJsonCookie<NeonSessionPayload>(
        req,
        `neon_ext_${ext.clientId.replace(/[^a-zA-Z0-9_-]/g, '_')}`
      );
      if (s) externalSessions[ext.clientId] = s;
    }

    const html = renderPage({
      service,
      session,
      externalSessions,
      error,
      signedOut,
      dashboardUrl: DASHBOARD_URL,
      webUrl: WEB_URL,
      idpPublicUrl: IDP_URL,
    });

    res.status(200).type('html').send(html);
  });

  app.listen(service.port, () => {
    console.log(`[NEON-ORG] ${service.title} listening on http://localhost:${service.port}`);
  });
}

for (const svc of NEON_SERVICES) {
  createServiceServer(svc);
}
