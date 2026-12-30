import { Request, Response, NextFunction } from 'express';
import { rateLimit, ipKeyGenerator, type RateLimitRequestHandler } from 'express-rate-limit';
import { env } from '../config/env.js';
import { RateLimitError } from '../utils/errors.js';
import { getClientIp } from '../utils/helpers.js';

export function createRateLimiter(options: {
  windowSeconds: number;
  maxRequests: number;
  prefix: string;
  keyGenerator?: (req: Request) => string;
  skip?: (req: Request) => boolean;
}): RateLimitRequestHandler {
  return rateLimit({
    windowMs: options.windowSeconds * 1000,
    limit: options.maxRequests,
    standardHeaders: 'draft-7',
    legacyHeaders: true,
    validate: { keyGeneratorIpFallback: false },
    skip: (req: Request) => env.NODE_ENV === 'test' || Boolean(options.skip?.(req)),
    keyGenerator: (req: Request) => {
      if (options.keyGenerator) {
        return `${options.prefix}:${options.keyGenerator(req)}`;
      }
      return `${options.prefix}:${ipKeyGenerator(getClientIp(req))}`;
    },
    handler: (_req: Request, _res: Response, next: NextFunction) => {
      next(
        new RateLimitError(
          'Too many requests. Please wait a few moments before trying again.',
          'RATE_LIMIT_EXCEEDED'
        )
      );
    },
  });
}

export const loginRateLimiter: RateLimitRequestHandler = createRateLimiter({
  windowSeconds: env.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
  maxRequests: env.LOGIN_MAX_ATTEMPTS,
  prefix: 'login',
  keyGenerator: (req: Request) => {
    const ip = ipKeyGenerator(getClientIp(req));
    const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : '';
    return `${ip}:${email}`;
  },
});

export const oauthRateLimiter: RateLimitRequestHandler = createRateLimiter({
  windowSeconds: env.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
  maxRequests: Math.max(env.LOGIN_MAX_ATTEMPTS * 6, 30),
  prefix: 'oauth_flow',
});

export const apiRateLimiter: RateLimitRequestHandler = createRateLimiter({
  windowSeconds: env.API_RATE_LIMIT_WINDOW_SECONDS,
  maxRequests:
    env.NODE_ENV === 'development'
      ? Math.max(env.API_RATE_LIMIT_MAX_REQUESTS, 5000)
      : env.API_RATE_LIMIT_MAX_REQUESTS,
  prefix: 'api',
  skip: (req: Request) =>
    req.path === '/health' ||
    req.path === '/ready' ||
    req.path === '/csrf-token' ||
    req.originalUrl?.startsWith('/api/public/csrf-token') === true,
});
