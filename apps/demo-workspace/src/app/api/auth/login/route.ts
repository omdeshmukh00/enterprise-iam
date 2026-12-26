import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getDemoClient } from '@/lib/clients';
import {
  PKCE_COOKIE_NAME,
  getDemoWorkspaceUrl,
  getIdentityServerPublicUrl,
} from '@/lib/demoSessions';

export const dynamic = 'force-dynamic';

function toBase64Url(input: Buffer): string {
  return input.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function GET(req: NextRequest) {
  const clientId = req.nextUrl.searchParams.get('client_id') || '';
  const prompt = req.nextUrl.searchParams.get('prompt') || '';
  const client = getDemoClient(clientId);

  if (!client) {
    return NextResponse.redirect(
      new URL('/?error=Unknown+demo+client+requested', getDemoWorkspaceUrl())
    );
  }

  const codeVerifier = toBase64Url(crypto.randomBytes(32));
  const codeChallenge = toBase64Url(crypto.createHash('sha256').update(codeVerifier).digest());
  const state = toBase64Url(crypto.randomBytes(16));

  const authorizeUrl = new URL(`${getIdentityServerPublicUrl()}/oauth/authorize`);
  authorizeUrl.searchParams.set('client_id', client.clientId);
  authorizeUrl.searchParams.set('redirect_uri', `${getDemoWorkspaceUrl()}/api/auth/callback`);
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('scope', client.scopes);
  authorizeUrl.searchParams.set('state', state);
  authorizeUrl.searchParams.set('code_challenge', codeChallenge);
  authorizeUrl.searchParams.set('code_challenge_method', 'S256');
  if (client.orgSlug) {
    authorizeUrl.searchParams.set('org', client.orgSlug);
  }
  if (prompt) {
    authorizeUrl.searchParams.set('prompt', prompt);
  }

  const res = NextResponse.redirect(authorizeUrl.toString());
  res.cookies.set(
    PKCE_COOKIE_NAME,
    JSON.stringify({
      state,
      codeVerifier,
      clientId: client.clientId,
    }),
    {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 600,
    }
  );

  return res;
}
