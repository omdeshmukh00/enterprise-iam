import type { OidcClaims } from '@identityhub/shared-types';
import { NextRequest, NextResponse } from 'next/server';
import {
  PKCE_COOKIE_NAME,
  decodeJwtPayload,
  getDemoWorkspaceUrl,
  getIdentityServerInternalUrl,
  writeDemoSessionCookie,
} from '@/lib/demoSessions';

export const dynamic = 'force-dynamic';

interface PkcePayload {
  state: string;
  codeVerifier: string;
  clientId: string;
}

interface TokenResponse {
  access_token: string;
  id_token?: string;
  token_type: string;
  expires_in: number;
  scope?: string;
  error?: string;
  message?: string;
}

export async function GET(req: NextRequest) {
  const workspaceUrl = getDemoWorkspaceUrl();
  const error = req.nextUrl.searchParams.get('error');
  const errorDescription = req.nextUrl.searchParams.get('error_description');

  if (error) {
    const target = new URL('/', workspaceUrl);
    target.searchParams.set('error', errorDescription || error);
    return NextResponse.redirect(target);
  }

  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  const pkceRaw = req.cookies.get(PKCE_COOKIE_NAME)?.value;

  if (!code || !state || !pkceRaw) {
    const target = new URL('/', workspaceUrl);
    target.searchParams.set('error', 'Missing authorization code or PKCE session cookie.');
    return NextResponse.redirect(target);
  }

  let pkce: PkcePayload;
  try {
    pkce = JSON.parse(pkceRaw) as PkcePayload;
  } catch {
    const target = new URL('/', workspaceUrl);
    target.searchParams.set('error', 'Malformed PKCE state cookie.');
    return NextResponse.redirect(target);
  }

  if (pkce.state !== state) {
    const target = new URL('/', workspaceUrl);
    target.searchParams.set('error', 'OAuth state mismatch. Please retry authentication.');
    return NextResponse.redirect(target);
  }

  const idpBase = getIdentityServerInternalUrl();

  try {
    const tokenRes = await fetch(`${idpBase}/oauth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: pkce.clientId,
        code,
        redirect_uri: `${workspaceUrl}/api/auth/callback`,
        code_verifier: pkce.codeVerifier,
      }),
      cache: 'no-store',
    });

    const tokenData = (await tokenRes.json()) as TokenResponse;

    if (!tokenRes.ok || !tokenData.access_token) {
      const target = new URL('/', workspaceUrl);
      target.searchParams.set(
        'error',
        tokenData.message || tokenData.error || 'Token exchange failed.'
      );
      return NextResponse.redirect(target);
    }

    const decodedClaims = tokenData.id_token ? decodeJwtPayload(tokenData.id_token) : null;
    let userInfo: OidcClaims | null = null;

    try {
      const uiRes = await fetch(`${idpBase}/oidc/userinfo`, {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          Accept: 'application/json',
        },
        cache: 'no-store',
      });
      if (uiRes.ok) {
        userInfo = (await uiRes.json()) as OidcClaims;
      }
    } catch {
      // Optional userinfo enrichment fallback
    }

    const claims = decodedClaims || userInfo;
    if (!claims?.sub) {
      const target = new URL('/', workspaceUrl);
      target.searchParams.set('error', 'Identity server returned tokens without OIDC claims.');
      return NextResponse.redirect(target);
    }

    const target = new URL('/', workspaceUrl);
    target.searchParams.set('active', pkce.clientId);

    const res = NextResponse.redirect(target);
    writeDemoSessionCookie(res, {
      clientId: pkce.clientId,
      claims,
      userInfo,
      scope: tokenData.scope || 'openid profile email',
      loggedInAt: new Date().toISOString(),
    });
    res.cookies.set(PKCE_COOKIE_NAME, '', {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
    return res;
  } catch (err) {
    const target = new URL('/', workspaceUrl);
    target.searchParams.set(
      'error',
      err instanceof Error ? err.message : 'Unable to reach IdentityHub server on token exchange.'
    );
    return NextResponse.redirect(target);
  }
}
