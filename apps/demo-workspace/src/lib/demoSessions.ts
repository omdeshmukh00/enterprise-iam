import type { OidcClaims } from '@identityhub/shared-types';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { DEMO_CLIENTS } from './clients';

export interface DemoAppSession {
  clientId: string;
  claims: OidcClaims;
  userInfo: OidcClaims | null;
  scope: string;
  loggedInAt: string;
}

export const PKCE_COOKIE_NAME = 'identityhub_demo_pkce';

export function sessionCookieName(clientId: string): string {
  return `identityhub_demo_${clientId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

export function getIdentityServerPublicUrl(): string {
  return (process.env.NEXT_PUBLIC_IDENTITY_SERVER_URL || 'http://localhost:5000').replace(/\/$/, '');
}

export function getIdentityServerInternalUrl(): string {
  return (process.env.IDENTITY_SERVER_URL || 'http://localhost:5000').replace(/\/$/, '');
}

export function getDemoWorkspaceUrl(): string {
  return (process.env.DEMO_WORKSPACE_URL || 'http://localhost:3001').replace(/\/$/, '');
}

export function getWebPortalUrl(): string {
  return (process.env.NEXT_PUBLIC_WEB_PORTAL_URL || 'http://localhost:3000').replace(/\/$/, '');
}

export function decodeJwtPayload(jwt: string): OidcClaims | null {
  try {
    const parts = jwt.split('.');
    if (parts.length < 2) return null;
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    return JSON.parse(json) as OidcClaims;
  } catch {
    return null;
  }
}

export function readAllDemoSessions(): Record<string, DemoAppSession> {
  const cookieStore = cookies();
  const result: Record<string, DemoAppSession> = {};

  for (const client of DEMO_CLIENTS) {
    const raw = cookieStore.get(sessionCookieName(client.clientId))?.value;
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as DemoAppSession;
      if (parsed && parsed.clientId === client.clientId && parsed.claims?.sub) {
        result[client.clientId] = parsed;
      }
    } catch {
      // Ignore malformed cookie
    }
  }

  return result;
}

export function writeDemoSessionCookie(res: NextResponse, session: DemoAppSession): void {
  res.cookies.set(sessionCookieName(session.clientId), JSON.stringify(session), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24,
  });
}

export function clearDemoSessionCookie(res: NextResponse, clientId: string): void {
  res.cookies.set(sessionCookieName(clientId), '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}
