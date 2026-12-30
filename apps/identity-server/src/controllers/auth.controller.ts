import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { AuthService } from '../services/auth.service.js';
import { AppAuthService } from '../services/appAuth.service.js';
import { VerificationService } from '../services/verification.service.js';
import { PasswordResetService } from '../services/passwordReset.service.js';
import { SessionService } from '../services/session.service.js';
import { TotpService } from '../services/totp.service.js';
import { AuthorizationService } from '../services/authorization.service.js';
import { AccessPolicyService } from '../services/accessPolicy.service.js';
import { ForbiddenError } from '../utils/errors.js';
import { getClientIp, getUserAgent, toSafeUser } from '../utils/helpers.js';
import { env } from '../config/env.js';

function getOAuthStateKey(): string {
  return crypto
    .createHash('sha256')
    .update(env.SECURITY_SECRET || env.APP_ENCRYPTION_KEY || env.DATABASE_URL)
    .digest('hex');
}

function signOAuthState(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getOAuthStateKey()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyOAuthState<T = Record<string, unknown>>(token: string): T | null {
  const [encoded, sig] = (token || '').split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', getOAuthStateKey()).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

function sanitizeAppRedirect(
  rawUrl: string | undefined | null,
  fallbackUrl: string,
  extraAllowedOrigins: string[] = []
): string {
  if (!rawUrl || typeof rawUrl !== 'string') return fallbackUrl;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallbackUrl;
  }
  if (trimmed.startsWith('/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return fallbackUrl;
    }
    const allowedOrigins = new Set(
      [
        env.FRONTEND_URL,
        env.DASHBOARD_URL,
        env.ADMIN_CONSOLE_URL,
        env.APP_BASE_URL,
        env.CRM_APP_URL,
        env.ANALYTICS_APP_URL,
        env.HR_APP_URL,
        ...env.CORS_ALLOWED_ORIGINS,
        ...extraAllowedOrigins,
      ]
        .filter(Boolean)
        .map((value) => {
          try {
            return new URL(value).origin;
          } catch {
            return value;
          }
        })
    );
    if (allowedOrigins.has(parsed.origin)) {
      return parsed.toString();
    }
  } catch {
    return fallbackUrl;
  }
  return fallbackUrl;
}

export class AuthController {
  public static async register(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const { user, totpSetup } = await AuthService.register(req.body, ip, ua);

      res.status(201).json({
        success: true,
        data: {
          user,
          ...(totpSetup ? { totpSetup } : {}),
          message: 'Account created successfully. Please check your email to verify your address.',
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async login(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const result = await AuthService.login(req.body, ip, ua);

      if (result.requiresTotp) {
        return res.status(200).json({
          success: true,
          data: {
            requiresTotp: true,
            mfaToken: result.mfaToken,
            message: 'Enter the 6-digit code from your authenticator app to finish signing in.',
          },
        });
      }

      if (result.requiresMfaSetup) {
        return res.status(200).json({
          success: true,
          data: {
            requiresMfaSetup: true,
            totpSetup: result.totpSetup,
            user: result.user,
            message: 'This application requires multi-factor authentication. Complete authenticator setup to continue.',
          },
        });
      }

      SessionService.setSessionCookie(res, result.rawToken);

      res.status(200).json({
        success: true,
        data: {
          user: result.user,
          message: 'Authenticated successfully.',
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async logout(req: Request, res: Response, next: NextFunction) {
    try {
      const cookieName = env.SSO_SESSION_COOKIE_NAME || env.SESSION_COOKIE_NAME || 'identityhub_sso_session';
      const token = req.rawSessionToken || req.cookies?.[cookieName] || (env.SESSION_COOKIE_NAME ? req.cookies?.[env.SESSION_COOKIE_NAME] : undefined);
      const ip = getClientIp(req);
      const ua = getUserAgent(req);

      if (token) {
        await AuthService.logout(token, req.user?.id, ip, ua);
      }

      SessionService.clearSessionCookie(res);

      res.status(200).json({
        success: true,
        data: {
          message: 'Signed out successfully.',
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async logoutAll(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);

      if (req.user) {
        await AuthService.logoutAll(req.user.id, ip, ua);
      }

      SessionService.clearSessionCookie(res);

      res.status(200).json({
        success: true,
        data: {
          message: 'All active sessions and application tokens have been revoked.',
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async getMe(req: Request, res: Response, next: NextFunction) {
    try {
      res.status(200).json({
        success: true,
        data: {
          user: toSafeUser(req.user!),
          permissions: AuthorizationService.getSystemPermissions(req.user!.role),
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async verifyEmail(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const result = await VerificationService.verifyEmail(req.body.token, ip, ua);

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  public static async resendVerification(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const result = await VerificationService.resendVerification(req.body.email, ip, ua);

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  public static async forgotPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const result = await PasswordResetService.requestPasswordReset(req.body.email, ip, ua);

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  public static async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const result = await PasswordResetService.resetPassword(
        req.body.token,
        req.body.password,
        ip,
        ua
      );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  public static async sendOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const result = await AuthService.sendLoginOtp(
        req.body.email,
        ip,
        ua,
        req.body.clientId,
        req.body.appname,
        req.body.appId
      );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  public static async verifyOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const result = await AuthService.verifyLoginOtp(
        req.body.email,
        req.body.code,
        ip,
        ua,
        req.body.clientId,
        req.body.appname,
        req.body.appId
      );

      if (result.requiresTotp) {
        return res.status(200).json({
          success: true,
          data: {
            requiresTotp: true,
            mfaToken: result.mfaToken,
            message: 'Enter the 6-digit code from your authenticator app to finish signing in.',
          },
        });
      }

      if (result.requiresMfaSetup) {
        return res.status(200).json({
          success: true,
          data: {
            requiresMfaSetup: true,
            totpSetup: result.totpSetup,
            user: result.user,
            message: 'Multi-factor authentication enrollment is required before signing in.',
          },
        });
      }

      SessionService.setSessionCookie(res, result.rawToken);

      res.status(200).json({
        success: true,
        data: {
          user: result.user,
          message: 'Authenticated successfully via one-time passcode.',
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async verifyTotp(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const identifier = req.body.identifier || req.body.email;
      const { user, rawToken } = await AuthService.verifyTotpLogin(
        identifier,
        req.body.code,
        ip,
        ua,
        req.body.clientId
      );

      SessionService.setSessionCookie(res, rawToken);

      res.status(200).json({
        success: true,
        data: {
          user,
          message: 'Authenticated successfully via authenticator TOTP.',
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async verifyTotpChallenge(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const { user, rawToken } = await AuthService.completeTotpChallenge(
        req.body.mfaToken,
        req.body.code,
        ip,
        ua
      );

      SessionService.setSessionCookie(res, rawToken);

      res.status(200).json({
        success: true,
        data: {
          user,
          message: 'Authenticated successfully.',
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async confirmSignupTotp(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const result = await TotpService.confirmSignupEnrollment(
        req.body.setupToken,
        req.body.code,
        ip,
        ua
      );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  public static async beginTotpSetup(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const result = await TotpService.beginEnrollment(req.user!.id, {
        ipAddress: ip,
        userAgent: ua,
      });

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  public static async confirmTotpSetup(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const result = await TotpService.confirmEnrollment(req.user!.id, req.body.code, ip, ua);

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  public static async regenerateRecoveryCodes(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await TotpService.regenerateRecoveryCodes(
        req.user!.id,
        req.body.password,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  public static async disableTotp(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const result = await TotpService.disableTotp(
        req.user!.id,
        req.body.password,
        req.body.code,
        ip,
        ua
      );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  public static async startGoogleOAuth(req: Request, res: Response) {
    const frontendOrigin = new URL(env.FRONTEND_URL || 'http://localhost:3001').origin;
    const loginPath = req.query.login_path === '/sso/login' ? '/sso/login' : '/login';
    const clientId = typeof req.query.client_id === 'string' ? req.query.client_id : '';
    const appname = typeof req.query.appname === 'string' ? req.query.appname : '';
    const appId = typeof req.query.app_id === 'string' ? req.query.app_id : '';
    const org = typeof req.query.org === 'string' ? req.query.org : '';
    const rawReturnTo = typeof req.query.return_to === 'string' ? req.query.return_to : '';
    const safeInitialReturnTo = sanitizeAppRedirect(rawReturnTo, '');

    const failRedirect = (message: string, jsonCode?: string) => {
      if (jsonCode && req.headers.accept?.includes('application/json')) {
        return res.status(501).json({
          success: false,
          error: { code: jsonCode, message },
        });
      }
      const q = new URLSearchParams({ error: message });
      if (clientId) q.set('client_id', clientId);
      if (appname) q.set('appname', appname);
      if (appId) q.set('app_id', appId);
      if (org) q.set('org', org);
      if (safeInitialReturnTo) q.set('return_to', safeInitialReturnTo);
      const targetUrl = new URL(`${loginPath}?${q.toString()}`, frontendOrigin);
      return res.redirect(targetUrl.toString());
    };

    try {
      const appCtx =
        clientId || appname || appId
          ? await AccessPolicyService.resolveAppContext(clientId || appname, appId)
          : null;

      if (
        (appCtx?.authConfig && !appCtx.authConfig.methodGoogle) ||
        (appCtx?.googleConnection && !appCtx.googleConnection.enabled)
      ) {
        return failRedirect('Google sign-in is disabled for this application.');
      }

      const googleCfg = AccessPolicyService.resolveGoogleOAuthSettings(
        appCtx?.googleConnection ?? null
      );

      if (!googleCfg.isConfigured) {
        return failRedirect(
          'Google OAuth credentials are not configured. Enable shared credentials or add custom credentials in SSO connections.',
          'GOOGLE_OAUTH_NOT_CONFIGURED'
        );
      }

      const appAllowedOrigins = appCtx?.client?.redirectUris ?? [];
      const safeReturnTo = sanitizeAppRedirect(rawReturnTo, '', appAllowedOrigins);
      const resolvedAppId = appCtx?.application?.id || appId || '';
      const state = signOAuthState({
        clientId,
        appname,
        applicationId: resolvedAppId,
        org,
        returnTo: safeReturnTo,
        loginPath,
        useCustomCredentials: googleCfg.usingCustomCredentials,
        expectedClientId: googleCfg.clientId,
        exp: Date.now() + 10 * 60 * 1000,
      });

      const googleUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      googleUrl.searchParams.set('client_id', googleCfg.clientId);
      googleUrl.searchParams.set('redirect_uri', env.GOOGLE_REDIRECT_URI);
      googleUrl.searchParams.set('response_type', 'code');
      googleUrl.searchParams.set('scope', googleCfg.scopes.join(' '));
      googleUrl.searchParams.set('state', state);
      googleUrl.searchParams.set('access_type', 'offline');
      if (googleCfg.alwaysSelectAccount) {
        googleUrl.searchParams.set('prompt', 'select_account');
      }

      return res.redirect(googleUrl.toString());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start Google OAuth flow.';
      return failRedirect(msg);
    }
  }

  public static async googleOAuthCallback(req: Request, res: Response, _next: NextFunction) {
    const frontendOrigin = new URL(env.FRONTEND_URL || 'http://localhost:3001').origin;
    const dashboardUrl = new URL(env.DASHBOARD_URL || 'http://localhost:3002').origin;

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const providerError = typeof req.query.error === 'string' ? req.query.error : '';
    const stateStr = typeof req.query.state === 'string' ? req.query.state : '';
    const state = verifyOAuthState<{
      clientId?: string;
      appname?: string;
      applicationId?: string;
      org?: string;
      returnTo?: string;
      loginPath?: string;
      useCustomCredentials?: boolean;
      expectedClientId?: string;
      exp: number;
    }>(stateStr);

    const buildFrontendUrl = (extra: Record<string, string>) => {
      const q = new URLSearchParams(extra);
      if (state?.clientId) q.set('client_id', state.clientId);
      if (state?.appname) q.set('appname', state.appname);
      if (state?.applicationId && !state.clientId && !state.appname) {
        q.set('app_id', state.applicationId);
      }
      if (state?.org) q.set('org', state.org);
      const cleanReturnTo = sanitizeAppRedirect(state?.returnTo, '');
      if (cleanReturnTo) q.set('return_to', cleanReturnTo);
      const targetPath = state?.loginPath === '/sso/login' ? '/sso/login' : '/login';
      return new URL(`${targetPath}?${q.toString()}`, frontendOrigin).toString();
    };

    try {
      if (providerError) {
        return res.redirect(buildFrontendUrl({ error: `Google sign-in declined (${providerError}).` }));
      }

      if (!code || !state || state.exp < Date.now()) {
        return res.redirect(buildFrontendUrl({ error: 'Google OAuth callback validation failed.' }));
      }

      const appCtx =
        state.clientId || state.appname || state.applicationId
          ? await AccessPolicyService.resolveAppContext(
              state.clientId || state.appname,
              state.applicationId
            )
          : null;
      const googleCfg = AccessPolicyService.resolveGoogleOAuthSettings(
        appCtx?.googleConnection ?? null
      );

      if (!googleCfg.isConfigured) {
        return res.redirect(buildFrontendUrl({ error: 'Google OAuth credentials are not configured.' }));
      }

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: googleCfg.clientId,
          client_secret: googleCfg.clientSecret,
          redirect_uri: env.GOOGLE_REDIRECT_URI,
          grant_type: 'authorization_code',
        }),
      });
      const tokenData = (await tokenRes.json()) as {
        access_token?: string;
        id_token?: string;
        error_description?: string;
      };
      if (!tokenRes.ok || !tokenData.access_token) {
        return res.redirect(
          buildFrontendUrl({
            error:
              tokenData.error_description || 'Failed to exchange Google authorization code.',
          })
        );
      }

      // Bind Google id_token audience to expected OAuth Client ID when present
      let idTokenPicture: string | undefined;
      if (tokenData.id_token) {
        const parts = tokenData.id_token.split('.');
        if (parts.length === 3) {
          try {
            const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
              aud?: string;
              picture?: string;
            };
            if (claims.aud && claims.aud !== googleCfg.clientId) {
              return res.redirect(
                buildFrontendUrl({
                  error: 'Google identity token audience did not match the application client.',
                })
              );
            }
            if (typeof claims.picture === 'string' && claims.picture.trim()) {
              idTokenPicture = claims.picture.trim();
            }
          } catch {
            // Fall through cleanly to OpenID userinfo fetch
          }
        }
      }

      const uiRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const profile = (await uiRes.json()) as {
        sub: string;
        email: string;
        given_name?: string;
        family_name?: string;
        picture?: string;
        email_verified?: boolean;
      };

      if (!profile?.sub || !profile?.email) {
        return res.redirect(
          buildFrontendUrl({ error: 'Google profile did not include a verified email address.' })
        );
      }

      const googleAvatarUrl = profile.picture || idTokenPicture;

      const isAppAuthFlow = Boolean(
        state.clientId || state.appname || state.applicationId || state.loginPath === '/sso/login'
      );

      if (isAppAuthFlow && (state.applicationId || appCtx?.application?.id || state.clientId || state.appname)) {
        const result = await AppAuthService.authenticateWithGoogle(
          {
            googleId: profile.sub,
            email: profile.email,
            firstName: profile.given_name || 'Google',
            lastName: profile.family_name || 'User',
            avatarUrl: googleAvatarUrl,
            emailVerified: profile.email_verified,
            clientId: state.clientId || undefined,
            appname: state.appname || undefined,
            applicationId: state.applicationId || appCtx?.application?.id || undefined,
          },
          getClientIp(req),
          getUserAgent(req)
        );

        if (result.requiresTotp) {
          return res.redirect(buildFrontendUrl({ mfa_token: result.mfaToken }));
        }

        if (result.requiresMfaSetup) {
          return res.redirect(
            buildFrontendUrl({ setup_token: result.totpSetup.setupToken || '' })
          );
        }

        AppAuthService.setSessionCookie(res, result.rawToken);
        const safeTarget = sanitizeAppRedirect(
          state.returnTo,
          dashboardUrl,
          appCtx?.client?.redirectUris ?? []
        );
        return res.redirect(safeTarget);
      }

      const result = await AuthService.authenticateWithGoogle(
        {
          googleId: profile.sub,
          email: profile.email,
          firstName: profile.given_name || 'Google',
          lastName: profile.family_name || 'User',
          avatarUrl: googleAvatarUrl,
          emailVerified: profile.email_verified,
          clientId: state.clientId || state.appname || undefined,
          applicationId: state.applicationId || appCtx?.application?.id || undefined,
        },
        getClientIp(req),
        getUserAgent(req)
      );

      if (result.requiresTotp) {
        return res.redirect(buildFrontendUrl({ mfa_token: result.mfaToken }));
      }

      if (result.requiresMfaSetup) {
        return res.redirect(
          buildFrontendUrl({ setup_token: result.totpSetup.setupToken || '' })
        );
      }

      SessionService.setSessionCookie(res, result.rawToken);
      const safeTarget = sanitizeAppRedirect(
        state.returnTo,
        dashboardUrl,
        appCtx?.client?.redirectUris ?? []
      );
      return res.redirect(safeTarget);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete Google sign-in.';
      return res.redirect(buildFrontendUrl({ error: msg }));
    }
  }

  public static async googleMockAuth(req: Request, res: Response, next: NextFunction) {
    try {
      if (env.NODE_ENV !== 'test' && !env.ALLOW_MOCK_GOOGLE_OAUTH) {
        throw new ForbiddenError('Mock Google authentication is disabled outside tests.', 'FORBIDDEN');
      }

      const result = await AuthService.authenticateWithGoogle(
        req.body,
        getClientIp(req),
        getUserAgent(req)
      );

      if (result.requiresTotp) {
        return res.status(200).json({
          success: true,
          data: {
            requiresTotp: true,
            mfaToken: result.mfaToken,
            message: 'Enter your authenticator code to finish Google sign-in.',
          },
        });
      }

      if (result.requiresMfaSetup) {
        return res.status(200).json({
          success: true,
          data: {
            requiresMfaSetup: true,
            totpSetup: result.totpSetup,
            user: result.user,
            message: 'MFA enrollment required.',
          },
        });
      }

      SessionService.setSessionCookie(res, result.rawToken);
      return res.status(200).json({
        success: true,
        data: { user: result.user, message: 'Authenticated via Google OAuth.' },
      });
    } catch (err) {
      next(err);
    }
  }
}
