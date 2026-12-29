import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { AuthService } from '../services/auth.service.js';
import { VerificationService } from '../services/verification.service.js';
import { PasswordResetService } from '../services/passwordReset.service.js';
import { SessionService } from '../services/session.service.js';
import { TotpService } from '../services/totp.service.js';
import { AuthorizationService } from '../services/authorization.service.js';
import { ForbiddenError } from '../utils/errors.js';
import { getClientIp, getUserAgent, toSafeUser } from '../utils/helpers.js';
import { env } from '../config/env.js';

function signOAuthState(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const key = env.SECURITY_SECRET || env.APP_ENCRYPTION_KEY || `dev:${env.PORT}`;
  const sig = crypto.createHmac('sha256', key).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyOAuthState<T = Record<string, unknown>>(token: string): T | null {
  const [encoded, sig] = (token || '').split('.');
  if (!encoded || !sig) return null;
  const key = env.SECURITY_SECRET || env.APP_ENCRYPTION_KEY || `dev:${env.PORT}`;
  const expected = crypto.createHmac('sha256', key).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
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
      const result = await AuthService.sendLoginOtp(req.body.email, ip, ua, req.body.clientId);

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
        req.body.clientId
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
    const frontendUrl = (env.FRONTEND_URL || 'http://localhost:3001').replace(/\/$/, '');
    const loginPath = req.query.login_path === '/sso/login' ? '/sso/login' : '/login';
    const clientId = typeof req.query.client_id === 'string' ? req.query.client_id : '';
    const appname = typeof req.query.appname === 'string' ? req.query.appname : '';
    const org = typeof req.query.org === 'string' ? req.query.org : '';
    const returnTo = typeof req.query.return_to === 'string' ? req.query.return_to : '';

    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      const q = new URLSearchParams({
        error: 'Google OAuth credentials are not configured on the identity server.',
      });
      if (clientId) q.set('client_id', clientId);
      if (appname) q.set('appname', appname);
      if (org) q.set('org', org);
      if (returnTo) q.set('return_to', returnTo);
      if (req.headers.accept?.includes('application/json')) {
        return res.status(501).json({
          success: false,
          error: {
            code: 'GOOGLE_OAUTH_NOT_CONFIGURED',
            message: 'Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in apps/identity-server/.env to enable live Google login.',
          },
        });
      }
      return res.redirect(`${frontendUrl}${loginPath}?${q.toString()}`);
    }

    const state = signOAuthState({
      clientId,
      appname,
      org,
      returnTo,
      loginPath,
      exp: Date.now() + 10 * 60 * 1000,
    });

    const googleUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    googleUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
    googleUrl.searchParams.set('redirect_uri', env.GOOGLE_REDIRECT_URI);
    googleUrl.searchParams.set('response_type', 'code');
    googleUrl.searchParams.set('scope', 'openid email profile');
    googleUrl.searchParams.set('state', state);
    googleUrl.searchParams.set('access_type', 'offline');
    googleUrl.searchParams.set('prompt', 'select_account');

    return res.redirect(googleUrl.toString());
  }

  public static async googleOAuthCallback(req: Request, res: Response, _next: NextFunction) {
    const frontendUrl = (env.FRONTEND_URL || 'http://localhost:3001').replace(/\/$/, '');
    const dashboardUrl = (env.DASHBOARD_URL || 'http://localhost:3002').replace(/\/$/, '');

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    const stateStr = typeof req.query.state === 'string' ? req.query.state : '';
    const state = verifyOAuthState<{
      clientId?: string;
      appname?: string;
      org?: string;
      returnTo?: string;
      loginPath?: string;
      exp: number;
    }>(stateStr);

    const buildFrontendUrl = (extra: Record<string, string>) => {
      const q = new URLSearchParams(extra);
      if (state?.clientId) q.set('client_id', state.clientId);
      if (state?.appname) q.set('appname', state.appname);
      if (state?.org) q.set('org', state.org);
      if (state?.returnTo) q.set('return_to', state.returnTo);
      const targetPath = state?.loginPath === '/sso/login' ? '/sso/login' : '/login';
      return `${frontendUrl}${targetPath}?${q.toString()}`;
    };

    try {
      if (oauthError) {
        return res.redirect(buildFrontendUrl({ error: `Google sign-in declined (${oauthError}).` }));
      }

      if (!code || !state || state.exp < Date.now() || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
        return res.redirect(buildFrontendUrl({ error: 'Google OAuth callback validation failed.' }));
      }

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: env.GOOGLE_REDIRECT_URI,
          grant_type: 'authorization_code',
        }),
      });
      const tokenData = (await tokenRes.json()) as { access_token?: string };
      if (!tokenRes.ok || !tokenData.access_token) {
        return res.redirect(buildFrontendUrl({ error: 'Failed to exchange Google authorization code.' }));
      }

      const uiRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const profile = (await uiRes.json()) as {
        sub: string;
        email: string;
        given_name?: string;
        family_name?: string;
        email_verified?: boolean;
      };

      if (!profile?.sub || !profile?.email) {
        return res.redirect(buildFrontendUrl({ error: 'Google profile did not include a verified email address.' }));
      }

      const result = await AuthService.authenticateWithGoogle(
        {
          googleId: profile.sub,
          email: profile.email,
          firstName: profile.given_name || 'Google',
          lastName: profile.family_name || 'User',
          emailVerified: profile.email_verified,
          clientId: state.clientId || state.appname || undefined,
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
      return res.redirect(state.returnTo || dashboardUrl);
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
