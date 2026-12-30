import { z } from 'zod';

const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Color must be a 6-digit hex value (e.g. #6C47FF)');

const safeUrl = z
  .string()
  .trim()
  .refine((val) => {
    if (!val) return true;
    if (val.startsWith('data:image/')) {
      const lower = val.toLowerCase();
      return !lower.includes('svg+xml') && !lower.includes('<script');
    }
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'URL must use http://, https://, or a safe raster image data URI');

export const authConfigSchema = z
  .object({
    identifiers: z.object({
      email: z.boolean(),
      username: z.boolean(),
    }),
    methods: z.object({
      password: z.boolean(),
      emailOtp: z.boolean(),
      authenticator: z.boolean(),
      google: z.boolean(),
    }),
    mfa: z.object({
      enabled: z.boolean(),
      required: z.boolean(),
    }),
  })
  .superRefine((cfg, ctx) => {
    const anyIdentifier = cfg.identifiers.email || cfg.identifiers.username;
    const anyMethod =
      cfg.methods.password || cfg.methods.emailOtp || cfg.methods.authenticator || cfg.methods.google;

    if (!anyMethod) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one authentication method must remain enabled.',
        path: ['methods'],
      });
    }
    if (cfg.methods.password && !anyIdentifier) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Password authentication requires Email address or Username identifier to be enabled.',
        path: ['identifiers'],
      });
    }
    if (cfg.methods.emailOtp && !cfg.identifiers.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Email OTP requires the Email address identifier to be enabled.',
        path: ['identifiers', 'email'],
      });
    }
    if (cfg.mfa.required && !cfg.mfa.enabled) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'MFA must be enabled before marking it as required.',
        path: ['mfa', 'required'],
      });
    }
    if (cfg.mfa.required && !cfg.methods.authenticator) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Required MFA requires Authenticator (TOTP) or MFA enrollment support.',
        path: ['methods', 'authenticator'],
      });
    }
  });

export const createApplicationSchema = z.object({
  name: z.string().trim().min(2, 'Application name must be at least 2 characters').max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must contain lowercase letters, numbers, and hyphens')
    .min(2)
    .max(50)
    .optional(),
  applicationType: z.enum(['CONSUMER', 'B2B']).default('CONSUMER'),
  logoUrl: safeUrl.optional().nullable(),
  redirectUri: z.string().url('Invalid redirect URI').optional(),
  authConfig: authConfigSchema.optional(),
  organization: z
    .object({
      name: z.string().trim().min(2).max(80),
      slug: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
        .optional(),
      logoUrl: safeUrl.optional().nullable(),
      primaryServiceName: z.string().trim().min(2).max(60).optional(),
      primaryServiceKey: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9_-]+$/)
        .optional(),
      primaryServiceAppUrl: z.string().url().optional(),
      primaryServiceRedirectUri: z.string().url().optional(),
    })
    .optional(),
});

export const updateApplicationSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  logoUrl: safeUrl.optional().nullable(),
  isActive: z.boolean().optional(),
});

export const updateBrandingSchema = z.object({
  appName: z.string().trim().min(1).max(80).optional().nullable(),
  orgName: z.string().trim().min(1).max(80).optional().nullable(),
  logoUrl: safeUrl.optional().nullable(),
  faviconUrl: safeUrl.optional().nullable(),
  primaryColor: hexColor.optional(),
  buttonColor: hexColor.optional(),
  cardTitle: z.string().trim().max(120).optional().nullable(),
  cardSubtitle: z.string().trim().max(200).optional().nullable(),
  backgroundColor: hexColor.optional(),
  borderRadius: z
    .string()
    .regex(/^(8px|10px|12px|14px|16px)$/, 'Border radius must be between 8px and 16px')
    .optional(),
  allowSignup: z.boolean().optional(),
  allowForgotPassword: z.boolean().optional(),
  requireMfa: z.boolean().optional(),
});

export const updateRedirectsSchema = z.object({
  clientId: z.string().trim().optional(),
  redirectUris: z.array(z.string().url('Invalid redirect URI')).min(1).max(20),
  logoutUris: z.array(z.string().url('Invalid logout URI')).max(20).optional().default([]),
});

export const createServiceSchema = z.object({
  name: z.string().trim().min(2).max(80),
  serviceKey: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]+$/, 'Service key must be lowercase alphanumeric/hyphen'),
  appname: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]+$/, 'Service identifier must be uppercase alphanumeric/hyphen')
    .min(2)
    .max(60),
  appUrl: z.string().url('Application URL must be valid'),
  redirectUri: z.string().url('Authorized redirect URL must be valid'),
  logoutUrl: z.string().url('Authorized logout URL must be valid').optional().nullable(),
  logoUrl: safeUrl.optional().nullable(),
  accessPolicy: z.enum(['RBAC', 'ALL_MEMBERS']).default('RBAC'),
  clientType: z.enum(['CONFIDENTIAL', 'PUBLIC']).default('CONFIDENTIAL'),
});

export const inviteEmployeeSchema = z.object({
  email: z.string().trim().email('Valid email required').toLowerCase(),
  firstName: z.string().trim().min(1).max(50).optional(),
  lastName: z.string().trim().min(1).max(50).optional(),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_.-]{3,32}$/, 'Username must be 3-32 characters')
    .optional(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .optional(),
  role: z.enum(['OWNER', 'ADMIN', 'MEMBER', 'VIEWER']).default('MEMBER'),
  department: z.string().trim().max(60).optional().nullable(),
  allowedServices: z.array(z.string().trim().toLowerCase()).optional().default([]),
});

export const updateEmployeePermissionsSchema = z.object({
  role: z.enum(['OWNER', 'ADMIN', 'MEMBER', 'VIEWER']).optional(),
  department: z.string().trim().max(60).optional().nullable(),
  allowedServices: z.array(z.string().trim().toLowerCase()),
});

export const updateAccessModeSchema = z.object({
  accessMode: z.enum(['OPEN', 'INVITE_ONLY', 'WAITLIST']),
  allowlistEnabled: z.boolean(),
  allowlistIdentifiers: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .min(2, 'Identifier must be at least 2 characters')
        .max(160)
    )
    .max(200, 'Maximum of 200 allowlist entries')
    .optional()
    .default([]),
});

export const updateGoogleSsoSchema = z
  .object({
    enabled: z.boolean(),
    useCustomCredentials: z.boolean(),
    customClientId: z.string().trim().max(300).optional().nullable(),
    customClientSecret: z.string().trim().max(500).optional().nullable(),
    customAppName: z.string().trim().max(100).optional().nullable(),
    allowedDomains: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Invalid email domain (e.g. acme.com)')
      )
      .max(10, 'You can add up to 10 allowed domains')
      .optional()
      .default([]),
    scopes: z.array(z.string().trim().min(1).max(200)).min(1).max(20).optional(),
    alwaysSelectAccount: z.boolean().optional().default(false),
    linkEmailToExisting: z.boolean().optional().default(true),
  })
  .superRefine((val, ctx) => {
    if (val.enabled && val.useCustomCredentials && !val.customClientId?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Google Client ID is required when using custom credentials.',
        path: ['customClientId'],
      });
    }
  });
