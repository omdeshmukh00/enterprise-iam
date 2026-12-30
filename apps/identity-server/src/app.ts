import express, { Express, Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import healthRoutes from './routes/health.routes.js';
import authRoutes from './routes/auth.routes.js';
import userRoutes from './routes/user.routes.js';
import adminRoutes from './routes/admin.routes.js';
import superadminAuthRoutes from './routes/superadminAuth.routes.js';
import oauthRoutes from './routes/oauth.routes.js';
import oidcRoutes from './routes/oidc.routes.js';
import consentRoutes from './routes/consent.routes.js';
import clientRoutes from './routes/client.routes.js';
import organizationRoutes from './routes/organization.routes.js';
import publicRoutes from './routes/public.routes.js';
import userAppsRoutes from './routes/userApps.routes.js';
import applicationRoutes from './routes/application.routes.js';
import appAuthRoutes from './routes/appAuth.routes.js';
import sdkRoutes from './routes/sdk.routes.js';
import { errorHandler } from './middleware/errorHandler.js';
import { NotFoundError } from './utils/errors.js';
import { doubleCsrfProtection } from './middleware/csrf.js';
import { logger } from './utils/logger.js';

const app: Express = express();

// Security HTTP headers with Content Security Policy permitting self-contained styling & OAuth redirects
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:'],
        formAction: null,
        upgradeInsecureRequests: null,
      },
    },
    crossOriginOpenerPolicy: false,
  })
);

// CORS configuration - strict origin checking, credentials allowed
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin or 'null' (e.g. mobile apps, curl, server-to-server, or same-origin form POSTs)
      if (!origin || origin === 'null') return callback(null, true);

      const allowed = [
        ...env.CORS_ALLOWED_ORIGINS,
        env.FRONTEND_URL,
        env.APP_BASE_URL,
        'http://localhost:5000',
      ];
      if (allowed.includes(origin)) {
        return callback(null, true);
      }

      logger.warn(`CORS blocked for origin: ${origin}`);
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Requested-With',
      'X-IdentityHub-Client',
      'X-CSRF-Token',
    ],
  })
);

// Cookie parsing
app.use(cookieParser());

// Body parsing with size limiting (permits base64 raster brand logo uploads)
app.use(express.json({ limit: '4mb' }));
app.use(express.urlencoded({ extended: true, limit: '4mb' }));

// Request logging middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    logger.info(`${req.method} ${req.originalUrl || req.path} ${res.statusCode} [${duration}ms]`);
  });
  next();
});

// CSRF Defense for state-changing operations (double-submit HMAC cookie)
app.use(doubleCsrfProtection);

// Mount Application Routes
app.use('/', healthRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/app-auth', appAuthRoutes);
app.use('/api/sdk', sdkRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/user/connected-apps', consentRoutes);
app.use('/api/user', userAppsRoutes);
app.use('/', oidcRoutes);
app.use('/oauth', oauthRoutes);
app.use('/auth', authRoutes);
app.use('/users/consents', consentRoutes);
app.use('/users', userRoutes);
app.use('/organizations', organizationRoutes);
app.use('/admin/auth', superadminAuthRoutes);
app.use('/admin/clients', clientRoutes);
app.use('/admin', adminRoutes);

// 404 Handler
app.use((_req: Request, _res: Response, next: NextFunction) => {
  next(new NotFoundError('The requested endpoint does not exist.'));
});

// Centralized Error Handler
app.use(errorHandler);

export default app;
