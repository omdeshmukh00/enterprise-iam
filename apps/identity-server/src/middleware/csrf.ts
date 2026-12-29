import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { doubleCsrf } from 'csrf-csrf';
import { env } from '../config/env.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const CSRF_COOKIE_NAME = 'identityhub_csrf';
export const CSRF_SID_COOKIE_NAME = 'identityhub_csrf_sid';

const csrfSecret = crypto
  .createHash('sha256')
  .update(env.SECURITY_SECRET || env.APP_ENCRYPTION_KEY || env.DATABASE_URL)
  .digest('hex');

const {
  invalidCsrfTokenError,
  generateCsrfToken,
  doubleCsrfProtection,
} = doubleCsrf({
  getSecret: () => csrfSecret,
  getSessionIdentifier: (req: Request) => {
    const sid = req.cookies?.[CSRF_SID_COOKIE_NAME];
    return typeof sid === 'string' && sid.length > 0 ? sid : 'identityhub-stateless';
  },
  cookieName: CSRF_COOKIE_NAME,
  cookieOptions: {
    sameSite: env.COOKIE_SAME_SITE,
    secure: env.COOKIE_SECURE,
    path: '/',
    httpOnly: true,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  },
  ignoredMethods: ['GET', 'HEAD', 'OPTIONS'],
  getCsrfTokenFromRequest: (req: Request) => {
    const headerToken = req.headers['x-csrf-token'];
    return typeof headerToken === 'string' ? headerToken : undefined;
  },
  errorConfig: {
    statusCode: 403,
    message: 'Cross-Site Request Forgery (CSRF) blocked: Invalid or missing CSRF token.',
    code: 'CSRF_INVALID_TOKEN',
  },
  skipCsrfProtection: (req: Request) => {
    if (env.NODE_ENV === 'test') {
      return true;
    }
    if (SAFE_METHODS.has(req.method)) {
      return true;
    }
    // Skip CSRF checks for server-to-server OAuth/SDK endpoints or Bearer token API calls
    if (
      req.path === '/oauth/token' ||
      req.path === '/oauth/app-logout' ||
      req.path === '/oauth/revoke' ||
      req.path === '/.well-known/jwks.json' ||
      req.path.startsWith('/api/sdk') ||
      req.headers.authorization?.startsWith('Bearer ')
    ) {
      return true;
    }
    return false;
  },
});

export {
  invalidCsrfTokenError,
  generateCsrfToken,
  doubleCsrfProtection,
};

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  return doubleCsrfProtection(req, res, next);
}
