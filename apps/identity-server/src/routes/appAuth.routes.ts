import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AppAuthService, toSafeAppUser } from '../services/appAuth.service.js';
import { AccessPolicyService } from '../services/accessPolicy.service.js';
import { apiRateLimiter, loginRateLimiter, oauthRateLimiter } from '../middleware/rateLimiter.js';
import { validate } from '../middleware/validate.js';
import {
  confirmTotpSignupSchema,
  passwordSchema,
  totpChallengeSchema,
} from '../validators/auth.schema.js';
import { getClientIp, getUserAgent } from '../utils/helpers.js';
import { UnauthorizedError } from '../utils/errors.js';

const router: Router = Router();
router.use(apiRateLimiter);

const appRegisterSchema = z
  .object({
    firstName: z.string().trim().min(1, 'First name is required').max(50),
    lastName: z.string().trim().min(1, 'Last name is required').max(50),
    email: z.string().trim().email('Invalid email address').toLowerCase(),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_.-]{3,32}$/, 'Username must be 3-32 characters')
      .optional(),
    password: passwordSchema,
    confirmPassword: z.string(),
    setupTotp: z.boolean().optional().default(false),
    inviteToken: z.string().trim().optional(),
    clientId: z.string().trim().optional(),
    appname: z.string().trim().optional(),
    appId: z.string().trim().optional(),
    org: z.string().trim().optional(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

const appLoginSchema = z
  .object({
    email: z.string().trim().toLowerCase().optional(),
    identifier: z.string().trim().min(1).optional(),
    password: z.string().min(1, 'Password is required'),
    totpCode: z.string().trim().optional(),
    clientId: z.string().trim().optional(),
    appname: z.string().trim().optional(),
    appId: z.string().trim().optional(),
    org: z.string().trim().optional(),
  })
  .refine((d) => Boolean(d.email || d.identifier), {
    message: 'Email or username is required',
    path: ['email'],
  });

const appOtpSendSchema = z.object({
  email: z.string().trim().email('Invalid email address').toLowerCase(),
  clientId: z.string().trim().optional(),
  appname: z.string().trim().optional(),
  appId: z.string().trim().optional(),
  org: z.string().trim().optional(),
});

const appOtpVerifySchema = z.object({
  email: z.string().trim().email('Invalid email address').toLowerCase(),
  code: z.string().trim().length(6).regex(/^\d{6}$/),
  clientId: z.string().trim().optional(),
  appname: z.string().trim().optional(),
  appId: z.string().trim().optional(),
  org: z.string().trim().optional(),
});

const appTotpLoginSchema = z
  .object({
    email: z.string().trim().optional(),
    identifier: z.string().trim().optional(),
    code: z.string().trim().min(6),
    clientId: z.string().trim().optional(),
    appname: z.string().trim().optional(),
    appId: z.string().trim().optional(),
    org: z.string().trim().optional(),
  })
  .refine((d) => Boolean(d.email || d.identifier), {
    message: 'Email or username is required',
    path: ['email'],
  });

const appForgotSchema = z.object({
  email: z.string().trim().email('Invalid email address').toLowerCase(),
  clientId: z.string().trim().optional(),
  appname: z.string().trim().optional(),
  appId: z.string().trim().optional(),
  org: z.string().trim().optional(),
});

const appResetSchema = z
  .object({
    token: z.string().trim().min(1),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

router.get('/me', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawToken = req.cookies?.[AppAuthService.getCookieName()];
    if (!rawToken) {
      throw new UnauthorizedError('AppService authentication required.', 'APP_SESSION_REQUIRED');
    }

    const clientId = typeof req.query.client_id === 'string' ? req.query.client_id : undefined;
    const appname = typeof req.query.appname === 'string' ? req.query.appname : undefined;
    const appId = typeof req.query.app_id === 'string' ? req.query.app_id : undefined;
    const org = typeof req.query.org === 'string' ? req.query.org : undefined;

    let expectedAppId: string | undefined;
    if (clientId || appname || appId || org) {
      const ctx = await AccessPolicyService.resolveAppContext(clientId || appname, appId, org);
      expectedAppId = ctx.application?.id;
    }

    const ctx = await AppAuthService.validateSession(rawToken, expectedAppId);
    if (!ctx) {
      throw new UnauthorizedError('AppService session invalid or expired.', 'APP_SESSION_EXPIRED');
    }

    return res.status(200).json({
      success: true,
      data: {
        user: toSafeAppUser(ctx.appUser),
        permissions: ctx.appUser.allowedServices ?? [],
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/register', oauthRateLimiter, validate(appRegisterSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await AppAuthService.register(req.body, getClientIp(req), getUserAgent(req));
    return res.status(201).json({
      success: true,
      data: {
        user: result.user,
        ...(result.totpSetup ? { totpSetup: result.totpSetup } : {}),
        message: 'Application account created successfully.',
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', loginRateLimiter, validate(appLoginSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await AppAuthService.login(req.body, getClientIp(req), getUserAgent(req));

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

    AppAuthService.setSessionCookie(res, result.rawToken);
    return res.status(200).json({
      success: true,
      data: {
        user: result.user,
        message: 'Authenticated successfully.',
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/otp/send', loginRateLimiter, validate(appOtpSendSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await AppAuthService.sendOtp(req.body, getClientIp(req), getUserAgent(req));
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.post('/otp/verify', loginRateLimiter, validate(appOtpVerifySchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await AppAuthService.verifyOtp(req.body, getClientIp(req), getUserAgent(req));

    if (result.requiresTotp) {
      return res.status(200).json({
        success: true,
        data: {
          requiresTotp: true,
          mfaToken: result.mfaToken,
          message: 'Enter your authenticator code to continue.',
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
          message: 'Multi-factor authentication enrollment is required.',
        },
      });
    }

    AppAuthService.setSessionCookie(res, result.rawToken);
    return res.status(200).json({
      success: true,
      data: {
        user: result.user,
        message: 'Authenticated via one-time passcode.',
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/totp/verify', loginRateLimiter, validate(appTotpLoginSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await AppAuthService.verifyTotpLogin(req.body, getClientIp(req), getUserAgent(req));
    AppAuthService.setSessionCookie(res, result.rawToken);
    return res.status(200).json({
      success: true,
      data: { user: result.user, message: 'Authenticated via authenticator TOTP.' },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/totp/challenge', loginRateLimiter, validate(totpChallengeSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await AppAuthService.completeTotpChallenge(
      req.body.mfaToken,
      req.body.code,
      getClientIp(req),
      getUserAgent(req)
    );
    AppAuthService.setSessionCookie(res, result.rawToken);
    return res.status(200).json({
      success: true,
      data: { user: result.user, message: 'Authenticated successfully.' },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/totp/confirm-signup', loginRateLimiter, validate(confirmTotpSignupSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await AppAuthService.confirmSignupTotp(
      req.body.setupToken,
      req.body.code,
      getClientIp(req),
      getUserAgent(req)
    );
    AppAuthService.setSessionCookie(res, result.rawToken);
    return res.status(200).json({
      success: true,
      data: {
        user: result.user,
        recoveryCodes: result.recoveryCodes,
        message: 'Authenticator enrolled cleanly.',
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', loginRateLimiter, validate(appForgotSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await AppAuthService.forgotPassword(req.body, getClientIp(req), getUserAgent(req));
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', loginRateLimiter, validate(appResetSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await AppAuthService.resetPassword(req.body, getClientIp(req), getUserAgent(req));
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawToken = req.cookies?.[AppAuthService.getCookieName()];
    await AppAuthService.logout(rawToken, getClientIp(req), getUserAgent(req));
    AppAuthService.clearSessionCookie(res);
    return res.status(200).json({
      success: true,
      data: { message: 'Signed out from application SSO session.' },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout-all', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawToken = req.cookies?.[AppAuthService.getCookieName()];
    const revoked = await AppAuthService.logoutAll(rawToken, getClientIp(req), getUserAgent(req));
    AppAuthService.clearSessionCookie(res);
    return res.status(200).json({
      success: true,
      data: {
        revoked,
        message: 'Signed out across all connected services for this application.',
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
