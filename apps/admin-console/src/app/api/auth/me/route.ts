import { NextRequest, NextResponse } from 'next/server';
import { AdminSessionStore, ADMIN_SESSION_COOKIE_NAME, AppUser } from '../../../../lib/sessionStore';

export async function GET(request: NextRequest) {
  const adminToken = request.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value;
  const ssoCookieName = process.env.SSO_SESSION_COOKIE_NAME || 'identityhub_sso_session';
  const ssoToken = request.cookies.get(ssoCookieName)?.value || request.cookies.get('identityhub_session')?.value;
  const IDENTITY_SERVER_URL = process.env.NEXT_PUBLIC_IDENTITY_SERVER_URL || 'http://localhost:5000';

  const existingSession = adminToken ? AdminSessionStore.validateSession(adminToken) : null;

  // Always synchronize user claims/status/TOTP/verification state with Identity Server when SSO token is available
  if (ssoToken) {
    try {
      const res = await fetch(`${IDENTITY_SERVER_URL}/auth/me`, {
        headers: {
          Cookie: `${ssoCookieName}=${ssoToken}`,
          'X-IdentityHub-Client': 'true',
        },
        cache: 'no-store',
      });

      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data?.user) {
          const user: AppUser = json.data.user;
          const permissions: string[] = json.data.permissions || [];

          if (existingSession && adminToken) {
            AdminSessionStore.updateSessionUser(adminToken, user);
            return NextResponse.json({
              success: true,
              data: { user, permissions },
            });
          }

          const { rawToken } = AdminSessionStore.createSession(user);
          const response = NextResponse.json({
            success: true,
            data: { user, permissions },
          });

          response.cookies.set(ADMIN_SESSION_COOKIE_NAME, rawToken, {
            path: '/',
            maxAge: 7 * 24 * 60 * 60,
            httpOnly: true,
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production',
          });

          return response;
        }
      } else if (res.status === 401 && existingSession && adminToken) {
        // Central session expired/revoked or account suspended — revoke local session too
        AdminSessionStore.revokeSession(adminToken);
        const unauthorizedRes = NextResponse.json(
          { success: false, error: { message: 'Session expired or revoked' } },
          { status: 401 }
        );
        unauthorizedRes.cookies.set(ADMIN_SESSION_COOKIE_NAME, '', { path: '/', maxAge: 0 });
        return unauthorizedRes;
      }
    } catch {
      // Fallback to local session snapshot if identity server is temporarily unreachable
    }
  }

  if (existingSession) {
    return NextResponse.json({
      success: true,
      data: { user: existingSession.user },
    });
  }

  return NextResponse.json(
    { success: false, error: { message: 'Admin Console session required' } },
    { status: 401 }
  );
}
